import { Euler, Quaternion, Vector3, type Object3D } from 'three'
import { clamp, smooth, wrapAngle } from '../common/math'
import type { Lying } from '../player/prone'
import { PRONE_DOWN_TIME, PRONE_MAX_TWIST, PRONE_UP_TIME } from '../player/movementConstants'
import { findBoneByAnySuffix } from './rigHelpers'

/** Where the hips lie, in metres: above the ground and behind the middle of the capsule. */
const HIPS = { up: 0.14, behind: 0.4 }
/** How far (radians) each part is tipped forward from standing: the chest rests on the elbows. */
const TRUNK: Array<[bone: string, tip: number]> = [['Hips', 1.46], ['Spine', 1.22], ['Spine1', 1.02], ['Spine2', 0.9], ['Neck', 0.6]]
/** The same for a dead body, flat on the ground. */
const LIMP_TIP = 1.55
const THIGH_TIP = 1.45
const SHIN_TIP = 1.57
const FOOT_TIP = 2.3
/** How far (radians) the legs are spread. */
const SPREAD = 0.17
/** Drawing a leg up to push off: how far the thigh goes out and rolls over, and the shin comes in. */
const PUSH_OUT = 0.95
const PUSH_ROLL = 1.35
const PUSH_SHIN = 0.35
/** How much each part of the back takes of a turn away from the legs, and of leaning out. */
const BACK_SHARE: Record<string, number> = { Hips: 0, Spine: 0.3, Spine1: 0.65, Spine2: 0.9, Neck: 1 }
const LEAN_BEND = 1
/** Metres per crawling cycle: one pull with each arm. */
const CYCLE = 1.1
/** Reach (m) of the arms while crawling, and how much lower the gun is carried. */
const PULL = 0.11
const CARRY_LOWER = 0.05
/** The hands stay at least this far (m) above the ground. */
const HAND_HEIGHT = 0.07
/** The same for knees and ankles, which touch the ground first on the way down. */
const JOINT_HEIGHT = 0.08
/** Seconds for a dead body to go limp. */
const LIMP_TIME = 0.45

const X = new Vector3(1, 0, 0)
const Y = new Vector3(0, 1, 0)

const _object = new Quaternion()
const _parent = new Quaternion()
const _world = new Quaternion()
const _tip = new Quaternion()
const _roll = new Quaternion()
const _ground = new Quaternion()
const _euler = new Euler(0, 0, 0, 'YXZ')
const _middle = new Vector3()
const _head = new Vector3()
const _hips = new Vector3()
const _shoulder = new Vector3()
const _elbow = new Vector3()
const _wrist = new Vector3()
const _direction = new Vector3()
const _pole = new Vector3()
const _from = new Vector3()
const _to = new Vector3()
const _up = new Vector3()

interface Part {
  bone: Object3D
  /** Rotation in the model while it stands with its arms out. */
  rest: Quaternion
  saved: Quaternion
  /** Where it is in the lying pose, in the world. */
  lying: Quaternion
}

interface Arm {
  /** 1 on the left, -1 on the right. */
  side: number
  upper: Part
  lower: Part
  hand: Part
  /** From the head to the hand, and how the arm is turned, when standing. */
  readonly offset: Vector3
  readonly turns: [Quaternion, Quaternion, Quaternion]
}

export interface PronePlace {
  /** World height of the ground under the middle of the body. */
  soleY: number
  /** Where the camera looks. */
  aimYaw: number
  /** 1 leans all the way out to the right, -1 to the left. */
  lean: number
}

/**
 * Lays a character down on its front, on top of any standing or crouched pose.
 *
 * The hands keep their places relative to the head. So whatever they do when
 * standing, such as aiming, reloading or stabbing, they also do lying down, and
 * in first person the gun is where it always is. The legs crawl in code.
 */
export class PronePose {
  private readonly parts = new Map<string, Part>()
  private readonly arms: Arm[] = []
  private readonly savedHips = new Vector3()
  private applied = false
  private progress = 0
  private readonly middle = new Vector3()
  private yaw = 0
  private slope = 0
  /** Where in the crawling cycle the body is, in radians. */
  private phase = 0
  /** How much the legs and the arms crawl, 0 to 1. */
  private legs = 0
  private pull = 0
  private limp = 0

