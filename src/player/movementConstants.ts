export const PLAYER_MAX_HP = 100

export const CAPSULE_RADIUS = 0.36
export const CAPSULE_HALF_HEIGHT = 0.55
export const EYE_HEIGHT_FRACTION = 0.82
/** Closer to the ground than this (m) counts as standing on it. */
export const GROUND_CHECK_DIST = 0.1
/** The feet are kept this far (m) above the ground, so it can't push the player. */
export const GROUND_SKIN = 0.005
/** Steepest ground to stand on: 0.6 is about 53 degrees. */
export const GROUND_NORMAL_Y_MIN = 0.6

export const CROUCH_HALF_HEIGHT_SCALE = 0.45
/** Highest (m) the head may be above the ground while crouching, moving or not. */
export const CROUCHED_TOP = 1.15
export const CROUCH_SPEED_SCALE = 0.5
export const CROUCH_TRANSITION_SPEED = 9

export const WALK_SPEED = 1.5
export const RUN_SPEED = 5.5
export const GROUND_ACCEL = 25
export const AIR_ACCEL = 8
export const FRICTION = 6.0
/** Heavier than real gravity, so jumps feel quick instead of floaty. */
export const PLAYER_GRAVITY_SCALE = 1.6
/** How high (m) the feet rise when Space is held. */
export const JUMP_HEIGHT = 1.1
export const JUMP_VELOCITY = Math.sqrt(2 * 9.81 * PLAYER_GRAVITY_SCALE * JUMP_HEIGHT)
export const COYOTE_TIME = 0.12
export const JUMP_BUFFER_TIME = 0.12
/** Share of the take-off speed kept when Space is only tapped. */
export const JUMP_TAP_SPEED = 0.75
export const MAX_FALL_SPEED = -53
/** Below this height (m) a player has left the map and is put back. */
export const FALL_OUT_Y = -10

// ── Slide ──────────────────────────────────────────────────────────────────
/** Slowest sprint (m/s) that can turn into a slide. */
export const SLIDE_MIN_SPEED = 4
/** Speed (m/s) added when a slide begins, and the most there can be. */
export const SLIDE_BOOST = 1.8
export const SLIDE_MAX_SPEED = 7.2
/** Speed lost per second. From the fastest slide to the end of it takes about a second and 5 m. */
export const SLIDE_DECEL = 4.8
export const SLIDE_END_SPEED = 2.2
/** Seconds between the end of a slide and the next one. */
export const SLIDE_COOLDOWN = 0.5

// ── Lean ───────────────────────────────────────────────────────────────────
/** How far (m) the head goes to the side. */
export const LEAN_REACH = 0.33
/** Rate the body eases into a lean, 1/s. */
export const LEAN_RATE = 11
/** Room (m) the head needs around it. */
export const LEAN_HEAD_RADIUS = 0.16

// ── Slopes and stairs ──────────────────────────────────────────────────────
/** Tallest step (m) walked up or down; anything taller is a wall, ledge or drop. */
export const STEP_MAX_HEIGHT = 0.4
// The body follows every step exactly, but the camera and character ease after
// it. RATE is the exponential catch-up (1/s), MIN_SPEED a floor for its end.
export const STEP_SMOOTH_RATE = 12
export const STEP_SMOOTH_MIN_SPEED = 0.3

// ── Ledge grab / climb ─────────────────────────────────────────────────────
// Heights are relative to the capsule center unless noted.
export const LEDGE_CHEST_OFFSET = 0.35
/** Where to feel for a wall: chest first, then lower for waist-high walls. */
export const LEDGE_WALL_PROBES = [LEDGE_CHEST_OFFSET, -0.15, -0.6]
export const LEDGE_FORWARD_REACH = 0.6
export const LEDGE_WALL_NORMAL_MAX_Y = 0.35
export const LEDGE_STAND_CLEARANCE = (CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS) * 2 + 0.05
export const LEDGE_SHIMMY_OBSTACLE_REACH = CAPSULE_RADIUS + 0.1
/** Lowest and highest wall top that can be grabbed. */
export const LEDGE_TOP_MIN_RELATIVE = -0.7
export const LEDGE_TOP_MAX_RELATIVE = 0.85
export const LEDGE_REGRAB_COOLDOWN = 0.35
/** Rate the body eases into its place on the wall instead of snapping. */
export const LEDGE_SETTLE_RATE = 14
/** Holding W this long (s) while hanging climbs up. */
export const LEDGE_HOLD_TO_CLIMB = 0.3
export const LEDGE_SHIMMY_SPEED = 0.4
