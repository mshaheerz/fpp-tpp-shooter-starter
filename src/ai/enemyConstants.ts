import type { Vector3 } from 'three'

/**
 * Shared tuning + small math helpers for the enemy AI. Kept separate from
 * `Enemy.ts` so the numbers are easy to find/tune.
 */

// ── Capsule (matches the player default for consistent hit detection) ─────────
export const ENEMY_RADIUS = 0.36
export const ENEMY_HALF_HEIGHT = 0.55
export const ENEMY_FULL_HALF = ENEMY_HALF_HEIGHT + ENEMY_RADIUS // center→feet
export const ENEMY_MAX_HP = 100

// ── Senses ───────────────────────────────────────────────────────────────────
export const VISION_RANGE = 34       // metres
export const ALERT_VISION_RANGE = 48 // the same once they are in a fight
/** How much of that is left in the dark, rain or fog. */
export let sight = 1
export const setSight = (share: number) => { sight = share }
/** Someone lying down is only noticed within this share of it, until a fight begins. */
export const PRONE_VISIBILITY = 0.6
export const VISION_HALF_ANGLE = 1.2 // radians to each side of where they look
export const CLOSE_SENSE_RANGE = 2.5 // notices the player here from any side
export const LOOK_INTERVAL = 0.12    // seconds between line-of-sight checks
export const NOTICE_TIME_NEAR = 0.25 // seconds in view before reacting, up close
export const NOTICE_TIME_FAR = 1.3   // the same at the edge of vision
export const GUNSHOT_RANGE = 28      // hears the player's shots from this far
export const CALL_OUT_RANGE = 14     // warns teammates within this distance
export const GIVE_UP_TIME = 5        // seconds without seeing the player

// ── Shooting ─────────────────────────────────────────────────────────────────
export const ATTACK_RANGE = 34
export const GOOD_AIM_RANGE = 16     // beyond this, hits get rare
export const FIRE_INTERVAL = 0.25    // seconds between shots
export const BURST_MIN = 2           // shots per burst
export const BURST_MAX = 5
export const BURST_PAUSE_MIN = 0.6   // seconds between bursts
export const BURST_PAUSE_MAX = 1.3
export const AIM_ERROR_BASE = 0.12   // radians of spread
export const AIM_ERROR_SETTLED = 0.04
export const AIM_SETTLE_TIME = 0.8   // seconds to settle aim
export const RUN_ACCURACY = 0.6      // hit chance multiplier while running
export const DODGE_ACCURACY = 0.55   // hit chance multiplier on a sprinting player
export const PRONE_ACCURACY = 0.6     // hit chance multiplier on someone lying far away
export const ENEMY_DAMAGE = 9        // per hit
export const MAG_SIZE = 30
export const RELOAD_TIME = 2.4       // seconds
export const LOW_MAG = 10            // reload behind cover with this many left

// ── Tactics ──────────────────────────────────────────────────────────────────
export const CLOSE_FIGHT_RANGE = 5   // closer than this, cover is no use
export const HIDE_MIN = 0.7          // seconds behind cover between peeks
export const HIDE_MAX = 1.8
export const PEEK_MIN = 1.4          // seconds spent shooting from cover
export const PEEK_MAX = 2.8
export const PEEKS_PER_SPOT = 3      // then they move, so they're hard to predict
export const PINNED_TIME = 1.1       // seconds they stay down after a near miss
export const NEAR_MISS = 1.6         // bullets passing this close (m) make them duck
export const SUPPRESS_TIME = 3.5     // seconds they keep shooting at where the target hid
export const ADVANCE_TIME = 5        // seconds without seeing the target before going to look
export const COVER_RETRY_TIME = 2.5  // seconds in the open before looking for cover again

// ── Movement ─────────────────────────────────────────────────────────────────
export const PATROL_SPEED = 1.6      // m/s
export const SEARCH_SPEED = 3.4
export const CHASE_SPEED = 4.2
export const STRAFE_SPEED = 1.9
export const ENGAGE_RANGE = 9        // closer than this, circle instead of advancing
export const BACK_OFF_RANGE = 4      // closer than this, step back
export const PERSONAL_SPACE = 1.5    // metres enemies keep from each other
export const REPATH_INTERVAL = 0.4   // seconds between chase path updates
export const ACCELERATION = 9        // how quickly speed changes, 1/s

/** Seconds a body stays before it sinks into the ground. */
export const CORPSE_TIME = 7

// ── Territory (guard zone) ────────────────────────────────────────────────────
export const TERRITORY_RADIUS_BASE = 13
export const TERRITORY_RADIUS_JITTER = 5

/** A territory radius randomized around the base. */
export function randomTerritoryRadius(): number {
  return TERRITORY_RADIUS_BASE + (Math.random() - 0.5) * 2 * TERRITORY_RADIUS_JITTER
}

/** Horizontal (XZ) distance between two world points. */
export function distXZ(a: Vector3, b: Vector3): number {
  const dx = a.x - b.x
  const dz = a.z - b.z
  return Math.hypot(dx, dz)
}
