import { AnimationClip, Matrix4, Quaternion, QuaternionKeyframeTrack, Vector3, type Object3D } from 'three'
import { clamp, lerp } from '../common/math'
import { findBoneByAnySuffix } from './rigHelpers'

/**
 * Animations for the knife and for throwing, posed here instead of loaded from files.
 *
 * Each pose says where the hands are relative to the eyes and which way the
 * blade points. The arms are then bent to reach. That keeps the knife in view
 * in first person and pointing where the player aims in both views.
 *
 * All directions are [right, up, forward] as the character sees them.
 */
type Vec3 = readonly [number, number, number]

interface HandPose {
  /** Wrist position from the eyes, in metres. */
  at: Vec3
  /** Where the thumb side of the fist points; for the right hand, the blade. */
  blade: Vec3
}

interface KnifePose {
  /** Seconds into the clip. */
  time: number
  right: HandPose
  left: HandPose
  /** Radians the chest is turned to the right. */
  turn: number
}

const GUARD: Omit<KnifePose, 'time'> = {
  right: { at: [0.18, -0.21, 0.36], blade: [-0.35, 0.75, 0.55] },
  left: { at: [-0.17, -0.3, 0.28], blade: [0.35, 0.9, 0.2] },
  turn: 0.2,
}
const LEFT_TUCKED: HandPose = { at: [-0.2, -0.33, 0.2], blade: [0.35, 0.9, 0.1] }

const HOLD: KnifePose[] = [
  { time: 0, ...GUARD },
  { time: 1.5, ...GUARD, right: { ...GUARD.right, at: [0.18, -0.218, 0.355] } },
  { time: 3, ...GUARD },
]
const SLASH: KnifePose[] = [
  { time: 0, ...GUARD },
  { time: 0.07, right: { at: [0.36, -0.08, 0.3], blade: [0.5, 0.65, 0.35] }, left: LEFT_TUCKED, turn: 0.5 },
  { time: 0.13, right: { at: [0.08, -0.13, 0.55], blade: [0.4, 0.4, 0.75] }, left: LEFT_TUCKED, turn: 0 },
  { time: 0.2, right: { at: [-0.24, -0.2, 0.42], blade: [-0.7, 0.4, 0.5] }, left: LEFT_TUCKED, turn: -0.45 },
  { time: 0.28, right: { at: [-0.26, -0.24, 0.38], blade: [-0.75, 0.4, 0.4] }, left: LEFT_TUCKED, turn: -0.45 },
  { time: 0.5, ...GUARD },
]
const THRUST: KnifePose[] = [
  { time: 0, ...GUARD },
  { time: 0.07, right: { at: [0.24, -0.24, 0.16], blade: [-0.1, 0.4, 0.9] }, left: LEFT_TUCKED, turn: 0.55 },
  { time: 0.14, right: { at: [0.05, -0.13, 0.66], blade: [-0.1, 0.25, 0.95] }, left: LEFT_TUCKED, turn: -0.45 },
  { time: 0.22, right: { at: [0.05, -0.14, 0.64], blade: [-0.1, 0.25, 0.95] }, left: LEFT_TUCKED, turn: -0.45 },
  { time: 0.48, ...GUARD },
]

