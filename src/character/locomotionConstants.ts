/**
 * Shared locomotion-animation thresholds. Used by both the player's
 * `ThirdPersonCharacter` and the AI `Enemy` rig so walk/run/idle selection is
 * consistent between them.
 *
 * Sit between WALK_SPEED (1.5) and RUN_SPEED (5.5): anything above ~3 m/s counts
 * as a jog/run for animation purposes. Below MOVE_SPEED_THRESHOLD the character
 * returns to idle.
 */
export const RUN_SPEED_THRESHOLD = 3.0
export const MOVE_SPEED_THRESHOLD = 0.3
/** Rate the body yaw slerps toward the aim direction. */
export const YAW_LERP_RATE = 20
/** Rate the legs turn toward the movement direction. */
export const LEG_YAW_LERP_RATE = 12
/** Furthest the legs turn away from the aim direction (radians). */
export const MAX_LEG_YAW = Math.PI / 3
/**
 * Sideways speed relative to forward speed needed to start / keep strafing.
 * Both are above 1 so that diagonals always walk or run with turned legs.
 */
export const STRAFE_ENTER_RATIO = 2
export const STRAFE_EXIT_RATIO = 1.4
/** Slowest and fastest a movement clip may play to match the ground speed. */
export const MIN_STRIDE_RATE = 0.5
export const MAX_STRIDE_RATE = 1.8
/** Seconds of falling (not jumping) before the air pose shows. */
export const AIRBORNE_ANIM_DELAY = 0.15
/** Point of the jump clip shown while falling far, before the legs reach for the ground. */
export const FALL_POSE = 0.75
/** Seconds before touchdown that the legs reach for the ground. */
export const REACH_TIME = 0.17
/** Fastest the jump pose changes, per second. */
export const JUMP_POSE_RATE = 1.8
/** Seconds to recover from a standing jump. */
export const JUMP_LAND_TIME = 0.4
/** Lean (radians) toward the wall while hanging. */
export const HANG_LEAN = 0.2
