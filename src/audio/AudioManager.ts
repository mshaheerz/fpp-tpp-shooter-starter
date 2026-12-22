import type { Vector3 } from 'three'
import { settings, watchSettings } from '../settings'
import { GENERATED_SOUNDS, RECORDED_SOUNDS, type SoundName } from './soundBank'
import { outdoorEcho, wind } from './synth'

export interface PlayOptions {
  /** Where the sound comes from. Leave out for the player's own sounds and the UI. */
  position?: { x: number; y: number; z: number }
  volume?: number
  rate?: number
  /** How much outdoor echo to add, 0..1. */
  echo?: number
}

/** Sounds beyond this many metres are skipped. */
const MAX_DISTANCE = 90
/** Distance at which a positioned sound plays at its full level. */
const FULL_VOLUME_DISTANCE = 4
const MAX_VOICES = 40
/** Distance (m) over which the air removes most of the high frequencies. */
const MUFFLE_DISTANCE = 30

interface Entry {
  buffers: AudioBuffer[]
  level: number
  jitter: number
}

/**
 * Plays the game's sounds. Browsers only allow sound after a click or key press,
 * so nothing is heard until then; earlier calls to `play` are ignored.
 */
export default class AudioManager {
  private ctx: AudioContext | null = null
  private master!: GainNode
  private echo!: ConvolverNode
  private windGain!: GainNode
  private windLevel = 0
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
    limiter.connect(ctx.destination)
    this.master = ctx.createGain()
    this.master.connect(limiter)

    this.echo = ctx.createConvolver()
    this.echo.buffer = this.toBuffer(outdoorEcho(ctx.sampleRate))
    this.echo.connect(this.master)

    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0
    this.windGain.connect(this.master)

    watchSettings(() => this.applyLevels())

    for (const [name, sound] of GENERATED_SOUNDS) {
      const buffers = sound.make.map((make) => this.toBuffer(make(ctx.sampleRate)))
      this.entries.set(name, { buffers, level: sound.level, jitter: sound.jitter ?? 0 })
    }
    const loop = ctx.createBufferSource()
    loop.buffer = this.toBuffer(wind(ctx.sampleRate))
    loop.loop = true
    loop.connect(this.windGain)
    loop.start()

    await Promise.all(RECORDED_SOUNDS.map(async ([name, { url, level, jitter }]) => {
      try {
        const response = await fetch(url)
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer())
        this.entries.set(name, { buffers: [buffer], level, jitter })
      } catch (error) {
        console.warn('[audio] could not load', url, error)
      }
    }))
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

  /** Background wind, 0..1. */
  setWind(level: number) {
    if (level === this.windLevel) return
    this.windLevel = level
    this.applyLevels()
  }

  private applyLevels() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    // Squared, because loudness is heard roughly that way.
    this.master.gain.setTargetAtTime(settings.volume ** 2, now, 0.03)
    this.windGain.gain.setTargetAtTime(this.windLevel * settings.ambience ** 2 * 0.35, now, 0.6)
  }

  play(name: SoundName, { position, volume = 1, rate = 1, echo = 0 }: PlayOptions = {}) {
    const entry = this.entries.get(name)
    if (!entry || !this.ctx || this.ctx.state !== 'running' || this.voices >= MAX_VOICES) return
    const { ctx } = this
    const distance = position
      ? Math.hypot(position.x - this.ear.x, position.y - this.ear.y, position.z - this.ear.z)
      : 0
    if (distance > MAX_DISTANCE) return

    const source = ctx.createBufferSource()
    source.buffer = entry.buffers[Math.floor(Math.random() * entry.buffers.length)]
    source.playbackRate.value = rate * (1 + (Math.random() - 0.5) * entry.jitter)
    const gain = ctx.createGain()
    gain.gain.value = entry.level * volume
    source.connect(gain)

    let output: AudioNode = gain
    if (position) {
      const muffle = ctx.createBiquadFilter()
      muffle.type = 'lowpass'
      muffle.frequency.value = Math.max(900, 18000 * Math.exp(-distance / MUFFLE_DISTANCE))
      const panner = ctx.createPanner()
      panner.panningModel = 'equalpower'
      panner.distanceModel = 'inverse'
      panner.refDistance = FULL_VOLUME_DISTANCE
      panner.positionX.value = position.x
      panner.positionY.value = position.y
      panner.positionZ.value = position.z
      gain.connect(muffle).connect(panner)
      output = panner
    }
    output.connect(this.master)
    if (echo > 0) {
      const send = ctx.createGain()
      send.gain.value = echo
      output.connect(send).connect(this.echo)
      source.addEventListener('ended', () => send.disconnect())
    }

    this.voices++
    source.addEventListener('ended', () => {
      this.voices--
      output.disconnect()
    })
    source.start()
  }

  private toBuffer(samples: Float32Array<ArrayBuffer>): AudioBuffer {
    const { ctx } = this
    if (!ctx) throw new Error('The audio context has not started')
    const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate)
    buffer.copyToChannel(samples, 0)
    return buffer
  }
}
