export const PLAYER_MAX_HP = 100

export const CAPSULE_RADIUS = 0.36
export const CAPSULE_HALF_HEIGHT = 0.55
export const EYE_HEIGHT_FRACTION = 0.82
export const GROUND_CHECK_DIST = 0.08
export const GROUND_NORMAL_Y_MIN = 0.6

export const CROUCH_HALF_HEIGHT_SCALE = 0.45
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

// ── Stair / step-up assist ─────────────────────────────────────────────────
// The player is a velocity-driven dynamic capsule (no Rapier autostep), so it
// can't climb stair risers on its own. `tryStepUp` lifts the capsule onto a low
// obstacle ahead when the space above it is clear. STEP_MAX_HEIGHT is the tallest
// step auto-mounted; anything taller reads as a wall (or a ledge to grab).
export const STEP_MAX_HEIGHT = 0.4
export const STEP_FORWARD_MARGIN = 0.12
// Visual smoothing after a step snap (Source-style): the body teleports up, but
// the rendered eye/character ease up to it so the climb looks smooth, not poppy.
// RATE is the exponential catch-up (1/s); MIN_SPEED is a floor so big steps still
// close quickly. Together they erase a 0.4 m step in roughly 90–120 ms.
export const STEP_SMOOTH_RATE = 12
export const STEP_SMOOTH_MIN_SPEED = 1.5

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