/** A grenade carried low in front of the chest. */
const CARRIED: Omit<KnifePose, 'time'> = {
  right: { at: [0.16, -0.15, 0.4], blade: [-0.3, 0.9, 0.25] },
  left: { at: [-0.17, -0.36, 0.24], blade: [0.4, 0.85, 0.2] },
  turn: 0.05,
}
const THROW_READY: KnifePose[] = [
  { time: 0, ...CARRIED },
  { time: 1.4, ...CARRIED, right: { ...CARRIED.right, at: [0.16, -0.157, 0.397] } },
  { time: 2.8, ...CARRIED },
]
/** With the pin out, the arm is drawn back and the other one points ahead. */
const RAISED: Omit<KnifePose, 'time'> = {
  right: { at: [0.3, 0, 0.2], blade: [-0.45, 0.75, -0.3] },
  left: { at: [-0.12, -0.15, 0.48], blade: [0.5, 0.8, 0.2] },
  turn: 0.6,
}
/** The left hand comes to the grenade and pulls the pin out. */
const PULL: KnifePose[] = [
  { time: 0, ...CARRIED },
  { time: 0.12, right: { at: [0.1, -0.15, 0.4], blade: [-0.3, 0.9, 0.2] }, left: { at: [0.01, -0.12, 0.41], blade: [0.5, 0.8, 0.2] }, turn: 0.05 },
  { time: 0.22, right: { at: [0.16, -0.16, 0.34], blade: [-0.35, 0.85, 0.1] }, left: { at: [-0.16, -0.2, 0.36], blade: [0.5, 0.8, 0.2] }, turn: 0.25 },
  { time: 0.42, ...RAISED },
]
/** Throwing it. It leaves the hand after `RELEASE_TIME`. */
const THROW_HOLD: KnifePose[] = [
  { time: 0, ...RAISED },
  { time: 1.2, ...RAISED, right: { ...RAISED.right, at: [0.3, -0.007, 0.196] } },
  { time: 2.4, ...RAISED },
]
const THROW: KnifePose[] = [
  { time: 0, ...RAISED },
  { time: 0.09, right: { at: [0.34, 0.06, 0.06], blade: [-0.4, 0.7, -0.5] }, left: { at: [-0.12, -0.2, 0.42], blade: [0.5, 0.8, 0.2] }, turn: 0.65 },
  { time: 0.18, right: { at: [0.14, 0.03, 0.62], blade: [-0.5, 0.5, 0.6] }, left: LEFT_TUCKED, turn: -0.2 },
  { time: 0.3, right: { at: [-0.08, -0.26, 0.52], blade: [-0.7, 0.2, 0.6] }, left: LEFT_TUCKED, turn: -0.5 },
  { time: 0.5, right: { at: [0.16, -0.36, 0.3], blade: [-0.4, 0.7, 0.5] }, left: LEFT_TUCKED, turn: 0 },
]
export const RELEASE_TIME = 0.17
export const THROW_TIME = 0.5
const CLIPS: Record<string, KnifePose[]> = { knife_hold: HOLD, knife_slash: SLASH, knife_thrust: THRUST, throw_ready: THROW_READY, throw_pull: PULL, throw_hold: THROW_HOLD, throw: THROW }

const FRAME_TIME = 1 / 60
/** Radians the chest leans forward. */
const LEAN = 0.1
/** Which way the elbows point: outward and down. */
const ELBOW: Vec3 = [0.45, -1, -0.25]
/** Direction of a fist's thumb side in the right hand bone; +Y is the fingers, +Z the palm. */
const FIST_AXIS = new Vector3(0.92, 0.39, 0).normalize()
/** Bend of each finger joint from the knuckle out, in radians. */
const FIST_CURL = [1.4, 1.15, 0.6]
const RELAXED_CURL = [0.75, 0.8, 0.45]
/** Right thumb joints wrapped over the handle. The left ones are mirrored. */
const THUMB: Array<[number, number, number, number]> = [
  [0.19, 0.07, -0.2, 0.96],
  [-0.01, 0.27, 0.38, 0.88],
  [-0.02, 0.14, 0.14, 0.98],
]

interface Arm {
  shoulder: Object3D
  elbow: Object3D
  hand: Object3D
  upperLength: number
  foreLength: number
  /** World rotations in the T-pose, and which way the upper arm points in it. */
  restShoulder: Quaternion
  restElbow: Quaternion
  restDirection: Vector3
}

const _q = new Quaternion()
const _parentQ = new Quaternion()
const _basis = new Matrix4()
const _scale = new Vector3()

