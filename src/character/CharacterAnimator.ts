import {
  AnimationAction,
  AnimationClip,
  AnimationMixer,
  LoopOnce,
  LoopRepeat,
  Object3D,
} from 'three'
import { clamp, lerp } from '../common/math'
import { MAX_STRIDE_RATE, MIN_STRIDE_RATE } from './locomotionConstants'
import { UpperBodyLayer } from './UpperBodyLayer'

export type LocomotionState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'strafeL'
  | 'strafeR'
  | 'back'
  | 'runBack'
  | 'jump'
  | 'jumpRun'
  | 'ledge'
  | 'ledgeShimmyL'
  | 'ledgeShimmyR'
  | 'crouchIdle'
  | 'crouchWalk'
  | 'crouchStrafeL'
  | 'crouchStrafeR'

/** Clip times (s) of take-off, touchdown and the end of the landing. */
export type JumpTimes = [takeoff: number, land: number, end: number]

export type LocomotionBindings = Partial<Record<LocomotionState, string>>

/** Seconds for a full fade between body clips. */
const BLEND_TIME = 0.18
/** Overlays start faster so firing and reloading feel responsive. */
const OVERLAY_IN_TIME = 0.08

/**
 * Blends full-body clips on one skeleton, with weapon poses layered on the arms.
 *
 * One body clip is active at a time: the overlay (fire, reload, death...) if
 * there is one, otherwise the current locomotion clip. Each frame the active
 * clip fades in, all others fade out, and the weights are normalized to add up
 * to exactly 1. That last step matters: Three.js fills any missing weight with
 * the bind pose, which shows up as a T-pose flicker.
 */
export class CharacterAnimator {
  readonly mixer: AnimationMixer
  private upper: UpperBodyLayer
  private clips = new Map<string, AnimationClip>()
  private locomotion = new Map<LocomotionState, AnimationAction>()
  private currentState: LocomotionState | null = null
  /** Ground speed each movement clip was animated for; negative is backward. */
  private strideSpeeds = new Map<AnimationAction, number>()
  private groundSpeed: number | null = null
  private jumpTimes = new Map<AnimationAction, JumpTimes>()
  /** Progress through the jump clip, or null when not jumping. */
  private jumpProgress: number | null = null
  private overlay: { name: string; action: AnimationAction } | null = null
  /** Set once a death clip plays; the pose is held and nothing replaces it. */
  private dead = false
  /** Playing body clips and their fade, before normalization. */
  private fades = new Map<AnimationAction, number>()

  constructor(root: Object3D) {
    this.mixer = new AnimationMixer(root)
    this.upper = new UpperBodyLayer(this.mixer, root)
    this.mixer.addEventListener('finished', ({ action }) => {
      if (!this.dead && this.overlay?.action === action) this.overlay = null
    })
  }

  addClip(name: string, clip: AnimationClip) {
    this.clips.set(name, clip)
  }

  hasClip(name: string): boolean {
    return this.clips.has(name)
  }

  getClip(name: string): AnimationClip | undefined {
    return this.clips.get(name)
  }

  /**
   * Set which clip plays for each movement state, e.g. when the weapon changes.
   * Clips no longer in use fade out like any other transition. `strideSpeeds`
   * gives each clip's natural speed so playback can match the ground speed, and
   * `jumpTimes` the phases of jump clips so they can follow the real jump.
   */
  bindLocomotion(
    bindings: LocomotionBindings,
    strideSpeeds: Record<string, number> = {},
    jumpTimes: Record<string, JumpTimes> = {},
  ) {
    this.locomotion.clear()
    this.strideSpeeds.clear()
    this.jumpTimes.clear()
    for (const [state, name] of Object.entries(bindings) as Array<[LocomotionState, string]>) {
      const clip = this.clips.get(name)
      if (!clip) continue
      const action = this.mixer.clipAction(clip)
      this.locomotion.set(state, action)
      if (strideSpeeds[name]) this.strideSpeeds.set(action, strideSpeeds[name])
      if (jumpTimes[name]) this.jumpTimes.set(action, jumpTimes[name])
    }
  }

  /**
   * Choose the movement clip. With `groundSpeed` (m/s, negative when moving
   * backward) it plays at the rate that keeps the feet from sliding; a forward
   * clip used for backward movement plays in reverse.
   */
  setLocomotion(state: LocomotionState, groundSpeed: number | null = null) {
    if (this.locomotion.has(state)) this.currentState = state
    this.groundSpeed = groundSpeed
    this.jumpProgress = null
  }

  /**
   * Show a jump clip at a point of the real jump instead of playing it on its
   * own clock: 0 is take-off, 1 is touchdown, 2 is the end of the landing.
   */
  setJump(state: LocomotionState, progress: number) {
    this.setLocomotion(state)
    this.jumpProgress = progress
  }

