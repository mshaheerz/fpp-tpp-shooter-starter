import { Vector3 } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { PhysicsSystem } from '../PhysicsSystem'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, CLIMB_MAX_HEIGHT, CROUCH_HALF_HEIGHT_SCALE, STEP_MAX_HEIGHT } from './movementConstants'

type Point = { x: number; y: number; z: number }

/** Something in the way that can be climbed, as it was measured. Heights and lengths in metres. */
export interface Obstacle {
  /** Top of the front edge, in the middle of where the player meets it. */
  edge: Vector3
  /** Horizontal direction across it, away from the player; length 1. */
  ahead: Vector3
  /** From the player's feet up to its top. */
  height: number
  /** From the front to the back of its top, as far as it was looked at. */
  depth: number
  /** Free height above the top: less than a standing player in a window. */
  room: number
  /** The top is the sill of a window: walls on both sides and above. */
  isWindow: boolean
  /** A player fits on top: standing, only crouched, or not at all. `along` is how far past the edge. */
  perch: { along: number; crouched: boolean } | null
  /** Where the ground is behind it, `drop` below the top. Null if there is no way across. */
  beyond: { along: number; drop: number } | null
}

const DOWN = { x: 0, y: -1, z: 0 }
const UP = { x: 0, y: 1, z: 0 }
/** Steeper than this (upward part of the normal), something is in the way; flatter, it is ground. */
const WALL_NORMAL_MAX_Y = 0.6
/** Tops must be this flat to put hands and feet on. */
const TOP_NORMAL_MIN_Y = 0.7
/** Heights at which to feel for openings are this far apart. */
const PROBE_STEP = 0.14
/** The hands and feet need this much depth. */
const HOLD_DEPTH = 0.08
/** Furthest back that the top is looked at. */
export const MAX_DEPTH = 1.3
const DEPTH_STEP = 0.1
/** Lowest opening someone fits through, folded up. */
const MIN_ROOM = 0.95
const STAND_HEIGHT = (CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS) * 2
const CROUCHED_HALF = CAPSULE_HALF_HEIGHT * CROUCH_HALF_HEIGHT_SCALE
const CROUCHED_HEIGHT = (CROUCHED_HALF + CAPSULE_RADIUS) * 2
/** Largest window: from the middle to either side, and from the sill up. */
const WINDOW_SIDE = 1.2
const WINDOW_HEIGHT = 2.8
/** Someone folded up who goes over or through. */
const TUCKED = { radius: 0.24, half: 0.16 }
/** Where the body comes down behind it, past its back edge: first the place for someone who runs. */
const LAND_FAR = 0.85
const LAND_FURTHEST = 1.3
const LONG_DROP = 1.1
const LAND_NEAR = CAPSULE_RADIUS + 0.1
/** How far past the edge a runner ends up on top. */
const PERCH_FAR = 0.85
/** How far down the ground behind it is looked for. Further down, the player falls. */
const MAX_DROP = 4
/** How far to both sides of the middle the front is felt, to know which way it faces. */
const SIDE_PROBE = 0.16

/**
 * Measure what is in front of a player whose feet are at `feet` and who wants to go in `direction`
 * (horizontal, length 1). Null if there is nothing to climb within `reach` of the middle of the body.
 * Someone `running` comes down further behind it if there is room. Lower than `minHeight` above the feet,
 * it is no obstacle.
 */
