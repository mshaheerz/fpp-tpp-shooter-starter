import { Quaternion, Vector3, type Object3D } from 'three'
import { clamp, smooth } from '../common/math'
import { curveAt, motionOf, pathAt, type Climb } from '../player/climbMotion'
import { findBoneByAnySuffix } from './rigHelpers'

/** Seconds to go from the pose of the clips into this one, and back. */
const BLEND_IN = 0.12
const BLEND_OUT = 0.16
/** From the middle of a standing body up to its hips (m). */
const HIPS_ABOVE_MIDDLE = 0.06
/** How much of the lean each part of the back takes. The neck looks up again. */
const LEAN_SHARES: Array<[bone: string, share: number]> = [['Hips', 0.4], ['Spine', 0.2], ['Spine1', 0.2], ['Spine2', 0.2], ['Neck', -0.25], ['Head', -0.35]]
/** The wrist is this far (m) above what the palm lies on, and behind where the fingers bend over the edge. */
const WRIST_ABOVE = 0.045
const WRIST_BEHIND = 0.07
/** How far (radians) the fingers bend around an edge, from the knuckle out. */
const CURL = [0.35, 0.45, 0.3]
/** How far (radians) the fingers point inward. */
const HAND_IN = 0.35
/** From the ankle down to the sole (m). */
const ANKLE_ABOVE = 0.1
/** Arms and legs reach at most this share of their length. */
const STRETCH = 0.995

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

interface Part {
  bone: Object3D
  /** Its rotation in the T-pose, seen from the model. */
  rest: Quaternion
  /** The rotation of the clips, while ours is applied. */
  readonly saved: Quaternion
}
interface Limb { side: 1 | -1; upper: Part; lower: Part; end: Part }
interface Hand extends Limb { fingers: Part[][] }

const _facing = new Quaternion()
const _turn = new Quaternion()
const _world = new Quaternion()
const _parent = new Quaternion()
const _ahead = new Vector3()
const _right = new Vector3()
const _hips = new Vector3()
const _root = new Vector3()
const _joint = new Vector3()
const _tip = new Vector3()
const _target = new Vector3()
const _pole = new Vector3()
const _direction = new Vector3()
const _from = new Vector3()
const _to = new Vector3()
const _axis = new Vector3()
const _place: number[] = []

/** Shows someone getting onto, over or through something, with hands and feet where they hold on. */
export class ClimbPose {
  private readonly parts: Part[] = []
  private readonly trunk: Array<{ part: Part; share: number }>
  private readonly legs: Limb[]
  private readonly arms: Hand[]
  private readonly hips: Object3D | null
  private readonly savedHips = new Vector3()
  private applied = false
  /** Goes on after the climb, while the body returns to the clips. */
  private last: { climb: Climb; time: number } | null = null

  /** `root` must stand in its T-pose. */
  constructor(root: Object3D) {
    root.updateMatrixWorld(true)
    const model = root.getWorldQuaternion(new Quaternion()).invert()
    const part = (name: string): Part | null => {
      const bone = findBoneByAnySuffix(root, [name])
      if (!bone) return null
      const found = { bone, rest: bone.getWorldQuaternion(new Quaternion()).premultiply(model), saved: new Quaternion() }
      this.parts.push(found)
      return found
    }
    this.trunk = LEAN_SHARES.flatMap(([name, share]) => {
      const found = part(name)
      return found ? [{ part: found, share }] : []
    })
    const limb = (name: string, side: 1 | -1, joints: string[]): Limb[] => {
      const [upper, lower, end] = joints.map((joint) => part(name + joint))
      return upper && lower && end ? [{ side, upper, lower, end }] : []
    }
    const sides = [['Left', -1], ['Right', 1]] as const
    this.legs = sides.flatMap(([name, side]) => limb(name, side, ['UpLeg', 'Leg', 'Foot']))
    this.arms = sides.flatMap(([name, side]) => limb(name, side, ['Arm', 'ForeArm', 'Hand']).map((arm) => ({
      ...arm,
      fingers: ['Index', 'Middle', 'Ring', 'Pinky'].map((finger) => [1, 2, 3].flatMap((i) => part(`${name}Hand${finger}${i}`) ?? [])),
    })))
    this.hips = this.trunk[0]?.part.bone ?? null
  }

