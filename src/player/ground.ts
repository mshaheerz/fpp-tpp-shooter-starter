import type { Player } from '../Player'
import { GROUND_CHECK_DIST, GROUND_NORMAL_Y_MIN, GROUND_SKIN, STEP_MAX_HEIGHT } from './movementConstants'

type Point = { x: number; y: number; z: number }

/**
 * Tests use a capsule this much (m) thinner, so walls and floors that the
 * player is touching don't count as being in the way.
 */
const SLACK = 0.02
/** The slack and skin as a height: on a slope the same distance is taller. */
const clearance = (contact: Point) => (SLACK + GROUND_SKIN) / Math.max(contact.y, 0.5)
const DOWN = { x: 0, y: -1, z: 0 }

/** Sweep the player's shape from `from`; `direction` must have length 1. */
function sweep({ physics, body, currentRadius, currentHalfHeight }: Player, from: Point, direction: Point, distance: number) {
  return physics.sweepCapsule(from, direction, currentHalfHeight, currentRadius - SLACK, distance, body)
}

/**
 * True if the surface that holds up a capsule at `center` is flat enough to
 * stand on. At the edge of a step the contact itself is tilted, so ask the
 * surface just past it.
 */
function isWalkable(player: Player, center: Point, contact: Point): boolean {
  if (contact.y >= GROUND_NORMAL_Y_MIN) return true
  const radius = player.currentRadius - SLACK
  const flat = Math.hypot(contact.x, contact.z)
  const out = flat * radius + 0.02
  const from = {
    x: center.x - (contact.x / flat) * out,
    y: center.y - player.currentHalfHeight - contact.y * radius + 0.05,
    z: center.z - (contact.z / flat) * out,
  }
  const hit = player.physics.raycast(from, DOWN, 0.1, player.body)
  return !!hit && hit.toi > 0 && hit.normal.y >= GROUND_NORMAL_Y_MIN
}

/** Free space (m) under the feet, or null without ground to stand on within `reach`. */
export function findGroundGap(player: Player, reach = GROUND_CHECK_DIST): number | null {
  const center = player.body.translation()
  const hit = sweep(player, center, DOWN, SLACK + reach)
  if (!hit) return null
  const landed = { x: center.x, y: center.y - hit.toi, z: center.z }
  if (isWalkable(player, landed, hit.normal)) return hit.toi - clearance(hit.normal)
  // Leaning on something steep while the middle is over good ground.
  const feet = { x: center.x, y: center.y - player.currentHalfHeight - player.currentRadius + 0.1, z: center.z }
  const below = player.physics.raycast(feet, DOWN, 0.1 + reach, player.body)
  return below && below.toi > 0 && below.normal.y >= GROUND_NORMAL_Y_MIN ? Math.max(0, below.toi - 0.1) : null
}

/**
 * How far (m) the player must go up or down in this step to stay on the ground
 * while moving by `moveX`, `moveZ`: up and down slopes, steps and kerbs.
 * Null when the ground ends, so the player should fall.
 *
 * It lifts the capsule, moves it sideways and drops it, and only ever looks as
 * far as this step goes, so narrow stairs don't look like a wall.
 */
export function followGround(player: Player, moveX: number, moveZ: number): number | null {
  const start = player.body.translation()
  const lifts = [STEP_MAX_HEIGHT, 0]
  for (const lift of lifts) {
    // Under a low ceiling there is no room to lift.
    if (lift > 0 && sweep(player, start, { x: 0, y: 1, z: 0 }, lift)) continue
    const raised = { x: start.x, y: start.y + lift, z: start.z }
    slideAlong(player, raised, moveX, moveZ)
    const hit = sweep(player, raised, DOWN, lift + SLACK + STEP_MAX_HEIGHT)
    if (!hit) return null
    const change = lift - hit.toi + clearance(hit.normal)
    if (change <= GROUND_SKIN) return change
    if (hit.toi > 0 && isWalkable(player, { ...raised, y: raised.y - hit.toi }, hit.normal)) return change
  }
  return 0
}

/** Move `at` sideways, sliding along a wall in the way instead of stopping. */
function slideAlong(player: Player, at: Point, moveX: number, moveZ: number) {
  for (let i = 0; i < 2; i++) {
    const distance = Math.hypot(moveX, moveZ)
    if (distance < 1e-5) return
    const direction = { x: moveX / distance, y: 0, z: moveZ / distance }
    const wall = sweep(player, at, direction, distance)
    const free = wall ? Math.max(0, wall.toi - 0.001) : distance
    at.x += direction.x * free
    at.z += direction.z * free
    if (!wall) return
    const flat = Math.hypot(wall.normal.x, wall.normal.z)
    if (flat < 1e-3) return
    const nx = wall.normal.x / flat
    const nz = wall.normal.z / flat
    const restX = moveX - direction.x * free
    const restZ = moveZ - direction.z * free
    const into = restX * nx + restZ * nz
    moveX = restX - nx * into
    moveZ = restZ - nz * into
  }
}