/** The character faces +Z with its left at +X. */
const toWorld = ([right, up, forward]: Vec3) => new Vector3(-right, up, forward)

const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
const mixHand = (a: HandPose, b: HandPose, t: number): HandPose => ({ at: mix(a.at, b.at, t), blade: mix(a.blade, b.blade, t) })

function poseAt(poses: KnifePose[], time: number): KnifePose {
  const next = Math.max(1, poses.findIndex((pose) => pose.time >= time))
  const [a, b] = [poses[next - 1], poses[next]]
  const x = clamp((time - a.time) / (b.time - a.time), 0, 1)
  const t = x * x * (3 - 2 * x)
  return { time, right: mixHand(a.right, b.right, t), left: mixHand(a.left, b.left, t), turn: lerp(a.turn, b.turn, t) }
}

/** Rotation whose X axis is `x` and whose Y axis is as close to `y` as possible. */
function frame(x: Vector3, y: Vector3): Quaternion {
  const ax = x.clone().normalize()
  const ay = y.clone().addScaledVector(ax, -y.dot(ax)).normalize()
  return new Quaternion().setFromRotationMatrix(_basis.makeBasis(ax, ay, ax.clone().cross(ay)))
}

function setWorldRotation(bone: Object3D, rotation: Quaternion) {
  bone.parent!.getWorldQuaternion(_parentQ)
  bone.quaternion.copy(_parentQ.invert()).multiply(rotation)
  bone.updateMatrixWorld(true)
}

const worldPosition = (bone: Object3D) => bone.getWorldPosition(new Vector3())
const worldRotation = (bone: Object3D) => bone.getWorldQuaternion(new Quaternion())

/** Make the knife clips for a rig standing in its T-pose. Empty if bones are missing. */
export function buildKnifeClips(root: Object3D): Map<string, AnimationClip> {
  const clips = new Map<string, AnimationClip>()
  const bone = (name: string) => findBoneByAnySuffix(root, [name])
  const body = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'].map(bone)
  const armBones = ['Left', 'Right'].flatMap((side) => ['Shoulder', 'Arm', 'ForeArm', 'Hand'].map((part) => bone(side + part)))
  const posed = [...body, ...armBones].filter((b) => b !== null)
  if (posed.length < body.length + armBones.length) return clips

  root.updateMatrixWorld(true)
  const [, spine, spine1, spine2, , head] = posed
  const arm = (side: 'Left' | 'Right'): Arm => {
    const [shoulder, elbow, hand] = ['Arm', 'ForeArm', 'Hand'].map((part) => bone(side + part)!)
    const [s, e, h] = [shoulder, elbow, hand].map(worldPosition)
    return {
      shoulder, elbow, hand,
      upperLength: s.distanceTo(e),
      foreLength: e.distanceTo(h),
      restShoulder: worldRotation(shoulder),
      restElbow: worldRotation(elbow),
      restDirection: e.sub(s).normalize(),
    }
  }
  const right = arm('Right')
  const left = arm('Left')

  // The fingers never move, so they're posed once.
  for (const [side, curl] of [['Right', FIST_CURL], ['Left', RELAXED_CURL]] as const) {
    for (const finger of ['Index', 'Middle', 'Ring', 'Pinky', 'Thumb']) {
      for (let joint = 0; joint < 3; joint++) {
        const node = bone(`${side}Hand${finger}${joint + 1}`)
        if (!node) continue
        posed.push(node)
        if (finger !== 'Thumb') node.quaternion.setFromAxisAngle(_scale.set(1, 0, 0), curl[joint])
        else if (side === 'Right') node.quaternion.fromArray(THUMB[joint]).normalize()
      }
    }
  }

  const rest = posed.map((b) => b.quaternion.clone())
  const spineBones = [spine, spine1, spine2]
  const headRotation = worldRotation(head)
  const axis = new Vector3()

  const applyPose = (pose: KnifePose) => {
    posed.forEach((b, i) => b.quaternion.copy(rest[i]))
    root.updateMatrixWorld(true)
    for (const b of spineBones) {
      // Turning about +Y is to the left, about +X is a forward lean.
      _q.setFromAxisAngle(axis.set(1, 0, 0), LEAN / 3).multiply(new Quaternion().setFromAxisAngle(axis.set(0, 1, 0), -pose.turn / 3))
      setWorldRotation(b, _q.clone().multiply(worldRotation(b)))
    }
    setWorldRotation(head, headRotation)
    const eyes = worldPosition(head)
    reach(right, eyes, pose.right, 1)
    reach(left, eyes, pose.left, -1)
  }

  for (const [name, poses] of Object.entries(CLIPS)) {
    const duration = poses[poses.length - 1].time
    const frames = Math.round(duration / FRAME_TIME)
    const times: number[] = []
    const values: number[][] = posed.map(() => [])
    for (let i = 0; i <= frames; i++) {
      times.push((i / frames) * duration)
      applyPose(poseAt(poses, times[i]))
      posed.forEach((b, j) => values[j].push(...b.quaternion.toArray()))
    }
    clips.set(name, new AnimationClip(name, duration, posed.map((b, i) => new QuaternionKeyframeTrack(`${b.name}.quaternion`, times, values[i]))))
  }
  return clips
}