  get isShown() {
    return this.last !== null
  }

  /** How much (0 to 1) the left hand holds on to what is climbed instead of the gun. */
  leftHandShare = 0

  reset() {
    this.last = null
    this.leftHandShare = 0
  }

  /** Undo last frame's changes, before everything else undoes its own. */
  restore() {
    if (!this.applied) return
    this.applied = false
    for (const { bone, saved } of this.parts) bone.quaternion.copy(saved)
    this.hips!.position.copy(this.savedHips)
  }

  /**
   * Call after everything else has posed the body.
   * @param climb what they do, or null once it is over
   * @param middle where the middle of the body is
   */
  apply(climb: Climb | null, time: number, middle: Vector3, dt: number) {
    if (climb) this.last = { climb, time }
    else if (this.last) this.last.time += dt
    if (!this.last || !this.hips?.parent || this.legs.length < 2 || this.arms.length < 2) return
    const now = this.last
    const motion = motionOf(now.climb)
    const share = smooth(now.time, 0, BLEND_IN) * (1 - smooth(now.time, motion.duration - (climb ? BLEND_OUT / 2 : 0), motion.duration + BLEND_OUT))
    if (!climb && share <= 0) {
      this.reset()
      return
    }
    this.pose(now.climb, now.time, middle, share, climb !== null)
  }

  private pose(climb: Climb, time: number, middle: Vector3, share: number, moves: boolean) {
    const motion = motionOf(climb)
    const hips = this.hips!
    this.applied = true
    for (const { bone, saved } of this.parts) saved.copy(bone.quaternion)
    this.savedHips.copy(hips.position)
    hips.parent!.updateWorldMatrix(true, false)
    hips.updateMatrixWorld(true)

    const [x, z] = climb.ahead
    _ahead.set(x, 0, z)
    _right.set(-z, 0, x)
    _facing.setFromAxisAngle(Y, Math.atan2(x, z))

    // Back to the clips, the hips follow the legs of whatever comes next.
    hips.getWorldPosition(_hips)
    if (moves) _hips.lerp(_to.copy(middle).setY(middle.y + HIPS_ABOVE_MIDDLE), share)
    hips.position.copy(hips.parent!.worldToLocal(_hips))

    const lean = curveAt(motion.lean, time) * share
    const roll = curveAt(motion.roll, time) * share
    for (const { part: { bone }, share: part } of this.trunk) {
      turnBy(bone, _right, -lean * part)
      if (part > 0) turnBy(bone, _ahead, roll * part)
    }
    hips.updateMatrixWorld(true)

    this.legs.forEach((leg, i) => {
      const [along, up, side, tilt] = pathAt(motion.feet[i], time, _place)
      this.at(climb, along, up, side, _target)
      // The ankle is above the sole, and behind it when the toes point up.
      _turn.copy(_facing).multiply(_world.setFromAxisAngle(X, -tilt))
      _target.add(_to.set(0, ANKLE_ABOVE, 0).applyQuaternion(_turn))
      _turn.multiply(leg.end.rest)
      leg.end.bone.getWorldPosition(_tip)
      _target.lerpVectors(_tip, _target, share)
      // Knees point ahead and a little out, and up when the leg is folded.
      _pole.copy(_ahead).addScaledVector(_right, side * 1.2).addScaledVector(Y, 0.35)
      bend(leg, _target, _pole, share)
      turnTo(leg.end.bone, _turn, share)
    })

    this.arms.forEach((arm, i) => {
      const hold = motion.hands[i]
      const grip = hold ? curveAt(hold.share, time) * share : 0
      if (i === 0) this.leftHandShare = grip
      if (!hold || grip <= 0) return
      this.at(climb, hold.along - WRIST_BEHIND, WRIST_ABOVE, hold.side, _target)
      arm.end.bone.getWorldPosition(_tip)
      _target.lerpVectors(_tip, _target, grip)
      // Elbows go out and back, and up once the body is over the hands.
      _pole.copy(_ahead).multiplyScalar(-0.8).addScaledVector(_right, arm.side * 0.9).addScaledVector(Y, -0.25)
      bend(arm, _target, _pole, grip)
      // In the T-pose the palms look down and the fingers out to the side.
      _turn.copy(_facing).multiply(_world.setFromAxisAngle(Y, arm.side * (Math.PI / 2 + HAND_IN))).multiply(arm.end.rest)
      turnTo(arm.end.bone, _turn, grip)
      for (const joints of arm.fingers) joints.forEach((joint, j) => {
        _world.setFromAxisAngle(X, CURL[j])
        joint.bone.quaternion.slerp(_world, grip)
      })
    })
  }

