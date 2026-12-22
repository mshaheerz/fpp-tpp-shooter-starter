import type { Vector3 } from 'three'
import { clamp, wrapAngle } from '../common/math'
import type { LocomotionState } from './CharacterAnimator'
import {
  MAX_LEG_YAW,
  MOVE_SPEED_THRESHOLD,
  RUN_SPEED_THRESHOLD,
  STRAFE_ENTER_RATIO,
  STRAFE_EXIT_RATIO,
} from './locomotionConstants'

/** What the legs should do for the current movement. */
export interface GroundMove {
  state: LocomotionState
  /** Speed along the clip's direction (m/s), negative when moving backward. */
  speed: number
  /** Yaw from the aim direction that lines the clip up with the movement. */
  legYaw: number
}

/**
 * Choose the movement clip from the velocity relative to where the body faces.
 * `previous` is the last result, used to keep the choice from flickering.
 */
export function pickGroundMove(
  velocity: Vector3,
  facingYaw: number,
  previous: LocomotionState,
  crouching = false,
): GroundMove {
  const speed = Math.hypot(velocity.x, velocity.z)
  if (speed < MOVE_SPEED_THRESHOLD) return { state: crouching ? 'crouchIdle' : 'idle', speed: 0, legYaw: 0 }

  const sin = Math.sin(facingYaw)
  const cos = Math.cos(facingYaw)
  const forward = velocity.x * sin + velocity.z * cos
  const right = velocity.z * sin - velocity.x * cos
  // Movement direction as a yaw from the aim: 0 is forward, negative is right.
  const heading = Math.atan2(-right, forward)
  const legYawFrom = (clipHeading: number) =>
    clamp(wrapAngle(heading - clipHeading), -MAX_LEG_YAW, MAX_LEG_YAW)

  // Needing a clearer lead to start a strafe than to keep it stops the clips
  // from flipping back and forth near the boundary.
  const strafing = /strafe/i.test(previous)
  const ratio = strafing ? STRAFE_EXIT_RATIO : STRAFE_ENTER_RATIO
  if (Math.abs(right) > Math.abs(forward) * ratio) {
    if (right > 0) return { state: crouching ? 'crouchStrafeR' : 'strafeR', speed, legYaw: legYawFrom(-Math.PI / 2) }
    return { state: crouching ? 'crouchStrafeL' : 'strafeL', speed, legYaw: legYawFrom(Math.PI / 2) }
  }

  const running = speed > RUN_SPEED_THRESHOLD
  if (forward < 0) {
    const state = crouching ? 'crouchWalk' : running ? 'runBack' : 'back'
    return { state, speed: -speed, legYaw: legYawFrom(Math.PI) }
  }
  return { state: crouching ? 'crouchWalk' : running ? 'run' : 'walk', speed, legYaw: legYawFrom(0) }
}