export function measureObstacle(
  physics: PhysicsSystem, body: RAPIER.RigidBody, feet: Point, direction: Point, reach: number, running = false, minHeight = STEP_MAX_HEIGHT,
): Obstacle | null {
  const at = (from: Point, along: number, y: number, way: Point = direction) => ({ x: from.x + way.x * along, y, z: from.z + way.z * along })
  const look = (height: number, far: number) => {
    const hit = physics.raycastMap({ x: feet.x, y: feet.y + height, z: feet.z }, direction, far)
    return hit && Math.abs(hit.normal.y) < WALL_NORMAL_MAX_Y ? hit : null
  }

  // The front: what is closest, from above a step up to the chest.
  let front = null
  const heights = [STEP_MAX_HEIGHT + 0.06, 0.66, 0.9, 1.2, 1.5]
  if (minHeight < STEP_MAX_HEIGHT) heights.unshift(minHeight + 0.02, 0.2, 0.33)
  for (const height of heights) {
    const hit = look(height, reach)
    if (hit && (!front || hit.toi < front.toi - 0.02)) front = hit
  }
  if (!front) return null
  const ahead = facing(physics, front, direction)
  // Only when heading at it, not when brushing along it.
  if (!ahead || ahead.x * direction.x + ahead.z * direction.z < 0.6) return null

  // Go up until there is an opening, and find what is under it.
  const wall = front.toi
  let top: Point | null = null
  let room = 0
  for (let height = minHeight + 0.02; height <= CLIMB_MAX_HEIGHT + PROBE_STEP; height += PROBE_STEP) {
    const from = { x: feet.x, y: feet.y + height, z: feet.z }
    if (physics.raycastMap(from, direction, wall + HOLD_DEPTH + 0.06)) continue
    const inside = at(front.point, HOLD_DEPTH, feet.y + height, ahead)
    const below = physics.raycastMap(inside, DOWN, PROBE_STEP * 2 + 0.05)
    // Starting inside something solid, a ray ends at once.
    if (!below || below.toi < 1e-4 || below.normal.y < TOP_NORMAL_MIN_Y) continue
    const above = physics.raycastMap({ ...inside, y: below.point.y + 0.02 }, UP, STAND_HEIGHT + 0.1)
    room = above ? above.toi + 0.02 : Infinity
    if (room < MIN_ROOM) continue
    top = below.point
    break
  }
  if (!top) return null
  const height = top.y - feet.y
  if (height <= minHeight || height > CLIMB_MAX_HEIGHT) return null

  const edge = new Vector3(front.point.x, top.y, front.point.z)
  const depth = measureDepth(physics, edge, ahead)
  // In the middle of something narrow, or the body hangs over its back. A runner gets further onto something deep.
  const perchAt = (along: number) => findPerch(physics, body, edge, ahead, depth, room, along)
  const perch = (running && depth > 1.2 && perchAt(PERCH_FAR)) || perchAt(Math.min(CAPSULE_RADIUS + 0.1, depth / 2))
  const across = (behind: number) => findWayAcross(physics, body, edge, ahead, depth, room, behind)
  let beyond = depth >= MAX_DEPTH ? null : (running && across(LAND_FAR)) || across(LAND_NEAR)
  // On a longer way down, a runner gets further.
  if (running && beyond && beyond.drop > LONG_DROP) beyond = across(LAND_FURTHEST) ?? beyond
  if (!perch && !beyond) return null
  // The body has to get up there in front of it.
  const rise = edge.y + 0.5 - (feet.y + CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS)
  const start = { x: feet.x, y: feet.y + CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS, z: feet.z }
  if (rise > 0 && physics.sweepCapsule(start, UP, CAPSULE_HALF_HEIGHT, 0.15, rise, body)) return null
  return { edge, ahead, height, depth, room, isWindow: isInWindow(physics, edge, ahead, depth), perch, beyond }
}

/** Whether there is wall left, right and above in the middle of the top. */
function isInWindow(physics: PhysicsSystem, edge: Vector3, ahead: Vector3, depth: number): boolean {
  const along = Math.min(depth / 2, 0.3)
  const middle = { x: edge.x + ahead.x * along, y: edge.y + 0.6, z: edge.z + ahead.z * along }
  const meets = (x: number, y: number, z: number, far: number) => physics.raycastMap(middle, { x, y, z }, far) !== null
  return meets(-ahead.z, 0, ahead.x, WINDOW_SIDE) && meets(ahead.z, 0, -ahead.x, WINDOW_SIDE) && meets(0, 1, 0, WINDOW_HEIGHT - 0.6)
}