  private at({ edge }: Climb, along: number, up: number, side: number, out: Vector3) {
    return out.set(...edge).addScaledVector(_ahead, along).addScaledVector(_right, side).addScaledVector(Y, up)
  }
}

/** Bend a limb so that its end reaches `target`, with the joint in the middle toward `pole`, as far as `share` says. */
function bend({ upper, lower, end }: Limb, target: Vector3, pole: Vector3, share: number) {
  upper.bone.getWorldPosition(_root)
  lower.bone.getWorldPosition(_joint)
  end.bone.getWorldPosition(_tip)
  const first = _root.distanceTo(_joint)
  const second = _joint.distanceTo(_tip)
  _direction.copy(target).sub(_root)
  const reach = clamp(_direction.length(), Math.abs(first - second) + 0.02, (first + second) * STRETCH)
  _direction.normalize()
  _from.copy(_joint).sub(_root)
  _axis.copy(_from).addScaledVector(_direction, -_from.dot(_direction)).normalize()
  pole.addScaledVector(_direction, -pole.dot(_direction)).normalize()
  pole.lerpVectors(_axis, pole, share)
  pole.addScaledVector(_direction, -pole.dot(_direction)).normalize()
  const along = (first * first + reach * reach - second * second) / (2 * reach)
  const out = Math.sqrt(Math.max(0, first * first - along * along))
  _to.copy(_direction).multiplyScalar(along).addScaledVector(pole, out)
  swing(upper.bone, _from, _to)
  lower.bone.getWorldPosition(_joint)
  end.bone.getWorldPosition(_tip)
  _to.copy(_root).addScaledVector(_direction, reach).sub(_joint)
  swing(lower.bone, _from.copy(_tip).sub(_joint), _to)
}

/** Turn a bone so that what it carries moves from world direction `from` to `to`. */
function swing(bone: Object3D, from: Vector3, to: Vector3) {
  _world.setFromUnitVectors(from.normalize(), to.normalize())
  bone.parent!.getWorldQuaternion(_parent)
  bone.quaternion.premultiply(_parent).premultiply(_world).premultiply(_parent.invert())
  bone.updateMatrixWorld(true)
}

function turnBy(bone: Object3D, axis: Vector3, angle: number) {
  bone.parent!.getWorldQuaternion(_parent)
  _axis.copy(axis).applyQuaternion(_parent.invert())
  bone.quaternion.premultiply(_world.setFromAxisAngle(_axis, angle))
  bone.updateMatrixWorld(true)
}

function turnTo(bone: Object3D, world: Quaternion, share: number) {
  _world.copy(bone.parent!.getWorldQuaternion(_parent).invert()).multiply(world)
  bone.quaternion.slerp(_world, share)
  bone.updateMatrixWorld(true)
}