  constructor(root: Object3D) {
    root.updateMatrixWorld(true)
    const upright = root.getWorldQuaternion(new Quaternion()).invert()
    const sides = ['Left', 'Right'].flatMap((side) => ['Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase'].map((name) => side + name))
    for (const name of [...TRUNK.map(([bone]) => bone), 'Head', ...sides]) {
      const bone = findBoneByAnySuffix(root, [name])
      if (!bone) continue
      const rest = bone.getWorldQuaternion(new Quaternion()).premultiply(upright)
      this.parts.set(name, { bone, rest, saved: new Quaternion(), lying: new Quaternion() })
    }
    for (const side of ['Left', 'Right']) {
      const [upper, lower, hand] = ['Arm', 'ForeArm', 'Hand'].map((name) => this.parts.get(side + name))
      if (!upper || !lower || !hand) continue
      this.arms.push({ side: side === 'Left' ? 1 : -1, upper, lower, hand, offset: new Vector3(), turns: [new Quaternion(), new Quaternion(), new Quaternion()] })
    }
  }

  get isShown(): boolean {
    return this.progress > 0 && this.parts.has('Hips') && this.parts.has('Head')
  }

  reset() {
    this.progress = 0
    this.limp = 0
    this.legs = this.pull = 0
  }

  /** `aiming` keeps the hands still. */
  update(lying: Lying | null, middle: Vector3, velocity: Vector3, aiming: boolean, dt: number) {
    if (lying) {
      // Only the way down begins somewhere else.
      if (this.progress === 0) this.yaw = lying.yaw
      this.yaw += wrapAngle(lying.yaw - this.yaw) * (1 - Math.exp(-25 * dt))
      this.slope = lying.slope
    }
    this.progress = clamp(this.progress + (lying ? dt / PRONE_DOWN_TIME : -dt / PRONE_UP_TIME), 0, 1)
    if (this.progress === 0) return
    this.middle.copy(middle)

    const speed = Math.hypot(velocity.x, velocity.z)
    const backward = velocity.x * Math.sin(this.yaw) + velocity.z * Math.cos(this.yaw) > 0.1
    this.phase = (this.phase + ((backward ? -1 : 1) * speed * dt * 2 * Math.PI) / CYCLE) % (2 * Math.PI)
    const ease = 1 - Math.exp(-8 * dt)
    const crawls = clamp((speed - 0.08) / 0.3, 0, 1)
    this.legs += (crawls - this.legs) * ease
    this.pull += ((aiming ? 0 : crawls) - this.pull) * ease
  }

  /** Go on while dead: the body stays down and goes limp. */
  updateDead(middle: Vector3, dt: number) {
    this.middle.copy(middle)
    this.limp = Math.min(1, this.limp + dt / LIMP_TIME)
    this.progress = Math.min(1, this.progress + dt / PRONE_DOWN_TIME)
    this.legs *= Math.exp(-8 * dt)
    this.pull *= Math.exp(-8 * dt)
  }

  /** Undo last frame's changes. Call before `SpineAim` and `LegIK` undo theirs. */
  restore() {
    if (!this.applied) return
    this.applied = false
    for (const { bone, saved } of this.parts.values()) bone.quaternion.copy(saved)
    this.parts.get('Hips')!.bone.position.copy(this.savedHips)
  }

  /** Call after everything else has posed `object`. */
  apply(object: Object3D, { soleY, aimYaw, lean }: PronePlace) {
    if (!this.isShown) return
    const share = smooth(this.progress, 0, 1)
    const limp = smooth(this.limp, 0, 1)
    object.updateMatrixWorld(true)
    this.applied = true
    for (const part of this.parts.values()) part.saved.copy(part.bone.quaternion)
    const hips = this.parts.get('Hips')!
    const head = this.parts.get('Head')!
    this.savedHips.copy(hips.bone.position)
    this.rememberArms(head, limp > 0)
    head.bone.getWorldQuaternion(head.lying)

    // The model looks along +Z, and the camera along -Z.
    _ground.setFromEuler(_euler.set(-this.slope, this.yaw + Math.PI, 0))
    const twist = clamp(wrapAngle(aimYaw - this.yaw), -PRONE_MAX_TWIST, PRONE_MAX_TWIST) - lean * LEAN_BEND
    this.layTrunk(twist * (1 - limp), limp)
    this.layLegs()
    if (limp > 0) {
      _world.copy(_ground).multiply(_tip.setFromAxisAngle(Y, 0.9)).multiply(_roll.setFromAxisAngle(X, 1.5)).multiply(head.rest)
      head.lying.slerp(_world, limp)
    }

    // Halfway, every joint is between the two poses.
    _middle.set(this.middle.x, soleY, this.middle.z)
    hips.bone.getWorldPosition(_hips)
    _to.set(Math.sin(this.phase) * 0.03 * this.legs, HIPS.up - 0.02 * limp, -HIPS.behind).applyQuaternion(_ground).add(_middle)
    hips.bone.position.copy(hips.bone.parent!.worldToLocal(_hips.lerp(_to, share)))
    hips.bone.parent!.getWorldQuaternion(_object)
    this.settle('Hips', _object, share)
    for (const [i, [name]] of TRUNK.entries()) if (i > 0) this.settle(name, this.parts.get(TRUNK[i - 1][0])?.lying, share)
    this.settle('Head', this.parts.get('Neck')?.lying, share)
    for (const side of ['Left', 'Right']) {
      this.settle(`${side}UpLeg`, hips.lying, share)
      this.settle(`${side}Leg`, this.parts.get(`${side}UpLeg`)?.lying, share)
      this.settle(`${side}Foot`, this.parts.get(`${side}Leg`)?.lying, share)
      this.settle(`${side}ToeBase`, this.parts.get(`${side}Foot`)?.lying, share)
    }
    hips.bone.updateMatrixWorld(true)
    if (share < 1) for (const side of ['Left', 'Right']) this.kneel(side)
    this.placeArms(head, share, limp)
  }