/** Which way the front faces, from points on both sides: sacks and planks are bumpy. */
function facing(physics: PhysicsSystem, front: { point: Point; normal: Point; toi: number }, direction: Point): Vector3 | null {
  const side = { x: -direction.z, z: direction.x }
  const points = [-1, 1].map((sign) => {
    const back = front.toi
    const from = {
      x: front.point.x - direction.x * back + side.x * sign * SIDE_PROBE,
      y: front.point.y,
      z: front.point.z - direction.z * back + side.z * sign * SIDE_PROBE,
    }
    const hit = physics.raycastMap(from, direction, back + 0.3)
    return hit && Math.abs(hit.toi - back) < 0.3 ? hit.point : null
  })
  const [left, right] = points
  const out = new Vector3()
  if (left && right) out.set(right.z - left.z, 0, left.x - right.x)
  else out.set(-front.normal.x, 0, -front.normal.z)
  if (out.lengthSq() < 1e-6) return null
  out.normalize()
  return out.x * direction.x + out.z * direction.z < 0 ? out.negate() : out
}

/** From the front edge to where the top ends or drops by more than a step. */
function measureDepth(physics: PhysicsSystem, edge: Vector3, ahead: Vector3): number {
  const isOn = (along: number) => {
    const from = { x: edge.x + ahead.x * along, y: edge.y + 0.3, z: edge.z + ahead.z * along }
    return physics.raycastMap(from, DOWN, 0.55) !== null
  }
  let depth = HOLD_DEPTH
  while (depth < MAX_DEPTH && isOn(depth + DEPTH_STEP)) depth += DEPTH_STEP
  return Math.min(MAX_DEPTH, depth + DEPTH_STEP / 2)
}

/** Whether a player fits on top, `along` past the edge. */
function findPerch(
  physics: PhysicsSystem, body: RAPIER.RigidBody, edge: Vector3, ahead: Vector3, depth: number, room: number, along: number,
): Obstacle['perch'] {
  const spot = { x: edge.x + ahead.x * along, y: 0, z: edge.z + ahead.z * along }
  const below = physics.raycastMap({ ...spot, y: edge.y + 0.3 }, DOWN, 0.5)
  if (!below || below.normal.y < TOP_NORMAL_MIN_Y) return null
  // Round edges hold the body a little higher than its middle.
  const floor = Math.max(below.point.y, edge.y) + 0.06
  const fits = (half: number) => !physics.overlapCapsule({ ...spot, y: floor + half + CAPSULE_RADIUS }, half, CAPSULE_RADIUS, body)
  if (room >= STAND_HEIGHT && fits(CAPSULE_HALF_HEIGHT)) return { along, crouched: false }
  if (room >= CROUCHED_HEIGHT + 0.05 && depth > 0.5 && fits(CROUCHED_HALF)) return { along, crouched: true }
  return null
}

/** Whether the body fits over or through, and where the ground is on the other side. */
function findWayAcross(
  physics: PhysicsSystem, body: RAPIER.RigidBody, edge: Vector3, ahead: Vector3, depth: number, room: number, behind: number,
): Obstacle['beyond'] {
  const { radius, half } = TUCKED
  const along = depth + behind
  const y = edge.y + Math.min(half + radius + 0.08, room / 2 + 0.02)
  const before = { x: edge.x - ahead.x * 0.3, y, z: edge.z - ahead.z * 0.3 }
  if (physics.overlapCapsule(before, half, radius, body)) return null
  if (physics.sweepCapsule(before, ahead, half, radius, along + 0.35, body)) return null
  // Standing room behind it, down to the ground.
  const spot = { x: edge.x + ahead.x * along, y, z: edge.z + ahead.z * along }
  const fall = physics.sweepCapsule(spot, DOWN, half, CAPSULE_RADIUS - 0.04, MAX_DROP, body)
  const drop = fall ? fall.toi + half + CAPSULE_RADIUS - 0.04 - (y - edge.y) : MAX_DROP
  // No lower than the top: that is its back half, or a wall of the next thing.
  if (drop < 0.25) return null
  const standing = { ...spot, y: edge.y - drop + CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS + 0.03 }
  if (fall && physics.overlapCapsule(standing, CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS - 0.04, body)) return null
  return { along, drop }
}
