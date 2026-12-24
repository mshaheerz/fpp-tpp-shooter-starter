import { Vector3 } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'
import { distXZ } from './enemyConstants'
import type { NavGrid } from './NavGrid'

/** A place that hides a crouching body from one direction, with a way to shoot from it. */
export interface CoverSpot {
  /** Where to crouch; like all points of the navigation grid, 1 m above the floor. */
  readonly position: Vector3
  /** Where to stand to shoot: the same place behind low cover, a step aside behind a wall. */
  readonly peek: Vector3
  /** Low enough to shoot over. */
  readonly low: boolean
}

export interface CoverSearch {
  nav: NavGrid
  physics: PhysicsSystem
  from: Vector3
  /** The eyes to hide from. */
  threat: Vector3
  /** Places others have taken. */
  taken: Vector3[]
  /** Only places at least this much (m) closer to the threat. */
  gain?: number
}

const RINGS = [1.5, 3, 5, 7.5, 10, 13]
const PLACES_PER_RING = 10
/** Places looked at closely before giving up; each takes a few rays. */
const MAX_TRIES = 30
const MIN_THREAT_DISTANCE = 5
/** Preferred distance (m) to the threat. */
const GOOD_DISTANCE = 13
const OTHERS_DISTANCE = 1.8
/** Heights to hide, from the point 1 m above the floor: the shins and just below a crouched head. */
const HIDE_HEIGHTS = [-0.65, 0.05]
/** Height of the eyes when standing, from the same point. */
const EYES = 0.5
const PEEK_STEPS = [0.9, 1.4]

const _point = new Vector3()
const _direction = new Vector3()

/** Whether the map blocks the view between two points. */
export function isViewBlocked(physics: PhysicsSystem, from: Vector3, to: Vector3): boolean {
  _direction.subVectors(to, from)
  const distance = _direction.length()
  if (distance < 0.2) return false
  return physics.raycastMap(from, _direction.divideScalar(distance), distance - 0.1) !== null
}

/** Whether someone crouching at `spot` can't be seen from `threat`. */
export function hidesBody(physics: PhysicsSystem, spot: Vector3, threat: Vector3): boolean {
  return HIDE_HEIGHTS.every((height) => isViewBlocked(physics, threat, _point.copy(spot).setY(spot.y + height)))
}

/** The best place nearby to fight from, or null in the open. */
export function findCover(search: CoverSearch): CoverSpot | null {
  const { nav, physics, from, threat, taken, gain } = search
  const now = distXZ(from, threat)
  const places: Array<{ at: Vector3; cost: number }> = []
  for (const ring of RINGS) {
    const turn = Math.random() * Math.PI * 2
    for (let i = 0; i < PLACES_PER_RING; i++) {
      const angle = turn + (i / PLACES_PER_RING) * Math.PI * 2
      _point.set(from.x + Math.cos(angle) * ring, from.y, from.z + Math.sin(angle) * ring)
      const at = nav.nearestWalkable(_point, 1)
      if (!at || Math.abs(at.y - from.y) > 3) continue
      const distance = distXZ(at, threat)
      if (distance < Math.min(MIN_THREAT_DISTANCE, now) || (gain !== undefined && distance > now - gain)) continue
      if (taken.some((other) => distXZ(other, at) < OTHERS_DISTANCE)) continue
      const cost = distXZ(at, from) + Math.abs(distance - GOOD_DISTANCE) * 0.4 + Math.random() * 2
      places.push({ at, cost })
    }
  }
  places.sort((a, b) => a.cost - b.cost)
  for (const { at } of places.slice(0, MAX_TRIES)) {
    if (!hidesBody(physics, at, threat)) continue
    const spot = withPeek(nav, physics, at, threat)
    if (spot) return spot
  }
  return null
}

function withPeek(nav: NavGrid, physics: PhysicsSystem, at: Vector3, threat: Vector3): CoverSpot | null {
  const canSeeFrom = (place: Vector3) => !isViewBlocked(physics, threat, _point.copy(place).setY(place.y + EYES))
  if (canSeeFrom(at)) return { position: at, peek: at, low: true }
  const length = distXZ(at, threat) || 1
  const sideX = -(threat.z - at.z) / length
  const sideZ = (threat.x - at.x) / length
  for (const step of PEEK_STEPS) {
    for (const side of [step, -step]) {
      const peek = new Vector3(at.x + sideX * side, at.y, at.z + sideZ * side)
      if (nav.canStandAt(peek) && canSeeFrom(peek)) return { position: at, peek, low: false }
    }
  }
  return null
}

/** Total length (m) of a path from `from`. */
export function pathLength(from: Vector3, path: Vector3[]): number {
  let length = 0
  let previous = from
  for (const point of path) {
    length += distXZ(previous, point)
    previous = point
  }
  return length
}