/** Bend one arm so the hand gets to its place. `side` is 1 for right, -1 for left. */
function reach(arm: Arm, eyes: Vector3, { at, blade }: HandPose, side: 1 | -1) {
  const from = worldPosition(arm.shoulder)
  const toHand = toWorld(at).add(eyes).sub(from)
  const { upperLength: a, foreLength: b } = arm
  const distance = clamp(toHand.length(), Math.abs(a - b) + 0.01, (a + b) * 0.995)
  toHand.normalize()

  // Two-bone reach: the law of cosines gives the elbow, `ELBOW` which way it bends.
  const elbowSide = toWorld([ELBOW[0] * side, ELBOW[1], ELBOW[2]])
  elbowSide.addScaledVector(toHand, -elbowSide.dot(toHand)).normalize()
  const cos = clamp((a * a + distance * distance - b * b) / (2 * a * distance), -1, 1)
  const upper = toHand.clone().multiplyScalar(cos).addScaledVector(elbowSide, Math.sqrt(1 - cos * cos))
  const fore = toHand.clone().multiplyScalar(distance).addScaledVector(upper, -a).normalize()

  // In the T-pose the elbow bends forward, so match that side of the arm to the bend.
  const hinge = upper.clone().cross(fore).normalize()
  const restFrame = frame(arm.restDirection, new Vector3(0, 0, 1)).invert()
  const turned = (direction: Vector3, rest: Quaternion) =>
    frame(direction, hinge.clone().cross(direction)).multiply(restFrame).multiply(rest)
  setWorldRotation(arm.shoulder, turned(upper, arm.restShoulder))

  // A fist holds the handle across the palm, with the knuckles along the forearm.
  const localBlade = FIST_AXIS.clone()
  localBlade.x *= side
  const hand = frame(toWorld(blade), fore).multiply(frame(localBlade, new Vector3(0, 1, 0)).invert())

  // Real forearms twist along their length, so the forearm takes half the hand's roll.
  const straight = turned(fore, arm.restElbow)
  const palm = new Vector3(0, 0, 1)
  const wanted = palm.clone().applyQuaternion(hand)
  const current = palm.applyQuaternion(straight)
  for (const v of [wanted, current]) v.addScaledVector(fore, -v.dot(fore)).normalize()
  const roll = Math.atan2(current.clone().cross(wanted).dot(fore), current.dot(wanted))
  setWorldRotation(arm.elbow, _q.setFromAxisAngle(fore, roll / 2).clone().multiply(straight))
  setWorldRotation(arm.hand, hand)
}
