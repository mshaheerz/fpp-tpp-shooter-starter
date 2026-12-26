import { Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'
import type { PhysicsSystem } from '../PhysicsSystem'
import { findBoneByAnySuffix } from './rigHelpers'

/** How far (m) a foot reaches up onto a step or down to lower ground. */
const MAX_REACH = 0.42
/** Steeper surfaces (by the upward part of their normal) are walls, not footing. */
const MIN_FOOTING = 0.6
/** Steepest tilt (radians) an ankle can follow. */
const MAX_TILT = 0.6
/** How quickly the feet and hips follow the ground, 1/s. */
const FOLLOW_RATE = 14
/** Height (m) of the sole above the ground, in the clips, at which a foot no longer tilts. */
const SWING_HEIGHT = 0.2
/** Unless told otherwise, the hips stay at least this far (m) above the soles. */
const MIN_HIPS_HEIGHT = 0.34
/** From the head bone to the top of the head (m), helmet included. */
const HEAD_TOP = 0.21
/** From the head bone to the middle of the head (m). */
const HEAD_MIDDLE = 0.1

const UP = new Vector3(0, 1, 0)

const _hip = new Vector3()
const _knee = new Vector3()
const _ankle = new Vector3()
const _direction = new Vector3()
const _pole = new Vector3()
const _from = new Vector3()
const _to = new Vector3()
const _turn = new Quaternion()
const _parentQ = new Quaternion()
const _footQ = new Quaternion()
const _level = new Quaternion()

interface Leg {
  thigh: Object3D
  shin: Object3D
  foot: Object3D
  toes: Object3D | null
  /** Ground height under the foot, relative to where the clip expects it. */
  offset: number
  /** Turns the foot from level ground to the surface under it. */
  tilt: Quaternion
  /** Height of the ankle above the soles in the standing pose. */
  ankleHeight: number
  /** Where the clip put the ankle. */
  readonly animated: Vector3
}

/** Where the knee and the toes of a leg point, as world directions of length 1. */
export interface LegAim {
  knee: Vector3
  toes: Vector3
}

export interface LegPose {
  physics: PhysicsSystem
  /** World height the clip's soles stand on. */
  soleY: number
  /** False in the air, on a ledge or dead: the legs ease back to the clip. */
  planted: boolean
  /** Lower the body until the top of the head is at most this high (m) above the soles. */
  maxHeight?: number
  /** Lower the hips by this much (m), bending the knees. */
  sink?: number
  /** The hips stay at least this far (m) above the soles. */
  minHips?: number
  /** Move the hips by this much (m) along world X and Z; the feet stay. */
  shift?: { x: number; z: number }
  /** Moves the ankles (world positions) from where the clip has them. */
  placeFeet?: (ankles: Vector3[]) => void
  /** Turns the left and the right leg away from how the clip holds them, by `share` (0 to 1). */
  aim?: { legs: LegAim[]; share: number }
}

/**
 * Fits a character's legs to the ground on top of its animation: each foot
 * stands on what is under it, tilted like the surface, and the hips come down
 * so the lower foot can reach. Each frame call `restore()` before the mixer
 * updates and `apply()` after it.
 */
export class LegIK {
  private readonly hips: Object3D | null
  private readonly head: Object3D | null
  private readonly legs: Leg[] = []
  private drop = 0
  private duck = 0
  /** Animated pose from before `apply` changed it. */
  private readonly savedHips = new Vector3()
  private saved: Quaternion[] | null = null

  constructor(private readonly root: Object3D) {
    this.hips = findBoneByAnySuffix(root, ['Hips'])
    this.head = findBoneByAnySuffix(root, ['Head'])
    for (const side of ['Left', 'Right']) {
      const thigh = findBoneByAnySuffix(root, [`${side}UpLeg`])
      const shin = findBoneByAnySuffix(root, [`${side}Leg`])
      const foot = findBoneByAnySuffix(root, [`${side}Foot`])
      const toes = findBoneByAnySuffix(root, [`${side}ToeBase`])
      if (thigh && shin && foot) {
        this.legs.push({ thigh, shin, foot, toes, offset: 0, tilt: new Quaternion(), ankleHeight: 0.1, animated: new Vector3() })
      }
    }
  }

  /** Middle of the head as it is drawn, or null when the model has no head bone. */
  headPosition(out: Vector3): Vector3 | null {
    if (!this.head) return null
    this.head.getWorldPosition(out)
    out.y += HEAD_MIDDLE
    return out
  }

  /** Undo last frame's changes; the mixer only writes bones whose animated value changed. */
  restore() {
    if (!this.saved || !this.hips) return
    this.hips.position.copy(this.savedHips)
    this.bones().forEach((bone, i) => bone.quaternion.copy(this.saved![i]))
    this.saved = null
  }

  apply({ physics, soleY, planted, maxHeight, sink = 0, minHips = MIN_HIPS_HEIGHT, shift, placeFeet, aim }: LegPose, dt: number) {
    if (!this.hips?.parent || this.legs.length < 2) return
    const follow = 1 - Math.exp(-FOLLOW_RATE * dt)
    this.root.updateMatrixWorld(true)

    for (const leg of this.legs) leg.foot.getWorldPosition(leg.animated)
    placeFeet?.(this.legs.map((leg) => leg.animated))
    let lowest = 0
    for (const leg of this.legs) {
      const ground = planted ? footing(physics, leg.animated, soleY) : null
      leg.offset += ((ground ? ground.point.y - soleY : 0) - leg.offset) * follow
      const swing = clamp((leg.animated.y - soleY - leg.ankleHeight) / SWING_HEIGHT, 0, 1)
      _level.identity()
      if (ground && swing < 1) {
        _turn.setFromUnitVectors(UP, _to.set(ground.normal.x, ground.normal.y, ground.normal.z))
        _level.rotateTowards(_turn, MAX_TILT * (1 - swing))
      }
      leg.tilt.slerp(_level, follow)
      lowest = Math.min(lowest, leg.offset)
    }
    this.drop += (-lowest - this.drop) * follow

    this.hips.getWorldPosition(_hip)
    // Crouching and landing together must not push the body into the ground.
    const room = Math.max(0, _hip.y - soleY - minHips)
    let duck = 0
    if (maxHeight !== undefined && this.head) {
      const top = this.head.getWorldPosition(_to).y - soleY + HEAD_TOP
      duck = clamp(top - maxHeight, 0, room)
    }
    this.duck += (duck - this.duck) * follow

    const lowered = this.drop + Math.min(this.duck + sink, room)
    const isLevel = this.legs.every(({ offset, tilt }) => Math.abs(offset) < 0.004 && Math.abs(tilt.w) > 0.99999)
    const moved = this.legs.some(({ foot, animated }) => foot.getWorldPosition(_to).distanceToSquared(animated) > 1e-6)
    const shifts = !!shift && Math.hypot(shift.x, shift.z) > 0.002
    if (isLevel && !moved && !shifts && lowered < 0.004) return

    this.savedHips.copy(this.hips.position)
    this.saved = this.bones().map((bone) => bone.quaternion.clone())
    _hip.y -= lowered
    if (shifts) {
      _hip.x += shift.x
      _hip.z += shift.z
    }
    this.hips.position.copy(this.hips.parent.worldToLocal(_hip))
    this.hips.updateMatrixWorld(true)
    this.legs.forEach((leg, i) => this.place(leg, aim?.legs[i], aim?.share))
  }

  private bones() {
    return this.legs.flatMap(({ thigh, shin, foot }) => [thigh, shin, foot])
  }

  /** Bend one leg so its ankle ends up above the ground found for it. */
  private place({ thigh, shin, foot, toes, animated, offset, tilt }: Leg, aim?: LegAim, share = 0) {
    // The hips only moved, so the foot still has the clip's rotation.
    foot.getWorldQuaternion(_footQ).premultiply(tilt)
    if (aim && toes) {
      _from.copy(toes.position).applyQuaternion(_footQ).normalize()
      _footQ.premultiply(_level.identity().slerp(_turn.setFromUnitVectors(_from, aim.toes), share))
    }
    thigh.getWorldPosition(_hip)
    shin.getWorldPosition(_knee)
    foot.getWorldPosition(_ankle)
    const upper = _hip.distanceTo(_knee)
    const lower = _knee.distanceTo(_ankle)

    _direction.copy(animated).setY(animated.y + offset).sub(_hip)
    const reach = clamp(_direction.length(), Math.abs(upper - lower) + 0.01, (upper + lower) * 0.998)
    _direction.normalize()

    // Keep the knee pointing the way it does in the clip.
    _pole.copy(_ankle).sub(_hip).normalize()
    _from.copy(_knee).sub(_hip)
    _pole.multiplyScalar(-_from.dot(_pole)).add(_from)
    if (_pole.lengthSq() < 1e-4) _pole.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(_turn))
    if (aim) _pole.normalize().lerp(aim.knee, share)
    _pole.addScaledVector(_direction, -_pole.dot(_direction)).normalize()

    const along = (upper * upper + reach * reach - lower * lower) / (2 * reach)
    const out = Math.sqrt(Math.max(0, upper * upper - along * along))
    _to.copy(_direction).multiplyScalar(along).addScaledVector(_pole, out)
    turnBone(thigh, _from, _to)

    thigh.updateMatrixWorld(true)
    shin.getWorldPosition(_knee)
    foot.getWorldPosition(_ankle)
    _from.copy(_ankle).sub(_knee)
    _to.copy(_hip).addScaledVector(_direction, reach).sub(_knee)
    turnBone(shin, _from, _to)

    shin.getWorldQuaternion(_parentQ)
    foot.quaternion.copy(_parentQ.invert().multiply(_footQ))
    shin.updateMatrixWorld(true)
  }
}

/** Rotate a bone so that something it carries moves from world direction `from` to `to`. */
function turnBone(bone: Object3D, from: Vector3, to: Vector3) {
  _turn.setFromUnitVectors(from.normalize(), to.normalize())
  bone.parent!.getWorldQuaternion(_parentQ)
  bone.quaternion.premultiply(_parentQ).premultiply(_turn).premultiply(_parentQ.invert())
}

/** The surface a foot can stand on around `soleY`, or null over an edge or against a wall. */
function footing(physics: PhysicsSystem, ankle: Vector3, soleY: number) {
  const hit = physics.raycastMap({ x: ankle.x, y: soleY + MAX_REACH, z: ankle.z }, { x: 0, y: -1, z: 0 }, MAX_REACH * 2)
  return hit && hit.normal.y >= MIN_FOOTING ? hit : null
}