  /** Where the hands are, seen from the head. A dead body keeps its last ones. */
  private rememberArms(head: Part, isDead: boolean) {
    if (isDead) return
    head.bone.getWorldPosition(_head)
    for (const { upper, lower, hand, offset, turns } of this.arms) {
      hand.bone.getWorldPosition(offset).sub(_head)
      ;[upper, lower, hand].forEach(({ bone }, i) => bone.getWorldQuaternion(turns[i]))
    }
  }

  private layTrunk(twist: number, limp: number) {
    for (const [name, tip] of TRUNK) {
      const sway = Math.sin(this.phase) * 0.08 * this.legs * (name === 'Hips' ? 1 : -0.5)
      this.lay(name, twist * BACK_SHARE[name] + sway, tip + (LIMP_TIP - tip) * limp)
    }
  }

  private layLegs() {
    for (const side of [1, -1]) {
      const name = side === 1 ? 'Left' : 'Right'
      // Each leg is drawn up slowly and pushes the body on while it stretches.
      const drawn = this.legs * (0.5 - 0.5 * Math.cos(this.phase + (side === 1 ? 0 : Math.PI)))
      const roll = side * PUSH_ROLL * drawn
      this.lay(`${name}UpLeg`, -side * (SPREAD + PUSH_OUT * drawn), THIGH_TIP, roll)
      this.lay(`${name}Leg`, -side * (SPREAD * 0.8 - PUSH_SHIN * drawn), SHIN_TIP, roll)
      this.lay(`${name}Foot`, -side * (SPREAD + 0.15 - PUSH_SHIN * drawn), FOOT_TIP - 0.5 * drawn, roll)
      this.lay(`${name}ToeBase`, -side * (SPREAD + 0.15 - PUSH_SHIN * drawn), FOOT_TIP - 0.5 * drawn, roll)
    }
  }

  /** Tip a part forward from standing, then turn it to the left; `roll` turns it about its own length first. */
  private lay(name: string, turn: number, tip: number, roll = 0) {
    const part = this.parts.get(name)
    if (!part) return
    part.lying.copy(_ground)
      .multiply(_tip.setFromAxisAngle(Y, turn))
      .multiply(_tip.setFromAxisAngle(X, tip))
      .multiply(_roll.setFromAxisAngle(Y, roll))
      .multiply(part.rest)
  }

  /** Turn a bone `share` of the way to the lying pose. */
  private settle(name: string, parent: Quaternion | undefined, share: number) {
    const part = this.parts.get(name)
    if (!part || !parent) return
    part.bone.quaternion.slerp(_world.copy(parent).invert().multiply(part.lying), share)
  }

  /** Between standing and lying the legs would go through the ground, so fold them back on top of it. */
  private kneel(side: string) {
    const joints = ['UpLeg', 'Leg', 'Foot'].map((name) => this.parts.get(side + name)?.bone)
    for (let i = 0; i < 2; i++) {
      const [bone, end] = [joints[i], joints[i + 1]]
      if (!bone || !end) return
      bone.getWorldPosition(_from)
      end.getWorldPosition(_to).sub(_from)
      const length = _to.length()
      // Heights are along the slope's own up, seen from the ground under the body.
      const start = _pole.copy(_from).sub(_middle).dot(_up.set(0, 1, 0).applyQuaternion(_ground))
      const lowest = Math.max(JOINT_HEIGHT - start, -length)
      const down = _to.dot(_up)
      if (down >= lowest) continue
      _direction.set(0, 0, -0.05).applyQuaternion(_ground).add(_to).addScaledVector(_up, -down)
      _direction.addScaledVector(_up, -_direction.dot(_up)).setLength(Math.sqrt(Math.max(0, length * length - lowest * lowest))).addScaledVector(_up, lowest)
      swing(bone, _to, _direction)
      bone.updateMatrixWorld(true)
    }
  }

