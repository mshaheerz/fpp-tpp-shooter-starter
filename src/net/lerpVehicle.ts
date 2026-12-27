import { Quaternion } from 'three'
import { lerp, wrapAngle } from '../common/math'
import type { VehiclePose } from '../vehicle/Vehicle'

const _from = new Quaternion()
const _to = new Quaternion()

/** The pose of a car between two others. */
export function lerpVehicle(from: VehiclePose, to: VehiclePose, t: number): VehiclePose {
  const pose = from.map((value, i) => lerp(value, to[i], t)) as VehiclePose
  _from.set(from[3], from[4], from[5], from[6]).slerp(_to.set(to[3], to[4], to[5], to[6]), t).normalize()
  pose[3] = _from.x
  pose[4] = _from.y
  pose[5] = _from.z
  pose[6] = _from.w
  // The short way round.
  pose[12] = from[12] + wrapAngle(to[12] - from[12]) * t
  return pose
}
