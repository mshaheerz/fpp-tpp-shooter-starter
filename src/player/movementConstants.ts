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

// ── Lying down ─────────────────────────────────────────────────────────────
/** The capsule while lying: around the head and chest, half a metre high. */
export const PRONE_RADIUS = 0.25
export const PRONE_HALF_HEIGHT = 0.01
/** Speeds (m/s) while crawling, and with the gun held still to aim or shoot. */
export const PRONE_SPEED = 0.95
export const PRONE_AIM_SPEED = 0.4
/** Seconds to lie down and to get up to a crouch. */
export const PRONE_DOWN_TIME = 0.55
export const PRONE_UP_TIME = 0.5
/** From the middle of the capsule to the toes (m). */
export const PRONE_LEGS = 1.4
/** Fastest the body turns on the ground, radians per second. */
export const PRONE_TURN_RATE = 4
/** Furthest (radians) the view turns away from the legs, where they can't follow. */
export const PRONE_MAX_TWIST = 1
/** How far (radians) below and above the slope of the ground a lying player can look. */
export const PRONE_LOOK_DOWN = 0.4
export const PRONE_LOOK_UP = 0.65
/** Lying, the head leans out this much less. */
export const PRONE_LEAN_SHARE = 0.65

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

// ── Climbing over and onto things ──────────────────────────────────────────
/** Highest top (m above the feet) climbed from where the player is; higher ones are jumped at and hung from. */
export const CLIMB_MAX_HEIGHT = 2.45
/** How far (m) from the middle of the body something may be, and how much further for each m/s. */
export const CLIMB_REACH = 0.85
export const CLIMB_REACH_PER_SPEED = 0.08
/** Highest top (m) that is swung over; higher ones are climbed onto if there is room on top. */
export const VAULT_MAX_HEIGHT = 1.55
/** Things less deep (m) than this are always crossed, because there is hardly room to stand on them. */
export const VAULT_THIN = 0.3
