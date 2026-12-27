import type { Vector3 } from 'three'
import { settings, watchSettings } from '../settings'
import type { AmbienceMix } from './Surroundings'
import {
  AMBIENCE, GENERATED_SOUNDS, LOOPS, RECORDED_SOUNDS, soundUrl,
  type AmbienceName, type LoopName, type SoundName, type SoundSettings,
} from './soundBank'

export interface PlayOptions {
  /** Where the sound comes from. Leave out for the player's own sounds and the UI. */
  position?: { x: number; y: number; z: number }
  volume?: number
  rate?: number
}

const DEFAULT_REACH = 4
const DEFAULT_MAX_DISTANCE = 70
const MAX_VOICES = 64
/** Distance (m) over which the air removes most of the high frequencies. */
const MUFFLE_DISTANCE = 45
/** Between these distances (m) a sound changes over to its far recording. */
const FAR_BLEND = [20, 80]
const SPEED_OF_SOUND = 343
const AMBIENCE_LEVEL = 0.5
/** Smaller changes in the background sound can't be heard. */
const AMBIENCE_STEP = 0.03

interface Entry extends SoundSettings {
  buffers: AudioBuffer[]
  /** The variation played last, so it isn't repeated right away. */
  last: number
}

/**
 * Plays the game's sounds. Browsers only allow sound after a click or key press,
 * so nothing is heard until then; earlier calls to `play` are ignored.
 */
export default class AudioManager {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private ambienceGains = new Map<AmbienceName, GainNode>()
  private ambience: AmbienceMix = {}
  private loops = new Map<LoopName, { source: AudioBufferSourceNode; gain: GainNode; volume: number }>()
  private entries = new Map<SoundName, Entry>()
  private voices = 0
  private readonly ear = { x: 0, y: 0, z: 0 }

  constructor() {
    const start = () => void this.start()
    window.addEventListener('pointerdown', start)
    window.addEventListener('keydown', start)
  }