  private placeArms(head: Part, share: number, limp: number) {
    head.bone.getWorldPosition(_head)
    _up.set(0, 1, 0).applyQuaternion(_ground)
    const heightOf = (point: Vector3) => _from.copy(point).sub(_middle).dot(_up)
    const targets = this.arms.map(({ side, offset }) => {
      const target = offset.clone().add(_head)
      const pull = this.pull * share
      // The right hand carries the gun along, the left one reaches ahead and pulls.
      const reach = Math.cos(this.phase) * PULL
      if (side < 0) {
        target.add(_to.set(0, -CARRY_LOWER, -reach).applyQuaternion(_ground).multiplyScalar(pull))
      } else {
        _to.set(0.2, 0, 0.24 + reach).applyQuaternion(_ground).add(_head)
        _to.addScaledVector(_up, HAND_HEIGHT - heightOf(_to) + 0.05 * Math.max(0, Math.sin(this.phase)))
        target.lerp(_to, pull)
      }
      if (limp > 0) {
        _to.set(side * 0.42, 0, side > 0 ? 0.3 : 0.12).applyQuaternion(_ground).add(_middle).addScaledVector(_up, 0.04)
        target.lerp(_to, limp)
      }
      return target
    })
    // Both together, so the gun isn't bent out of the left hand.
    const lift = Math.max(0, ...targets.map((target) => HAND_HEIGHT * (1 - limp * 0.5) - heightOf(target))) * share
    this.arms.forEach((arm, i) => this.placeArm(arm, targets[i].addScaledVector(_up, lift), share, limp))
  }

  /** Reach for `target` with the elbow out to the side on the ground, or under the hand where there is room. */
  private placeArm({ side, upper, lower, hand, turns }: Arm, target: Vector3, share: number, limp: number) {
    // From the turns they had when standing, so that the forearm doesn't twist.
    this.turnTo(upper, turns[0])
    this.turnTo(lower, turns[1])
    upper.bone.getWorldPosition(_shoulder)
    lower.bone.getWorldPosition(_elbow)
    hand.bone.getWorldPosition(_wrist)
    const upperLength = _shoulder.distanceTo(_elbow)
    const lowerLength = _elbow.distanceTo(_wrist)

    _direction.copy(target).sub(_shoulder)
    const reach = clamp(_direction.length(), Math.abs(upperLength - lowerLength) + 0.01, (upperLength + lowerLength) * 0.998)
    _direction.normalize()
    _pole.copy(_elbow).sub(_shoulder).normalize()
    const room = smooth(_from.copy(target).sub(_middle).dot(_up), 0.26, 0.5)
    _to.set(side * (0.9 - 0.6 * room), -0.45 - 0.55 * room, -0.25).applyQuaternion(_ground)
    _pole.lerp(_to, share)
    _pole.addScaledVector(_direction, -_pole.dot(_direction)).normalize()
    const along = (upperLength * upperLength + reach * reach - lowerLength * lowerLength) / (2 * reach)
    const out = Math.sqrt(Math.max(0, upperLength * upperLength - along * along))

    _to.copy(_direction).multiplyScalar(along).addScaledVector(_pole, out)
    swing(upper.bone, _from.copy(_elbow).sub(_shoulder), _to)
    upper.bone.updateMatrixWorld(true)
    lower.bone.getWorldPosition(_elbow)
    hand.bone.getWorldPosition(_wrist)
    _to.copy(_shoulder).addScaledVector(_direction, reach).sub(_elbow)
    swing(lower.bone, _from.copy(_wrist).sub(_elbow), _to)
    lower.bone.updateMatrixWorld(true)

    const free = Math.max(side > 0 ? this.pull * share : 0, limp)
    _world.copy(turns[2])
    if (free > 0) {
      // Palm down, fingers ahead.
      _roll.copy(_ground).multiply(_tip.setFromAxisAngle(Y, -side * 1.2)).multiply(hand.rest)
      _world.slerp(_roll, free)
    }
    this.turnTo(hand, _world)
  }

  private turnTo({ bone }: Part, world: Quaternion) {
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(_parent).invert().multiply(world))
    bone.updateMatrixWorld(true)
  }
}

/** Rotate a bone so that something it carries moves from world direction `from` to `to`. */
function swing(bone: Object3D, from: Vector3, to: Vector3) {
  _tip.setFromUnitVectors(from.normalize(), to.normalize())
  bone.parent!.getWorldQuaternion(_parent)
  bone.quaternion.premultiply(_parent).premultiply(_tip).premultiply(_parent.invert())
}
