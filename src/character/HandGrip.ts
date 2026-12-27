import { Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'
import { correctOnGun } from '../weapon/corrections'
import type { GunTarget } from '../weapon/FirstPersonGun'
import type { WeaponId } from '../weapon/WeaponData'
import { WEAPON_HOLDS, type HandHold, type WeaponHold } from '../weapon/weaponHolds'
import { findBoneByAnySuffix } from './rigHelpers'

/** Distance (m) from the wrist to where the held part crosses the hand. */
const PALM = { grip: 0.097, below: 0.07 }
/** Half as thick as a palm, and as a finger, with its glove (m). */
const PALM_THICKNESS = 0.021
const FINGER = 0.0075
/** The share of a turn of the wrist that the forearm takes, as bones in a real one do. */
const FOREARM_SHARE = 0.6
/** Furthest (radians) each finger joint bends, from the knuckle out. */
const MOST_CURL = [1.45, 1.75, 1.1]
/** Thumbs and index fingers lie along the gun, stretched at least this much. */
const STRAIGHT = 0.95
const CURL_STEP = 0.04
/** A reach beyond this share of the arm's length lets go of the gun. */
const STRETCH = 0.995
/** The left arm stays bent a little when the gun is brought closer for it. */
const EASY_REACH = 0.96
const CLEAR_ROUNDS = 4
/** In first person, how far the elbows are out to the side for each metre that they hang down. */
const ELBOW_OUT = 0.35
/** Where the shoulders are then, to the outside, up and ahead of the eye (m). From the clips they come too close to it. */
const SHOULDERS: NonNullable<GunTarget['shoulders']> = { right: [0.2, -0.27, 0], left: [0.17, -0.27, 0.14] }

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

interface Joint {
  bone: Object3D
  /** Its rotation in the T-pose. */
  rest: Quaternion
  /** The rotation of the clips, while ours is applied. */
  saved: Quaternion
}

interface Hand {
  side: 1 | -1
  upper: Joint
  lower: Joint
  hand: Joint
  /** Joints of each finger from the knuckle out, the thumb last. */
  fingers: Joint[][]
}

interface HandPose {
  /** The hand in the gun's space, in metres. */
  position: Vector3
  rotation: Quaternion
  /** Rotation of each joint of each finger. */
  fingers: Quaternion[][]
}

const _gun = new Matrix4()
const _gunAt = new Vector3()
const _gunTurn = new Quaternion()
const _size = new Vector3()
const _at = new Vector3()
const _turn = new Quaternion()
const _parent = new Quaternion()
const _swing = new Quaternion()
const _shoulder = new Vector3()
const _elbow = new Vector3()
const _wrist = new Vector3()
const _hand = new Vector3()
const _unused = new Vector3()
const _direction = new Vector3()
const _pole = new Vector3()
const _from = new Vector3()
const _to = new Vector3()

/**
 * Closes both hands around the gun, on top of the clips. The clips were made for
 * another gun and other hands, so they only say roughly where the arms are.
 *
 * The gun stays where the right hand's clip points it, unless its stock would go
 * through the forearm. Both arms then reach for it, and the fingers bend until
 * they touch it.
 */
export class HandGrip {
  private readonly hands: Hand[]
  private readonly poses = new Map<string, HandPose[]>()
  private applied = false
  private gun: Object3D | null = null
  /** Where the clips have the shoulders, while they are in their place for first person. */
  private readonly shoulders: Vector3[] = []

  /** `root` must stand in its T-pose. */
  constructor(root: Object3D) {
    const joint = (name: string): Joint | null => {
      const bone = findBoneByAnySuffix(root, [name])
      return bone && { bone, rest: bone.quaternion.clone(), saved: new Quaternion() }
    }
    this.hands = (['Right', 'Left'] as const).flatMap((name) => {
      const [upper, lower, hand] = ['Arm', 'ForeArm', 'Hand'].map((part) => joint(name + part))
      if (!upper || !lower || !hand) return []
      const fingers = ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb'].map((finger) => [1, 2, 3].map((i) => joint(`${name}Hand${finger}${i}`)).filter((j) => j !== null))
      return [{ side: name === 'Right' ? 1 : -1, upper, lower, hand, fingers: fingers.filter((f) => f.length === 3) } satisfies Hand]
    })
  }

  /** Undo last frame's changes. Call before everything else undoes its own. */
  restore() {
    if (!this.applied) return
    this.applied = false
    for (const { upper, lower, hand, fingers } of this.hands) {
      for (const { bone, saved } of [upper, lower, hand, ...fingers.flat()]) bone.quaternion.copy(saved)
    }
    this.shoulders.forEach((place, i) => this.hands[i].upper.bone.position.copy(place))
    this.shoulders.length = 0
    const mount = this.gun?.userData.mount
    if (mount) {
      this.gun!.position.copy(mount.position)
      this.gun!.quaternion.copy(mount.quaternion)
    }
    this.gun = null
  }

  /**
   * Call after everything else has posed the body.
   * @param gun the model in the right hand
   * @param right how much the right hand holds it (0 to 1)
   * @param left how much the left hand does; it is free to reload
   * @param target where the gun is in first person, or null for where the clips have it
   */
  apply(gun: Object3D | null, id: WeaponId | null, right = 1, left = 1, target: GunTarget | null = null) {
    const mount = gun?.userData.mount
    const hold = id && WEAPON_HOLDS[id]
    if (this.hands.length < 2) return
    this.applied = true
    for (const { upper, lower, hand, fingers } of this.hands) {
      for (const { bone, saved } of [upper, lower, hand, ...fingers.flat()]) saved.copy(bone.quaternion)
    }
    if (gun && mount && hold && gun.parent === this.hands[0].hand.bone) {
      this.gun = gun
      gun.position.copy(mount.position)
      gun.quaternion.copy(mount.quaternion)
      for (const { upper, lower, hand } of this.hands) {
        upper.bone.parent!.updateWorldMatrix(true, false)
        place(upper.bone, lower.bone, hand.bone)
      }
      place(gun)
      _gun.copy(gun.matrixWorld).decompose(_gunAt, _gunTurn, _size)

      const poses = this.posesFor(id)
      if (hold.forearm && !target) this.clearForearm(poses, hold.forearm, right, left)
      _wrist.set(...hold.right.at)
      _elbow.copy(_wrist)
      correctOnGun(id, 'third', _elbow, _swing.identity())
      // Around the grip.
      _elbow.sub(_wrist.applyQuaternion(_swing)).applyQuaternion(_gunTurn)
      _gunAt.add(_elbow)
      _gunTurn.multiply(_swing)
      if (target) {
        _gunAt.copy(target.at)
        _gunTurn.copy(target.turn)
        if (mount.tilt) _gunTurn.multiply(mount.tilt)
      }
      _gun.compose(_gunAt, _gunTurn, _size)
      this.hands.forEach((hand, i) => {
        if (target) this.moveShoulder(hand, target)
        this.hold(id, hand, poses[i], i === 0 ? right : left, i === 1 && target ? target.busy : undefined)
      })

      // The hand has moved, the gun stays.
      const { bone } = this.hands[0].hand
      place(bone)
      _gun.premultiply(_grip.copy(bone.matrixWorld).invert()).decompose(gun.position, gun.quaternion, _size)
    }
    for (const hand of this.hands) shareTwist(hand)
  }

  /**
   * Turn the gun around the right wrist, just enough for the forearm to pass
   * beside the stock, and bring it closer if the left hand no longer reaches it.
   */
  private clearForearm(poses: HandPose[], { side, lean }: NonNullable<WeaponHold['forearm']>, right: number, left: number) {
    const [rightHand, leftHand] = this.hands
    for (let round = 0; round < CLEAR_ROUNDS; round++) {
      _wrist.copy(poses[0].position).applyQuaternion(_gunTurn).add(_gunAt)
      findElbow(rightHand, _wrist)
      _from.copy(_elbow).sub(_wrist).normalize()
      _to.set(...side).applyQuaternion(_gunTurn)
      const missing = Math.asin(lean) - Math.asin(clamp(_from.dot(_to), -1, 1))
      if (missing <= 0) break
      _swing.setFromAxisAngle(_to.cross(_from).normalize(), missing * right)
      _gunTurn.premultiply(_swing)
      _gunAt.sub(_wrist).applyQuaternion(_swing).add(_wrist)

      _at.copy(poses[1].position).applyQuaternion(_gunTurn).add(_gunAt)
      _shoulder.setFromMatrixPosition(leftHand.upper.bone.matrixWorld)
      _elbow.setFromMatrixPosition(leftHand.lower.bone.matrixWorld)
      _wrist.setFromMatrixPosition(leftHand.hand.bone.matrixWorld)
      const tooFar = _at.distanceTo(_shoulder) - (_shoulder.distanceTo(_elbow) + _elbow.distanceTo(_wrist)) * EASY_REACH
      if (tooFar > 0) _gunAt.addScaledVector(_shoulder.sub(_at).normalize(), tooFar * left * right)
    }
  }

  /** The clips hold the shoulders high and the elbows out, where they cover the view from the eye. */
  private moveShoulder({ side, upper, lower, hand }: Hand, { eye, eyeAt, shoulders = SHOULDERS }: GunTarget) {
    this.shoulders.push(upper.bone.position.clone())
    const [out, up, ahead] = side === 1 ? shoulders.right : shoulders.left
    _at.set(side * out, up, -ahead).applyQuaternion(eye).add(eyeAt)
    upper.bone.position.copy(_at.applyMatrix4(_grip.copy(upper.bone.parent!.matrixWorld).invert()))
    place(upper.bone, lower.bone, hand.bone)

    // Let the elbow hang.
    _shoulder.setFromMatrixPosition(upper.bone.matrixWorld)
    _from.setFromMatrixPosition(lower.bone.matrixWorld).sub(_shoulder)
    _direction.setFromMatrixPosition(hand.bone.matrixWorld).sub(_shoulder).normalize()
    _to.set(side * ELBOW_OUT, -1, 0).applyQuaternion(eye)
    for (const v of [_from, _to]) v.addScaledVector(_direction, -v.dot(_direction)).normalize()
    const angle = Math.atan2(_direction.dot(_pole.copy(_from).cross(_to)), _from.dot(_to))
    _swing.setFromAxisAngle(_direction, angle)
    worldTurn(upper.bone.parent!, _parent)
    upper.bone.quaternion.premultiply(_parent).premultiply(_swing).premultiply(_parent.invert())
    place(upper.bone, lower.bone, hand.bone)
  }

  private hold(id: WeaponId, arm: Hand, pose: HandPose, share: number, busy?: GunTarget['busy']) {
    if (share <= 0) return
    const { upper, lower, hand, fingers } = arm
    _at.copy(pose.position)
    _turn.copy(pose.rotation)
    correctOnGun(id, arm.side === 1 ? 'right' : 'left', _at, _turn)
    _at.applyQuaternion(_gunTurn).add(_gunAt)
    _turn.premultiply(_gunTurn)
    if (busy) _at.lerp(busy.at, busy.share)
    worldTurn(hand.bone, _swing)
    _turn.copy(_swing.slerp(_turn, share))
    _at.lerpVectors(_wrist.setFromMatrixPosition(hand.bone.matrixWorld), _at, share)

    const reach = findElbow(arm, _at)
    _to.copy(_elbow).sub(_shoulder)
    swing(upper.bone, _from.setFromMatrixPosition(lower.bone.matrixWorld).sub(_shoulder), _to)
    place(upper.bone, lower.bone, hand.bone)
    _elbow.setFromMatrixPosition(lower.bone.matrixWorld)
    _wrist.setFromMatrixPosition(hand.bone.matrixWorld)
    _to.copy(_shoulder).addScaledVector(_direction, reach).sub(_elbow)
    swing(lower.bone, _from.copy(_wrist).sub(_elbow), _to)
    place(lower.bone)
    worldTurn(hand.bone.parent!, _parent)
    hand.bone.quaternion.copy(_parent.invert().multiply(_turn))

    fingers.forEach((joints, f) => joints.forEach(({ bone }, j) => bone.quaternion.slerp(pose.fingers[f][j], share)))
  }

  private posesFor(id: WeaponId): HandPose[] {
    let poses = this.poses.get(id)
    if (!poses) {
      const { right, left } = WEAPON_HOLDS[id]!
      poses = this.hands.map((hand) => poseHand(hand, hand.side === 1 ? right : left))
      this.poses.set(id, poses)
    }
    return poses
  }
}

const _grip = new Matrix4()

/** Work out where bones are, each after its parent. Going up the whole body for every question is slow. */
function place(...bones: Object3D[]) {
  for (const bone of bones) {
    bone.updateMatrix()
    bone.matrixWorld.multiplyMatrices(bone.parent!.matrixWorld, bone.matrix)
  }
}

/** The world rotation of a bone that is in place. */
function worldTurn(bone: Object3D, out: Quaternion): Quaternion {
  bone.matrixWorld.decompose(_unused, out, _unused)
  return out
}

/**
 * Where the elbow goes (`_elbow`) when the hand reaches for `target`, bent the way
 * it is now. Also sets `_shoulder` and `_direction`, and returns the reach.
 */
function findElbow({ upper, lower, hand }: Hand, target: Vector3): number {
  _shoulder.setFromMatrixPosition(upper.bone.matrixWorld)
  _elbow.setFromMatrixPosition(lower.bone.matrixWorld)
  _hand.setFromMatrixPosition(hand.bone.matrixWorld)
  const upperLength = _shoulder.distanceTo(_elbow)
  const lowerLength = _elbow.distanceTo(_hand)
  _direction.copy(target).sub(_shoulder)
  const reach = clamp(_direction.length(), Math.abs(upperLength - lowerLength) + 0.01, (upperLength + lowerLength) * STRETCH)
  _direction.normalize()
  _pole.copy(_elbow).sub(_shoulder)
  _pole.addScaledVector(_direction, -_pole.dot(_direction)).normalize()
  const along = (upperLength * upperLength + reach * reach - lowerLength * lowerLength) / (2 * reach)
  const out = Math.sqrt(Math.max(0, upperLength * upperLength - along * along))
  _elbow.copy(_shoulder).addScaledVector(_direction, along).addScaledVector(_pole, out)
  return reach
}

/** Turn `bone` so that what pointed along `from` points along `to` (world directions). */
function swing(bone: Object3D, from: Vector3, to: Vector3) {
  _swing.setFromUnitVectors(from.normalize(), to.normalize())
  worldTurn(bone.parent!, _parent)
  bone.quaternion.premultiply(_parent).premultiply(_swing).premultiply(_parent.invert())
}

/** Let the forearm turn with the hand, or the skin at the wrist is wrung like a cloth. */
function shareTwist({ lower, hand }: Hand) {
  const { y, w } = hand.bone.quaternion
  let twist = 2 * Math.atan2(y, w)
  if (twist > Math.PI) twist -= 2 * Math.PI
  else if (twist < -Math.PI) twist += 2 * Math.PI
  _swing.setFromAxisAngle(Y, twist * FOREARM_SHARE)
  lower.bone.quaternion.multiply(_swing)
  hand.bone.quaternion.premultiply(_swing.invert())
}

/** Work out once how a hand lies on the part it holds. */
function poseHand({ side, hand, fingers }: Hand, hold: HandHold): HandPose {
  const scale = hand.bone.getWorldScale(new Vector3()).x
  const { kind, lean = 0, around = kind === 'grip' ? 0.8 : 0.35, ahead = 0.6 } = hold
  const middle = new Vector3(...hold.at)
  const width = new Vector3(0, 0, 1)
  const isGrip = kind === 'grip'
  const depth = isGrip ? new Vector3(Math.cos(lean), -Math.sin(lean), 0) : new Vector3(0, 1, 0)

  // Which way the palm looks and the fingers point.
  const palm = new Vector3()
  const pointing = new Vector3()
  if (isGrip) {
    palm.copy(width).multiplyScalar(-side * Math.cos(around)).addScaledVector(depth, Math.sin(around))
    pointing.copy(depth).multiplyScalar(Math.cos(around)).addScaledVector(width, side * Math.sin(around))
  } else {
    palm.copy(depth).multiplyScalar(Math.cos(around)).addScaledVector(width, -side * Math.sin(around))
    pointing.copy(width).multiplyScalar(-side * Math.cos(around)).addScaledVector(depth, -Math.sin(around))
    pointing.multiplyScalar(Math.cos(ahead)).addScaledVector(X, Math.sin(ahead))
  }
  const across = pointing.clone().cross(palm)
  const rotation = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(across, pointing, palm))

  /** Distance (m) from a point to the surface of the part, below 0 inside. */
  const gap = (p: Vector3) => {
    const [w, d] = hold.half
    const round = Math.min(w, d) * 0.7
    _to.copy(p).sub(middle)
    const a = Math.abs(_to.dot(width)) - w + round
    const b = Math.abs(_to.dot(depth)) - d + round
    return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - round
  }

  // Come closer until the palm touches.
  const position = new Vector3()
  const point = new Vector3()
  for (let away = 0.12; away > 0; away -= 0.0005) {
    position.copy(middle).addScaledVector(pointing, -PALM[kind]).addScaledVector(palm, -away)
    let nearest = Infinity
    for (let s = 0.03; s < 0.1; s += 0.01) nearest = Math.min(nearest, gap(point.copy(position).addScaledVector(pointing, s)))
    if (nearest <= PALM_THICKNESS) break
  }

  const toGun = (p: Vector3) => p.applyQuaternion(rotation).add(position)
  const toHand = (p: Vector3) => p.sub(position).applyQuaternion(rotation.clone().invert())
  const lengthOf = (joint: Joint) => joint.bone.children.find((child) => child.position.lengthSq() > 0)?.position.length() ?? 0.025 / scale

  const curls = fingers.map((joints, f) => {
    const base = joints[0].bone.position.clone().multiplyScalar(scale)
    const lengths = joints.map((joint) => lengthOf(joint) * scale)
    const isThumb = f === fingers.length - 1
    const target = isThumb ? hold.thumb : f === 0 ? hold.index : undefined
    if (target) {
      const tip = toHand(new Vector3(...target))
      const bend = isThumb ? toHand(middle.clone()).sub(base).negate() : new Vector3(side * 0.25, 0, -1)
      return reachWith(joints, base, lengths, tip, bend)
    }
    const at = base.clone()
    let angle = 0
    return joints.map((_, j) => {
      let curl = 0
      const end = new Vector3()
      const touches = () => {
        for (const share of [0.35, 0.7, 1]) {
          const along = lengths[j] * share
          end.set(at.x, at.y + Math.cos(angle + curl) * along, at.z + Math.sin(angle + curl) * along)
          if (gap(toGun(end.clone())) < FINGER) return true
        }
        return false
      }
      while (curl < MOST_CURL[j] && !touches()) curl += CURL_STEP
      angle += curl
      at.set(at.x, at.y + Math.cos(angle) * lengths[j], at.z + Math.sin(angle) * lengths[j])
      return new Quaternion().setFromAxisAngle(X, curl)
    })
  })
  return { position, rotation, fingers: curls }
}

/** Lay a finger along the gun toward `tip`, with its joints out toward `bend`. All in the hand's space, in metres. */
function reachWith(joints: Joint[], base: Vector3, lengths: number[], tip: Vector3, bend: Vector3): Quaternion[] {
  const [first, second] = [lengths[0], lengths[1] + lengths[2]]
  const direction = tip.clone().sub(base)
  const reach = Math.min(Math.max(direction.length(), (first + second) * STRAIGHT), (first + second) * 0.995)
  direction.normalize()
  bend.addScaledVector(direction, -bend.dot(direction)).normalize()
  const along = (first * first + reach * reach - second * second) / (2 * reach)
  const knuckle = direction.clone().multiplyScalar(along).addScaledVector(bend, Math.sqrt(Math.max(0, first * first - along * along)))
  const rest = direction.multiplyScalar(reach).sub(knuckle)

  const turned = new Quaternion()
  return joints.map((joint, j) => {
    const parent = turned.clone()
    turned.multiply(joint.rest)
    if (j < 2) {
      const now = Y.clone().applyQuaternion(turned)
      turned.premultiply(new Quaternion().setFromUnitVectors(now, (j === 0 ? knuckle : rest).clone().normalize()))
    }
    return parent.invert().multiply(turned)
  })
}
