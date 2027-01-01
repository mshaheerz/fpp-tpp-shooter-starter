import type { Vector3 } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'

/** Steeper surfaces (by the upward part of their normal) are walls, not footing. */
const MIN_FOOTING = 0.6
/** Ground this far (m) above or below the body's own still holds a foot up at an edge. */
const SAME_LEVEL = 0.24
/** The heel and the ball of the foot, which both need something under them (m ahead of the ankle). */
const HEEL = -0.03
const BALL = 0.09
/** Half the width (m) of a boot. */
const HALF_WIDTH = 0.045
const RING_STEP = 0.05
/** Furthest (m) a foot is moved to get back onto solid ground. */
const MAX_MOVE = 0.55
const DIRECTIONS = Array.from({ length: 16 }, (_, i) => [Math.cos((i * Math.PI) / 8), Math.sin((i * Math.PI) / 8)])
/** Room (m) between both feet. */
const APART = 0.15

/**
 * The closest place where a foot has ground under it: how far to move it along X and Z.
 * Null if there is none within reach, or the foot stands well where it is.
 * @param ahead where the toes point, horizontal
 * @param other where the other foot stands already, so that they don't end up in the same place
 */
export function findFoothold(
  physics: PhysicsSystem, ankle: Vector3, ahead: { x: number; z: number }, soleY: number, other: { x: number; z: number } | null,
): { x: number; z: number } | null {
  const isGround = (x: number, z: number) => {
    const hit = physics.raycastMap({ x, y: soleY + SAME_LEVEL, z }, { x: 0, y: -1, z: 0 }, SAME_LEVEL * 2)
    return !!hit && hit.toi > 1e-4 && hit.normal.y >= MIN_FOOTING
  }
  const holds = (x: number, z: number) => {
    if (other && Math.hypot(x - other.x, z - other.z) < APART) return false
    const sideX = ahead.z * HALF_WIDTH
    const sideZ = -ahead.x * HALF_WIDTH
    return [HEEL, BALL].every((along) => [-1, 1].every((side) => isGround(x + ahead.x * along + sideX * side, z + ahead.z * along + sideZ * side)))
  }
  if (holds(ankle.x, ankle.z)) return null
  for (let radius = RING_STEP; radius <= MAX_MOVE; radius += RING_STEP) {
    // In the middle of the places that are equally close, straight away from the edge.
    let x = 0
    let z = 0
    let first: number[] | null = null
    for (const [dx, dz] of DIRECTIONS) {
      if (!holds(ankle.x + dx * radius, ankle.z + dz * radius)) continue
      first ??= [dx, dz]
      x += dx
      z += dz
    }
    if (!first) continue
    const length = Math.hypot(x, z)
    if (length > 0.1 && holds(ankle.x + (x / length) * radius, ankle.z + (z / length) * radius)) return { x: (x / length) * radius, z: (z / length) * radius }
    return { x: first[0] * radius, z: first[1] * radius }
  }
  return null
}
