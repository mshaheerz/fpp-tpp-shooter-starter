import RAPIER from '@dimforge/rapier3d-compat'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { clamp } from '../common/math'

/** The joints of a ragdoll. Every body has to be unturned when they are made, so its own directions are the world's. */

/** A joint that can still hold a pose for a moment. */
export interface Muscle {
  joint: RAPIER.ImpulseJoint
  /** The angles of the pose, around x and, for a socket, y and z. */
  pose: number[]
  strength: number
}

/** How far (radians) a joint turns to each side. */
export interface Reach {
  twist: number
  forward: number
  sideways: number
}

const ANGLES = [RAPIER.JointAxis.AngX, RAPIER.JointAxis.AngY, RAPIER.JointAxis.AngZ]
/** Resistance of the joints, so that limbs don't swing like ropes. */
const DAMPING = { limp: 2, stiff: 15 }
/** Radians a joint may be beyond its reach at first without being pulled back at once. */
const SLACK = 0.08

/** The engine can limit and move sockets, but the library only offers that for hinges. */
interface AxisControl {
  jointSetLimits(handle: number, axis: number, min: number, max: number): void
  jointConfigureMotorPosition(handle: number, axis: number, target: number, stiffness: number, damping: number): void
  jointConfigureMotorVelocity(handle: number, axis: number, target: number, damping: number): void
}
const control = (joint: RAPIER.ImpulseJoint) => (joint as unknown as { rawSet: AxisControl }).rawSet

const _basis = new Matrix4()

/** Rotation whose x axis is `x`, with y as close to `y` as possible. */
function facing(x: Vector3, y: Vector3): Quaternion {
  const z = new Vector3().crossVectors(x, y)
  if (z.lengthSq() < 1e-4) z.crossVectors(x, Math.abs(x.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0))
  z.normalize()
  return new Quaternion().setFromRotationMatrix(_basis.makeBasis(x, new Vector3().crossVectors(z, x), z))
}

const from = (at: Vector3, body: RAPIER.RigidBody) => {
  const { x, y, z } = body.translation()
  return { x: at.x - x, y: at.y - y, z: at.z - z }
}

/**
 * A joint that turns every way, like a shoulder. `rest` is the middle of its
 * reach, `points` where the child points now, and `side` the axis it bends
 * forward about.
 */
export function socket(
  world: RAPIER.World, parent: RAPIER.RigidBody, child: RAPIER.RigidBody, at: Vector3,
  rest: Vector3, points: Vector3, side: Vector3, reach: Reach, strength: number,
): Muscle {
  const data = RAPIER.JointData.spherical(from(at, parent), from(at, child))
  const joint = world.createImpulseJoint(data, parent, child, true)
  const frame = facing(rest, side)
  // Without twist right now, so nothing snaps around when it begins.
  const turned = new Quaternion().setFromUnitVectors(rest, points).multiply(frame)
  joint.setFrameX1(frame)
  joint.setFrameX2(turned)
  joint.setContactsEnabled(false)

  const now = frame.clone().invert().multiply(turned)
  if (now.w < 0) now.set(-now.x, -now.y, -now.z, -now.w)
  const pose = [now.x, now.y, now.z].map((part) => 2 * Math.asin(clamp(part, -1, 1)))
  const reaches = [reach.twist, reach.forward, reach.sideways]
  ANGLES.forEach((axis, i) => {
    control(joint).jointSetLimits(joint.handle, axis, Math.min(-reaches[i], pose[i] - SLACK), Math.max(reaches[i], pose[i] + SLACK))
  })
  return { joint, pose, strength }
}

/** The axis that `child` is bent about from `parent`; a straight limb bends toward `toward`. */
export function bend(parent: Vector3, child: Vector3, toward: Vector3): Vector3 {
  const axis = new Vector3().crossVectors(parent, child)
  if (axis.length() < 0.2) axis.crossVectors(parent, toward)
  return axis.normalize()
}

/** An elbow or a knee: it bends one way up to `most` radians. */
export function hinge(
  world: RAPIER.World, parent: RAPIER.RigidBody, child: RAPIER.RigidBody, at: Vector3,
  parentPoints: Vector3, childPoints: Vector3, axis: Vector3, most: number, strength: number,
): Muscle {
  const data = RAPIER.JointData.revolute(from(at, parent), from(at, child), axis)
  const joint = world.createImpulseJoint(data, parent, child, true)
  joint.setFrameX1(facing(axis, parentPoints))
  joint.setFrameX2(facing(axis, childPoints))
  joint.setContactsEnabled(false)
  const now = Math.atan2(new Vector3().crossVectors(parentPoints, childPoints).dot(axis), parentPoints.dot(childPoints))
  control(joint).jointSetLimits(joint.handle, ANGLES[0], Math.min(0.03, now - SLACK), Math.max(most, now + SLACK))
  return { joint, pose: [now], strength }
}

/** Keep the pose with `share` (0 to 1) of the strength. */
export function holdPose(muscles: Muscle[], share: number) {
  for (const { joint, pose, strength } of muscles) {
    const stiffness = strength * share * share
    const damping = DAMPING.limp + 2 * Math.sqrt(strength) * 0.5 * share
    pose.forEach((angle, i) => control(joint).jointConfigureMotorPosition(joint.handle, ANGLES[i], angle, stiffness, damping))
  }
}

/** Hold no pose any more. */
export function letGo(muscles: Muscle[], resistance: keyof typeof DAMPING) {
  for (const { joint, pose } of muscles) {
    pose.forEach((_, i) => control(joint).jointConfigureMotorVelocity(joint.handle, ANGLES[i], 0, DAMPING[resistance]))
  }
}