  private async start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') await this.ctx.resume()
      return
    }
    const ctx = new AudioContext()
    this.ctx = ctx

    // The limiter keeps several guns at once from distorting.
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.ratio.value = 12
    limiter.attack.value = 0.002
    const swap = ctx.createChannelMerger(2)
    const ears = ctx.createChannelSplitter(2)
    ears.connect(swap, 0, 1)
    ears.connect(swap, 1, 0)
    swap.connect(ctx.destination)
    // Both ears, also while only a sound with one channel plays.
    limiter.channelCountMode = 'explicit'
    let isSwapped: boolean | null = null
    watchSettings(({ swapEars }) => {
      if (swapEars === isSwapped) return
      isSwapped = swapEars
      limiter.disconnect()
      limiter.connect(swapEars ? ears : ctx.destination)
    })
    this.master = ctx.createGain()
    this.master.connect(limiter)

    for (const name of Object.keys(AMBIENCE) as AmbienceName[]) {
      const gain = ctx.createGain()
      gain.gain.value = 0
      gain.connect(this.master)
      this.ambienceGains.set(name, gain)
    }
    watchSettings(() => this.applyLevels())

    for (const [name, { make, ...sound }] of GENERATED_SOUNDS) {
      const samples = make(ctx.sampleRate)
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
      buffer.copyToChannel(samples, 0)
      this.entries.set(name, { ...sound, buffers: [buffer], last: -1 })
    }

    for (const [name, { make }] of Object.entries(LOOPS) as Array<[LoopName, (typeof LOOPS)[LoopName]]>) {
      const samples = make(ctx.sampleRate)
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
      buffer.copyToChannel(samples, 0)
      const source = ctx.createBufferSource()
      source.buffer = buffer
      source.loop = true
      const gain = ctx.createGain()
      gain.gain.value = 0
      source.connect(gain).connect(this.master)
      source.start()
      this.loops.set(name, { source, gain, volume: 0 })
    }

    await Promise.all(RECORDED_SOUNDS.map(async ([name, { files, ...sound }]) => {
      const buffers = (await Promise.all(files.map((file) => this.load(file)))).filter((buffer) => buffer !== null)
      if (buffers.length > 0) this.entries.set(name, { ...sound, buffers, last: -1 })
    }))
    for (const [name, gain] of this.ambienceGains) {
      const buffer = await this.load(AMBIENCE[name])
      if (!buffer) continue
      const loop = ctx.createBufferSource()
      loop.buffer = buffer
      loop.loop = true
      loop.connect(gain)
      loop.start()
    }
  }

  private async load(file: string): Promise<AudioBuffer | null> {
    const url = soundUrl(file)
    try {
      const response = await fetch(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await this.ctx!.decodeAudioData(await response.arrayBuffer())
    } catch (error) {
      console.warn('[audio] could not load', url, error)
      return null
    }
  }

  /** Move the listener to the camera, so positioned sounds pan and fade correctly. */
  setListener(position: Vector3, forward: Vector3) {
    this.ear.x = position.x
    this.ear.y = position.y
    this.ear.z = position.z
    if (!this.ctx) return
    const { listener } = this.ctx
    if (listener.positionX) {
      listener.positionX.value = position.x
      listener.positionY.value = position.y
      listener.positionZ.value = position.z
      listener.forwardX.value = forward.x
      listener.forwardY.value = forward.y
      listener.forwardZ.value = forward.z
    } else {
      // Older Firefox.
      listener.setPosition(position.x, position.y, position.z)
      listener.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0)
    }
  }

  /** Fade to these background sounds; an empty mix is silence. */
  setAmbience(mix: AmbienceMix, volume = 1) {
    const names = Object.keys(AMBIENCE) as AmbienceName[]
    const levels: AmbienceMix = Object.fromEntries(names.map((name) => [name, (mix[name] ?? 0) * volume]))
    const changed = names.some((name) => {
      const [level, before] = [levels[name] ?? 0, this.ambience[name] ?? 0]
      return Math.abs(level - before) > AMBIENCE_STEP || (level === 0 && before > 0)
    })
    if (!changed) return
    this.ambience = levels
    this.applyLevels()
  }

  private applyLevels() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    // Squared, because loudness is heard roughly that way.
    this.master.gain.setTargetAtTime(settings.volume ** 2, now, 0.03)
    for (const [name, gain] of this.ambienceGains) {
      gain.gain.setTargetAtTime((this.ambience[name] ?? 0) * settings.ambience ** 2 * AMBIENCE_LEVEL, now, 0.6)
    }
  }

  /** How loud (0..1) and fast an endless sound plays from now on. Call it as often as you like. */
  setLoop(name: LoopName, volume: number, rate = 1) {
    const loop = this.loops.get(name)
    if (!loop || !this.ctx || (volume === 0 && loop.volume === 0)) return
    loop.volume = volume
    const now = this.ctx.currentTime
    loop.gain.gain.setTargetAtTime(volume * LOOPS[name].level, now, 0.08)
    loop.source.playbackRate.setTargetAtTime(rate, now, 0.06)
  }

  play(name: SoundName, { position, volume = 1, rate = 1 }: PlayOptions = {}) {
    const entry = this.entries.get(name)
    if (!entry || !this.ctx || this.ctx.state !== 'running') return
    const distance = position
      ? Math.hypot(position.x - this.ear.x, position.y - this.ear.y, position.z - this.ear.z)
      : 0
    if (distance > (entry.maxDistance ?? DEFAULT_MAX_DISTANCE)) return

    const far = entry.far && this.entries.get(entry.far)
    if (!far || !position) {
      this.playEntry(entry, volume, rate, distance, position)
      return
    }
    const blend = Math.min(1, Math.max(0, (distance - FAR_BLEND[0]) / (FAR_BLEND[1] - FAR_BLEND[0])))
    if (blend < 1) this.playEntry(entry, volume * Math.sqrt(1 - blend), rate, distance, position)
    if (blend > 0) this.playEntry(far, volume * Math.sqrt(blend), rate, distance, position)
  }

  private playEntry(entry: Entry, volume: number, rate: number, distance: number, position: PlayOptions['position']) {
    const { ctx } = this
    if (!ctx || this.voices >= MAX_VOICES) return

    const source = ctx.createBufferSource()
    source.buffer = this.pickVariation(entry)
    source.playbackRate.value = rate * (1 + (Math.random() - 0.5) * (entry.jitter ?? 0))
    const gain = ctx.createGain()
    gain.gain.value = entry.level * volume
    source.connect(gain)

    let output: AudioNode = gain
    if (position) {
      const muffle = ctx.createBiquadFilter()
      muffle.type = 'lowpass'
      muffle.frequency.value = Math.max(1200, 18000 * Math.exp(-distance / MUFFLE_DISTANCE))
      const panner = ctx.createPanner()
      // Head-related filtering, so it's clear whether a sound is in front or behind.
      panner.panningModel = 'HRTF'
      panner.distanceModel = 'inverse'
      panner.refDistance = entry.reach ?? DEFAULT_REACH
      panner.positionX.value = position.x
      panner.positionY.value = position.y
      panner.positionZ.value = position.z
      gain.connect(muffle).connect(panner)
      output = panner
    }
    output.connect(this.master)

    this.voices++
    source.addEventListener('ended', () => {
      this.voices--
      output.disconnect()
    })
    // Far away, the flash is seen before the shot is heard.
    source.start(ctx.currentTime + distance / SPEED_OF_SOUND)
  }

  private pickVariation(entry: Entry): AudioBuffer {
    const { buffers, last } = entry
    if (buffers.length > 1) {
      // Skip over the last one played.
      const pick = Math.floor(Math.random() * (last < 0 ? buffers.length : buffers.length - 1))
      entry.last = last >= 0 && pick >= last ? pick + 1 : pick
    } else {
      entry.last = 0
    }
    return buffers[entry.last]
  }
}
