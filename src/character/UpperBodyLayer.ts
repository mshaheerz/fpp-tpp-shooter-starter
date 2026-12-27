import {
  AnimationClip,
  LoopOnce,
  LoopRepeat,
  Quaternion,
  type AnimationAction,
  type AnimationMixer,
  type Interpolant,
  type Object3D,
} from 'three'
import { findBoneByAnySuffix } from './rigHelpers'

/** Seconds to raise or lower the arms. */
const BLEND_TIME = 0.14
/** Stands in for an infinite weight, which would be needed to fully win. */
const MAX_WEIGHT = 1e4

const UPPER_BONES = /(Spine[12]|Neck|Head|Shoulder|Arm|Hand)\w*\.quaternion$/

interface UpperClip {
  clip: AnimationClip
  hips: Interpolant
  spine: Interpolant
}

interface Layer {
  source: UpperClip
  fade: number
}

/** Arms-only versions of full-body clips, shared by every character. */
const upperClips = new WeakMap<AnimationClip, UpperClip>()
const sources = new WeakMap<AnimationAction, UpperClip>()

function toUpperClip(full: AnimationClip): UpperClip | null {
  const cached = upperClips.get(full)
  if (cached) return cached
  const interpolant = (bone: RegExp) => {
    const track = full.tracks.find((t) => bone.test(t.name))
    return track && (track as unknown as { createInterpolant(): Interpolant }).createInterpolant()
  }
  const hips = interpolant(/Hips\.quaternion$/)
  const spine = interpolant(/Spine\.quaternion$/)
  if (!hips || !spine) return null
  const tracks = full.tracks.filter((t) => UPPER_BONES.test(t.name))
  const upper = { clip: new AnimationClip(`${full.name}@upper`, full.duration, tracks), hips, spine }
  upperClips.set(full, upper)
  return upper
}

const _chest = new Quaternion()
const _target = new Quaternion()
const _part = new Quaternion()

/**
 * Plays weapon poses on the arms and chest while the legs keep walking, running
 * or jumping.
 *
 * The chest direction can't simply be copied from the clip: it hangs off the
 * hips, which each movement clip turns differently, so the gun would swing away
 * from the aim. Instead the lowest spine bone is set so the chest faces the way
 * it does in the weapon clip, whatever the hips are doing.
 */
export class UpperBodyLayer {
  private hold: AnimationAction | null = null
  private once: AnimationAction | null = null
  private layers = new Map<AnimationAction, Layer>()
  private readonly oneShots = new WeakSet<AnimationAction>()
  private readonly hips: Object3D | null
  private readonly spine: Object3D | null
  /** The spine rotation the movement clip gave, while ours is applied. */
  private readonly movementSpine = new Quaternion()
  private applied = false

  constructor(private mixer: AnimationMixer, root: Object3D) {
    this.hips = findBoneByAnySuffix(root, ['Hips'])
    this.spine = findBoneByAnySuffix(root, ['Spine'])
    mixer.addEventListener('finished', ({ action }) => {
      if (this.once === action) this.once = null
    })
  }

  /** Keep the arms in `clip`'s looping pose, or release them with null. */
  setHold(clip: AnimationClip | null, speed = 1) {
    const action = clip && this.prepare(clip)
    action?.setEffectiveTimeScale(speed)
    this.hold = action
  }

  /** Play `clip` once over the hold pose. */
  playOnce(clip: AnimationClip, speed = 1) {
    const action = this.prepare(clip)
    if (!action) return
    action.reset().setLoop(LoopOnce, 1).play()
    action.clampWhenFinished = true
    action.setEffectiveTimeScale(speed)
    if (!this.layers.has(action)) action.weight = 0
    this.oneShots.add(action)
    this.once = action
  }

  /** Abandon a one-shot such as a reload. */
  cancelOnce() {
    this.once = null
  }

  /** How much (0 to 1) a one-shot such as a reload moves the arms. */
  get onceShare(): number {
    let share = 0
    for (const [action, { fade }] of this.layers) if (this.oneShots.has(action)) share = Math.max(share, fade)
    return share
  }

  /** Set the weights. Call before the mixer updates. */
  prepareFrame(dt: number) {
    // The mixer only rewrites bones whose animated value changed.
    if (this.applied) this.spine?.quaternion.copy(this.movementSpine)
    this.applied = false

    const active = this.once ?? this.hold
    if (active && !this.layers.has(active)) {
      // A hold stops once a reload or stab has fully covered it, so start it again.
      if (active === this.hold) active.reset().setLoop(LoopRepeat, Infinity).play()
      const source = sources.get(active)
      if (source) this.layers.set(active, { source, fade: 0 })
    }
    for (const [action, layer] of this.layers) {
      layer.fade = Math.min(1, layer.fade + (action === active ? dt : -dt) / BLEND_TIME)
      if (layer.fade > 0 || action === active) continue
      action.stop()
      this.layers.delete(action)
    }

    // Movement clips add up to weight 1, so covering a share s of the pose takes
    // a weight of s / (1 - s).
    const total = this.totalFade()
    const share = Math.min(1, total)
    const weight = share < 1 ? Math.min(MAX_WEIGHT, share / (1 - share)) : MAX_WEIGHT
    for (const [action, layer] of this.layers) action.weight = total > 0 ? (weight * layer.fade) / total : 0
  }

  /** Turn the chest. Call after the mixer updates. */
  applyChest() {
    const { hips, spine } = this
    const total = this.totalFade()
    if (!hips || !spine || total <= 0) return

    let blended = 0
    for (const [action, { source, fade }] of this.layers) {
      if (fade <= 0) continue
      _chest.fromArray(source.hips.evaluate(action.time)).multiply(_part.fromArray(source.spine.evaluate(action.time)))
      blended += fade
      if (blended === fade) _target.copy(_chest)
      else _target.slerp(_chest, fade / blended)
    }

    this.movementSpine.copy(spine.quaternion)
    this.applied = true
    _target.premultiply(_part.copy(hips.quaternion).invert())
    spine.quaternion.slerp(_target, Math.min(1, total))
  }

  private totalFade(): number {
    let total = 0
    for (const { fade } of this.layers.values()) total += Math.max(0, fade)
    return total
  }

  private prepare(clip: AnimationClip): AnimationAction | null {
    const upper = toUpperClip(clip)
    if (!upper) return null
    const action = this.mixer.clipAction(upper.clip)
    sources.set(action, upper)
    return action
  }
}
