import { Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'
import type { PhysicsSystem } from '../PhysicsSystem'
import { trackContact, type BodyContact } from './ContactShadows'
import { findFoothold } from './foothold'
import { findBoneByAnySuffix } from './rigHelpers'
import { furthest, solePoints } from './soles'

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
/** A sole up to this high (m) above the ground, in the clips, is meant to stand on it; from the second height on it is lifted. */
const STANDS_BELOW = [0.03, 0.08]
/** A foot tilted less than this (radians) is meant to be flat; from the second angle on it rolls over its toes or heel. */
const FLAT_BELOW = [0.14, 0.32]
/** Unless told otherwise, the hips stay at least this far (m) above the soles. */
const MIN_HIPS_HEIGHT = 0.34
/** At an edge: furthest (m) the hips go back over the feet, and how quickly (1/s). */
const MAX_BALANCE = 0.34
const BALANCE_RATE = 9
/** Footholds are looked for again once a foot has moved this far (m). */
const LOOK_AGAIN = 0.02
/** From the head bone to the top of the head (m), helmet included. */
const HEAD_TOP = 0.21
/** From the head bone to the middle of the head (m). */
const HEAD_MIDDLE = 0.1

const UP = new Vector3(0, 1, 0)
const DOWN = new Vector3(0, -1, 0)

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
const _ahead = new Vector3()
const _heel = new Vector3()
const _tip = new Vector3()
const _axis = new Vector3()

interface Leg {
  thigh: Object3D
  shin: Object3D
  foot: Object3D
  toes: Object3D | null
  /** Ground height under the foot, relative to where the clip expects it. */
  offset: number
  /** Turns the foot from level ground to the surface under it. */
  tilt: Quaternion
  /** Lays a foot flat that the clip holds slightly tilted. */
  flat: Quaternion
  readonly sole: ReturnType<typeof solePoints>
  /** Height of the ankle above the soles in the standing pose. */
  ankleHeight: number
  /** Where the clip put the ankle. */
  readonly animated: Vector3
  /** At an edge, how far it moves to stand on something (only X and Z), and where that is going. */
  readonly move: Vector3
  readonly moveTo: Vector3
  /** Where the foot was when that was worked out. */
  readonly lookedAt: Vector3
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
  /** How much (0 to 1) feet over an edge go back onto solid ground instead of hanging in the air, and the hips over them. */
  keepOn?: number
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
  /** How far the hips go back from an edge. */
  private readonly balance = new Vector3()
  private duck = 0
  /** Animated pose from before `apply` changed it. */
  private readonly savedHips = new Vector3()
  private saved: Quaternion[] | null = null
  private readonly contact: BodyContact

  constructor(private readonly root: Object3D) {
    this.hips = findBoneByAnySuffix(root, ['Hips'])
    this.head = findBoneByAnySuffix(root, ['Head'])
    for (const side of ['Left', 'Right']) {
      const thigh = findBoneByAnySuffix(root, [`${side}UpLeg`])
      const shin = findBoneByAnySuffix(root, [`${side}Leg`])
      const foot = findBoneByAnySuffix(root, [`${side}Foot`])
      const toes = findBoneByAnySuffix(root, [`${side}ToeBase`])
      if (thigh && shin && foot) {
        this.legs.push({ thigh, shin, foot, toes, offset: 0, tilt: new Quaternion(), flat: new Quaternion(), sole: solePoints(root, [foot, toes]), ankleHeight: 0.1, animated: new Vector3(), move: new Vector3(), moveTo: new Vector3(), lookedAt: new Vector3(0, Infinity, 0) })
      }
    }
    const chest = findBoneByAnySuffix(root, ['Spine2'])
    this.contact = {
      root,
      feet: this.legs.map(({ foot, toes }) => ({ ankle: foot, toes, ground: null })),
      trunk: [this.hips, chest].filter((bone) => bone !== null),
    }
    trackContact(this.contact)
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
    for (const foot of this.contact.feet) foot.ground = null
    if (!this.saved || !this.hips) return
    this.hips.position.copy(this.savedHips)
    this.bones().forEach((bone, i) => bone.quaternion.copy(this.saved![i]))
    this.saved = null
  }

  apply({ physics, soleY, planted, maxHeight, sink = 0, minHips = MIN_HIPS_HEIGHT, shift, keepOn = 0, placeFeet, aim }: LegPose, dt: number) {
    if (!this.hips?.parent || this.legs.length < 2) return
    const follow = 1 - Math.exp(-FOLLOW_RATE * dt)
    this.root.updateMatrixWorld(true)

    for (const leg of this.legs) leg.foot.getWorldPosition(leg.animated)
    placeFeet?.(this.legs.map((leg) => leg.animated))
    this.stayOn(physics, soleY, planted && !aim ? keepOn : 0, dt)
    let lowest = Infinity
    for (const [i, leg] of this.legs.entries()) {
      const ground = planted ? footing(physics, leg.animated, soleY) : null
      this.contact.feet[i].ground = ground && { y: ground.point.y, normal: new Vector3().copy(ground.normal as Vector3) }
      leg.offset += ((ground ? ground.point.y - soleY : 0) - leg.offset) * follow
      leg.flat.identity()
      // Sliding places the feet itself.
      if (planted && !aim) setDown(leg, soleY)
      const swing = clamp((leg.animated.y - soleY - leg.ankleHeight) / SWING_HEIGHT, 0, 1)
      _level.identity()
      if (ground && swing < 1) {
        _turn.setFromUnitVectors(UP, _to.set(ground.normal.x, ground.normal.y, ground.normal.z))
        _level.rotateTowards(_turn, MAX_TILT * (1 - swing))
      }
      leg.tilt.slerp(_level, follow)
      lowest = Math.min(lowest, leg.offset)
    }
    // The body only goes up with its feet at an edge, where its round end has sunk past the top.
    if (this.balance.lengthSq() < 1e-4) lowest = Math.min(0, lowest)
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
    const isLevel = this.legs.every(({ offset, tilt, flat }) => Math.abs(offset) < 0.004 && Math.abs(flat.w) > 0.99999 && Math.abs(tilt.w) > 0.99999)
    const moved = this.legs.some(({ foot, animated }) => foot.getWorldPosition(_to).distanceToSquared(animated) > 1e-6)
    const shiftX = (shift?.x ?? 0) + this.balance.x
    const shiftZ = (shift?.z ?? 0) + this.balance.z
    const shifts = Math.hypot(shiftX, shiftZ) > 0.002
    if (isLevel && !moved && !shifts && Math.abs(lowered) < 0.004) return

    this.savedHips.copy(this.hips.position)
    this.saved = this.bones().map((bone) => bone.quaternion.clone())
    _hip.y -= lowered
    if (shifts) {
      _hip.x += shiftX
      _hip.z += shiftZ
    }
    this.hips.position.copy(this.hips.parent.worldToLocal(_hip))
    this.hips.updateMatrixWorld(true)
    this.legs.forEach((leg, i) => this.place(leg, aim?.legs[i], aim?.share))
  }

  /** Find solid ground for feet that would hang over an edge, and bring the hips over them. */
  private stayOn(physics: PhysicsSystem, soleY: number, share: number, dt: number) {
    const ease = 1 - Math.exp(-BALANCE_RATE * dt)
    if (share > 0 && this.legs.some(({ animated, lookedAt }) => _to.copy(animated).setY(soleY).distanceTo(lookedAt) > LOOK_AGAIN)) {
      // First the foot that is closer to solid ground, then the other one beside it.
      const found = this.legs.map((leg) => ({ leg, move: this.footholdOf(physics, leg, soleY, null) }))
      found.sort((a, b) => length(a.move) - length(b.move))
      const [near, far] = found
      const nearAt = { x: near.leg.animated.x + (near.move?.x ?? 0), z: near.leg.animated.z + (near.move?.z ?? 0) }
      if (far.move) far.move = this.footholdOf(physics, far.leg, soleY, nearAt) ?? far.move
      for (const { leg, move } of found) {
        leg.moveTo.set(move?.x ?? 0, 0, move?.z ?? 0)
        leg.lookedAt.copy(leg.animated).setY(soleY)
      }
    }
    if (share <= 0) for (const { lookedAt } of this.legs) lookedAt.y = Infinity
    _to.set(0, 0, 0)
    for (const { animated, move, moveTo } of this.legs) {
      move.lerp(_from.copy(moveTo).multiplyScalar(share), ease)
      if (move.lengthSq() < 1e-7) move.set(0, 0, 0)
      animated.add(move)
      _to.add(move)
    }
    this.balance.copy(_to.multiplyScalar(1 / this.legs.length).clampLength(0, MAX_BALANCE))
  }

  private footholdOf(physics: PhysicsSystem, { foot, toes, animated }: Leg, soleY: number, other: { x: number; z: number } | null) {
    _ahead.set(0, 0, 1)
    if (toes) toes.getWorldPosition(_ahead).sub(foot.getWorldPosition(_ankle)).setY(0).normalize()
    return findFoothold(physics, animated, _ahead, soleY, other)
  }

  private bones() {
    return this.legs.flatMap(({ thigh, shin, foot }) => [thigh, shin, foot])
  }

  /** Bend one leg so its ankle ends up above the ground found for it. */
  private place({ thigh, shin, foot, toes, animated, offset, tilt, flat }: Leg, aim?: LegAim, share = 0) {
    // The hips only moved, so the foot still has the clip's rotation.
    foot.getWorldQuaternion(_footQ).premultiply(flat).premultiply(tilt)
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

/** Put a foot that the clip leaves a little above or in the ground right on it. */
function setDown({ foot, toes, sole, animated, flat }: Leg, soleY: number) {
  foot.getWorldPosition(_ankle)
  if (toes) {
    toes.getWorldPosition(_ahead).sub(_ankle).setY(0).normalize()
    furthest(sole, _direction.copy(DOWN).sub(_ahead), _ankle, _heel)
    furthest(sole, _direction.copy(DOWN).add(_ahead), _ankle, _tip)
    _tip.sub(_heel)
    const angle = Math.atan2(_tip.y, _tip.dot(_ahead))
    flat.setFromAxisAngle(_axis.crossVectors(UP, _ahead), angle * fade(Math.abs(angle), FLAT_BELOW))
  }
  // Turning the foot by `flat` is the same as looking for its lowest point the other way around.
  _direction.copy(DOWN).applyQuaternion(_turn.copy(flat).invert())
  if (!furthest(sole, _direction, _ankle, _tip)) return
  const height = animated.y + _tip.applyQuaternion(flat).y - soleY
  animated.y -= height * fade(height, STANDS_BELOW)
}

const length = (move: { x: number; z: number } | null) => (move ? Math.hypot(move.x, move.z) : 0)

/** 1 up to the first value, 0 from the second on. */
const fade = (value: number, [from, to]: number[]) => 1 - clamp((value - from) / (to - from), 0, 1)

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