  /**
   * Play a full-body clip over locomotion. Looping overlays run until
   * `stopOverlay()`; one-shots return to locomotion when they end. Asking for an
   * overlay that is already playing leaves it running.
   */
  playOverlay(name: string, loop = false, speed = 1, startTime = 0): boolean {
    const clip = this.clips.get(name)
    if (!clip || this.dead) return false
    if (this.overlay?.name === name) return true

    const action = this.mixer.clipAction(clip)
    // A loop that is still fading out can simply fade back in.
    if (!(loop && this.fades.has(action))) {
      this.start(action, loop, speed)
      action.time = startTime
    }
    this.overlay = { name, action }
    return true
  }

  /** Fade `name` out if it is the active overlay. */
  stopOverlay(name: string) {
    if (!this.dead && this.overlay?.name === name) this.overlay = null
  }

  /** Fade out whichever overlay is active. */
  cancelOverlay() {
    if (!this.dead) this.overlay = null
  }

  /** Play a death clip once and hold its last frame. */
  playDeath(name: string) {
    if (!this.playOverlay(name)) return
    this.dead = true
    this.releaseArms()
  }

  /** Leave the death pose at once and return to locomotion. */
  revive() {
    this.dead = false
    this.overlay = null
    for (const action of this.fades.keys()) action.stop()
    this.fades.clear()
  }

  /** Hold the arms in a clip's pose while the legs keep moving; null lets go. */
  setArmPose(name: string | null, speed = 1) {
    if (this.dead) return
    this.upper.setHold((name && this.clips.get(name)) || null, speed)
  }

  /** Play a clip once on the arms only, e.g. a reload or stab. */
  playArmAction(name: string, speed = 1) {
    const clip = this.clips.get(name)
    if (clip && !this.dead) this.upper.playOnce(clip, speed)
  }

  /** Stop a reload or stab early. */
  cancelArmAction() {
    this.upper.cancelOnce()
  }

  /** How much (0 to 1) a reload or stab moves the arms now. */
  get armActionShare(): number {
    return this.upper.onceShare
  }

  /** Give the arms back to the full-body clip. */
  releaseArms() {
    this.upper.cancelOnce()
    this.upper.setHold(null)
  }

  update(dt: number) {
    this.fadeBody(dt)
    this.upper.prepareFrame(dt)
    this.mixer.update(dt)
    this.upper.applyChest()
  }

  private fadeBody(dt: number) {
    const active = this.overlay?.action ?? (this.currentState && this.locomotion.get(this.currentState))
    if (!active) return

    if (!this.fades.has(active)) {
      if (!this.overlay) this.startInStride(active)
      this.fades.set(active, 0)
    }
    if (!this.overlay) this.setPlayback(active)

    const fadeInTime = this.overlay ? OVERLAY_IN_TIME : BLEND_TIME
    let total = 0
    for (const [action, fade] of this.fades) {
      const next = action === active ? Math.min(1, fade + dt / fadeInTime) : fade - dt / BLEND_TIME
      if (action !== active && next <= 0) {
        action.stop()
        this.fades.delete(action)
        continue
      }
      this.fades.set(action, next)
      total += next
    }

    // Nothing else is playing on the very first frame, so start at full weight.
    if (total <= 0) {
      this.fades.set(active, 1)
      total = 1
    }
    for (const [action, fade] of this.fades) action.weight = fade / total
  }

  private setPlayback(action: AnimationAction) {
    const times = this.jumpTimes.get(action)
    if (this.jumpProgress === null || !times) {
      action.setEffectiveTimeScale(this.strideRate(action))
      return
    }
    const [takeoff, land, end] = times
    const p = clamp(this.jumpProgress, 0, 2)
    action.setEffectiveTimeScale(0)
    action.time = p < 1 ? lerp(takeoff, land, p) : lerp(land, end, p - 1)
  }

  private strideRate(action: AnimationAction): number {
    const strideSpeed = this.strideSpeeds.get(action)
    if (!strideSpeed || this.groundSpeed === null) return 1
    const rate = this.groundSpeed / strideSpeed
    return Math.sign(rate) * clamp(Math.abs(rate), MIN_STRIDE_RATE, MAX_STRIDE_RATE)
  }

  private start(action: AnimationAction, loop: boolean, speed: number) {
    action.reset()
    action.setLoop(loop ? LoopRepeat : LoopOnce, loop ? Infinity : 1)
    // Hold the last frame while fading out instead of dropping to the bind pose.
    action.clampWhenFinished = true
    action.setEffectiveTimeScale(speed)
    action.play()
  }

  /** Start a locomotion clip at the same point in the stride as the previous one. */
  private startInStride(action: AnimationAction) {
    let previous: AnimationAction | null = null
    let strongest = 0
    for (const [candidate, fade] of this.fades) {
      if (fade > strongest) {
        previous = candidate
        strongest = fade
      }
    }
    this.start(action, true, 1)
    if (previous && previous.loop === LoopRepeat) {
      const phase = previous.time / previous.getClip().duration
      action.time = phase * action.getClip().duration
    }
  }
}
