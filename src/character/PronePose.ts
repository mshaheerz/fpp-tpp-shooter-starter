import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { clamp, lerp, smooth, wrapAngle } from '../common/math'
import type { Lying } from '../player/prone'
import { PRONE_DOWN_TIME, PRONE_MAX_TWIST, PRONE_UP_TIME } from '../player/movementConstants'
import { findBoneByAnySuffix } from './rigHelpers'

/** Where the hips lie, in metres: above the ground and behind the middle of the capsule. */
const HIPS = { up: 0.14, behind: 0.4 }
/** How far (radians) each part is tipped forward from standing: the chest rests on the elbows. */
const TRUNK: Array<[bone: string, tip: number]> = [['Hips', 1.46], ['Spine', 1.22], ['Spine1', 1.02], ['Spine2', 0.9], ['Neck', 0.6]]
/** The same for a dead body, flat on the ground. */
const LIMP_TIP = 1.55
/** Where a hip joint is, in metres: beside the middle of the hips and behind them. */
const HIP_JOINT = { beside: 0.09, behind: 0.06 }
/** How far (radians) the legs are spread and rolled out, and the feet stretched, while lying still. */
const SPREAD = 0.17
const ROLL_OUT = 0.5
const FOOT_STRETCH = 0.73
/** The same foot when its leg is drawn up, and when it has pushed the body on. */
const FOOT_DRAWN = 0.15
const FOOT_PUSHED = 0.85
/** Metres per crawling cycle: one push with each leg and one pull with each arm. */
const CYCLE = 0.86
/** The part of a cycle a foot and a hand stay in one place on the ground. */
const FOOT_DOWN = 0.5
const HAND_DOWN = 0.45
/** The part of a cycle a stretched leg trails behind after its push, before it is drawn up. */
const FOOT_TRAILS = 0.23
/** How far (m) a foot and a hand are lifted on their way forward. */
const FOOT_LIFT = 0.04
const HAND_LIFT = 0.07
/** How far (m) outside its hip a foot is while crawling, and the most of its length a leg stretches. */
const FOOT_OUT = 0.13
const LEG_STRETCH = 0.985
const SIDEWAYS_STRETCH = 0.92
/** The knees point at least this much to the side (cosine from straight down) while crawling. */
const KNEE_DOWN = 0.35
/** Distance (m) from the middle of the body to the feet, which swing out in a turn. */
const LEGS_BEHIND = 0.9
/** Cycles per second at most. */
const MAX_PACE = 1.7
/** How much (radians) the hips and the chest turn and roll with every push. */
const SWAY = { hipsTurn: 0.14, hipsRoll: 0.16, chestTurn: 0.06, chestRoll: 0.05 }
/** How much each part of the back takes of a turn away from the legs, and of leaning out. */
const BACK_SHARE: Record<string, number> = { Hips: 0, Spine: 0.3, Spine1: 0.65, Spine2: 0.9, Neck: 1 }
const LEAN_BEND = 1
/** How far (m) the hand with the gun moves back and forth while crawling, and how much lower it is carried. */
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
const _hipsTo = new Vector3()
const _joint = new Vector3()
const _out = new Vector3()
const _front = new Vector3()
const _side = new Vector3()
const _scale = new Vector3()
const _basis = new Matrix4()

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
  /** Where in the crawling cycle the body is, 0 to 1. */
  private phase = 0
  /** Which way the body and its legs move over the ground, seen from the body: x to its left, z ahead. */
  private readonly heading = new Vector3(0, 0, 1)
  private readonly legHeading = new Vector3(0, 0, 1)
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
    let turned = 0
    if (lying) {
      // Only the way down begins somewhere else.
      if (this.progress === 0) this.yaw = lying.yaw
      turned = wrapAngle(lying.yaw - this.yaw) * (1 - Math.exp(-25 * dt))
      this.yaw += turned
      this.slope = lying.slope
    }
    this.progress = clamp(this.progress + (lying ? dt / PRONE_DOWN_TIME : -dt / PRONE_UP_TIME), 0, 1)
    if (this.progress === 0 || dt <= 0) return
    this.middle.copy(middle)

    const ease = 1 - Math.exp(-8 * dt)
    const speed = Math.hypot(velocity.x, velocity.z)
    _to.set(velocity.x, 0, velocity.z).applyAxisAngle(Y, -this.yaw - Math.PI)
    if (speed > 0.08) this.heading.lerp(_from.copy(_to).divideScalar(speed), ease)
    // In a turn the legs swing to the side, and shuffle along.
    _to.x -= (turned / dt) * LEGS_BEHIND
    const legSpeed = _to.length()
    if (legSpeed > 0.08) this.legHeading.lerp(_to.divideScalar(legSpeed), ease)
    this.phase = (this.phase + Math.min(legSpeed / CYCLE, MAX_PACE) * dt) % 1
    this.legs += (clamp((legSpeed - 0.08) / 0.3, 0, 1) - this.legs) * ease
    this.pull += ((aiming ? 0 : clamp((speed - 0.08) / 0.3, 0, 1)) - this.pull) * ease
  }

  /** Go on while dead: the body stays down and goes limp. */
  updateDead(middle: Vector3, dt: number) {
    this.middle.copy(middle)
    this.limp = Math.min(1, this.limp + dt / LIMP_TIME)
    this.progress = Math.min(1, this.progress + dt / PRONE_DOWN_TIME)
    this.legs *= Math.exp(-8 * dt)
    this.pull *= Math.exp(-8 * dt)
  }

  /** How much (0 to 1) the left hand crawls instead of holding the gun. */
  get leftHandShare(): number {
    return this.isShown ? this.pull * smooth(this.progress, 0, 1) : 0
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
    _middle.set(this.middle.x, soleY, this.middle.z)
    _up.set(0, 1, 0).applyQuaternion(_ground)
    _hipsTo.set(this.sway * 0.03, HIPS.up - 0.02 * limp, -HIPS.behind).applyQuaternion(_ground).add(_middle)
    this.layTrunk(twist * (1 - limp), limp)
    this.layLeg('Left', 1)
    this.layLeg('Right', -1)
    if (limp > 0) {
      _world.copy(_ground).multiply(_tip.setFromAxisAngle(Y, 0.9)).multiply(_roll.setFromAxisAngle(X, 1.5)).multiply(head.rest)
      head.lying.slerp(_world, limp)
    }

    // Halfway, every joint is between the two poses.
    hips.bone.getWorldPosition(_hips)
    hips.bone.position.copy(hips.bone.parent!.worldToLocal(_hips.lerp(_hipsTo, share)))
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

  /** 1 when the right leg and the left arm are furthest ahead, -1 for the other two. */
  private get sway(): number {
    return Math.cos(this.phase * 2 * Math.PI) * this.legs
  }

  private layTrunk(twist: number, limp: number) {
    const { sway } = this
    for (const [name, tip] of TRUNK) {
      const isHips = name === 'Hips'
      const turn = sway * (isHips ? SWAY.hipsTurn : -SWAY.chestTurn)
      // The hip of the leg that is drawn up comes off the ground.
      const roll = sway * (isHips ? -SWAY.hipsRoll : SWAY.chestRoll)
      this.lay(name, twist * BACK_SHARE[name] + turn, tip + (LIMP_TIP - tip) * limp, roll)
    }
  }

  /**
   * Crawl with one leg. Its foot stays in one place on the ground while the body
   * moves past it, and is then drawn up again with the knee out to the side.
   */
  private layLeg(name: string, side: number) {
    const [thigh, shin, foot, toes] = ['UpLeg', 'Leg', 'Foot', 'ToeBase'].map((part) => this.parts.get(name + part))
    const hips = this.parts.get('Hips')!
    if (!thigh || !shin || !foot) return
    hips.bone.getWorldScale(_scale)
    const scale = _scale.y
    const upper = shin.bone.position.length() * scale
    const lower = foot.bone.position.length() * scale
    const length = upper + lower
    _joint.copy(thigh.bone.position).multiplyScalar(scale).applyQuaternion(hips.lying).add(_hipsTo)

    // Where the ankle goes, seen from the middle of the body.
    const step = stepOf(this.phase + (side === 1 ? 0.5 : 0), FOOT_DOWN, FOOT_TRAILS)
    const half = (FOOT_DOWN * CYCLE) / 2
    const joint = -HIPS.behind - HIP_JOINT.behind
    _to.set(side * (HIP_JOINT.beside + Math.sin(SPREAD) * length), 0.1, joint - Math.cos(SPREAD) * length)
    // Going sideways or turning, the legs stay long and only swing out and back.
    const along = Math.min(1, Math.abs(this.legHeading.z))
    _from.set(
      side * Math.max(0.09, HIP_JOINT.beside + FOOT_OUT + side * this.legHeading.x * step.at * half),
      0.075 + FOOT_LIFT * step.lift,
      joint - length * lerp(SIDEWAYS_STRETCH, LEG_STRETCH, along) + half * along + this.legHeading.z * step.at * half,
    )
    _to.lerp(_from, this.legs).applyQuaternion(_ground).add(_middle)

    _direction.copy(_to).sub(_joint)
    const reach = clamp(_direction.length(), 0.25, length * 0.998)
    _direction.normalize()
    const knee = (upper * upper + reach * reach - lower * lower) / (2 * reach)
    const out = Math.sqrt(Math.max(1e-6, upper * upper - knee * knee))
    // The knee points down as far as the ground lets it, and else to the side.
    _pole.copy(_up).negate()
    _pole.addScaledVector(_direction, -_pole.dot(_direction)).normalize()
    _out.crossVectors(_direction, _pole).multiplyScalar(-side)
    const height = _from.copy(_joint).addScaledVector(_direction, knee).sub(_middle).dot(_up)
    const lowest = JOINT_HEIGHT - 0.01 + FOOT_LIFT * step.lift * this.legs
    const room = (height - lowest) / (out * Math.max(0.2, -_pole.dot(_up)))
    const down = clamp(room, -0.4, lerp(Math.cos(ROLL_OUT), KNEE_DOWN, this.legs))
    _pole.multiplyScalar(down).addScaledVector(_out, Math.sqrt(1 - down * down))

    _to.copy(_direction).multiplyScalar(knee).addScaledVector(_pole, out).normalize()
    this.layAlong(thigh, shin, _to)
    _direction.multiplyScalar(reach - knee).addScaledVector(_pole, -out).normalize()
    this.layAlong(shin, foot, _direction)
    const stretch = lerp(FOOT_STRETCH, lerp(FOOT_PUSHED, FOOT_DRAWN, 0.5 + 0.5 * step.at), this.legs)
    // `_roll` still holds how the shin is turned.
    _roll.multiply(_tip.setFromAxisAngle(X, stretch))
    for (const part of [foot, toes]) part?.lying.copy(_roll).multiply(part.rest)
  }

  /** Point a leg bone along `direction`, with its front towards `_pole`. Leaves the turn from standing in `_roll`. */
  private layAlong(part: Part, next: Part, direction: Vector3) {
    _front.copy(_pole).addScaledVector(direction, -_pole.dot(direction)).normalize()
    _from.copy(direction).negate()
    _side.crossVectors(_from, _front)
    _roll.setFromRotationMatrix(_basis.makeBasis(_side, _from, _front))
    part.lying.copy(_roll).multiply(part.rest)
    // The bones don't hang quite straight down when standing.
    _from.copy(next.bone.position).applyQuaternion(part.lying).normalize()
    part.lying.premultiply(_tip.setFromUnitVectors(_from, direction))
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
      const step = stepOf(this.phase, HAND_DOWN)
      if (side < 0) {
        target.add(_to.set(0, -CARRY_LOWER, -PULL * Math.cos(this.phase * 2 * Math.PI)).applyQuaternion(_ground).multiplyScalar(pull))
      } else {
        const reach = (step.at * HAND_DOWN * CYCLE) / 2
        _to.set(0.22 + this.heading.x * reach * 0.6, 0, 0.17 + this.heading.z * reach).applyQuaternion(_ground).add(_head)
        _to.addScaledVector(_up, HAND_HEIGHT - heightOf(_to) + HAND_LIFT * step.lift)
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

/**
 * A foot or hand that crawls: `at` goes from 1 (ahead) to -1 (behind) at an even
 * pace while it is on the ground, for `down` of a cycle. It stays behind for `trails`
 * of a cycle, and then goes back through the air.
 */
function stepOf(phase: number, down: number, trails = 0): { at: number; lift: number } {
  const part = phase % 1
  if (part < down) return { at: 1 - (2 * part) / down, lift: 0 }
  const swung = Math.max(0, (part - down - trails) / (1 - down - trails)) * Math.PI
  return { at: -Math.cos(swung), lift: Math.sin(swung) }
}

/** Rotate a bone so that something it carries moves from world direction `from` to `to`. */
function swing(bone: Object3D, from: Vector3, to: Vector3) {
  _tip.setFromUnitVectors(from.normalize(), to.normalize())
  bone.parent!.getWorldQuaternion(_parent)
  bone.quaternion.premultiply(_parent).premultiply(_tip).premultiply(_parent.invert())
}
