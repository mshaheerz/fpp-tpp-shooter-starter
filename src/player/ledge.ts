import { Vector3, type Mesh } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import { lerp } from '../common/math'
import {
  CAPSULE_HALF_HEIGHT,
  CAPSULE_RADIUS,
  LEDGE_CHEST_OFFSET,
  LEDGE_FORWARD_REACH,
  LEDGE_HOLD_TO_CLIMB,
  LEDGE_REGRAB_COOLDOWN,
  LEDGE_SETTLE_RATE,
  LEDGE_SHIMMY_OBSTACLE_REACH,
  LEDGE_SHIMMY_SPEED,
  LEDGE_STAND_CLEARANCE,
  LEDGE_TOP_MAX_RELATIVE,
  LEDGE_TOP_MIN_RELATIVE,
  LEDGE_WALL_NORMAL_MAX_Y,
  LEDGE_WALL_PROBES,
  PLAYER_GRAVITY_SCALE,
} from './movementConstants'

export type PlayerMode = 'normal' | 'hanging' | 'climbing' | 'driving'

export interface PlayerLedgeCtx {
  body: RAPIER.RigidBody
  collider: RAPIER.Collider
  physics: PhysicsSystem
  position: Vector3
  velocity: Vector3
  debugMesh: Mesh
  grounded: boolean
  mode: PlayerMode
  ledgeWallNormal: Vector3
  /** Point on the wall face, at the height of its top. */
  ledgeAnchor: Vector3
  ledgeYaw: number
  ledgeShimmyDir: -1 | 0 | 1
  /** Seconds into the climb clip while climbing, or spent holding W on a ledge. */
  ledgeTimer: number
  /** How far the body still is from its place on the wall. */
  ledgeError: Vector3
  regrabCooldown: number
}

const STAND_HEIGHT = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
/** How far past the wall face the capsule ends up standing. */
const STAND_DEPTH = CAPSULE_RADIUS + 0.1

/**
 * Body path of the pull-up, matched to `ledge_climb_up` so the hands stay on the
 * edge: [clip time (s), capsule center above the wall top, center past the wall
 * face]. The last part stands up from the clip's final crouch.
 */
const CLIMB_PATH: Array<[time: number, rise: number, depth: number]> = [
  [0, -1.14, -0.3],
  [0.08, -0.95, -0.27],
  [0.16, -0.74, -0.24],
  [0.24, -0.54, -0.2],
  [0.32, -0.34, -0.18],
  [0.4, -0.17, -0.16],
  [0.48, 0, -0.14],
  [0.56, 0.1, -0.1],
  [0.64, 0.16, -0.06],
  [0.8, 0.26, 0.05],
  [1.12, 0.44, 0.27],
  [1.3, STAND_HEIGHT + 0.02, STAND_DEPTH],
]
const CLIMB_END = CLIMB_PATH[CLIMB_PATH.length - 1][0]
const [, HANG_RISE, HANG_DEPTH] = CLIMB_PATH[0]

const _target = new Vector3()

/** World position of the capsule center for a rise and depth at the ledge. */
function ledgePoint(ctx: PlayerLedgeCtx, rise: number, depth: number): Vector3 {
  return _target.set(
    ctx.ledgeAnchor.x - ctx.ledgeWallNormal.x * depth,
    ctx.ledgeAnchor.y + rise,
    ctx.ledgeAnchor.z - ctx.ledgeWallNormal.z * depth,
  )
}

function climbPoint(ctx: PlayerLedgeCtx, time: number): Vector3 {
  const next = CLIMB_PATH.findIndex(([t]) => t > time)
  if (next < 1) return ledgePoint(ctx, STAND_HEIGHT + 0.02, STAND_DEPTH)
  const [t0, rise0, depth0] = CLIMB_PATH[next - 1]
  const [t1, rise1, depth1] = CLIMB_PATH[next]
  const f = (time - t0) / (t1 - t0)
  return ledgePoint(ctx, lerp(rise0, rise1, f), lerp(depth0, depth1, f))
}

/** Time in the climb at which the body is `rise` above the wall top. */
function climbTimeAt(rise: number): number {
  const next = CLIMB_PATH.findIndex(([, r]) => r > rise)
  if (next < 1) return 0
  const [t0, rise0] = CLIMB_PATH[next - 1]
  const [t1, rise1] = CLIMB_PATH[next]
  return lerp(t0, t1, (rise - rise0) / (rise1 - rise0))
}

/** Move the body to `target`, closing the remaining gap smoothly. */
function placeBody(ctx: PlayerLedgeCtx, target: Vector3, dt: number) {
  ctx.ledgeError.multiplyScalar(Math.exp(-LEDGE_SETTLE_RATE * dt))
  ctx.position.copy(target).add(ctx.ledgeError)
  ctx.body.setTranslation(ctx.position, true)
  ctx.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
  ctx.velocity.set(0, 0, 0)
  ctx.grounded = false
  ctx.debugMesh.position.copy(ctx.position)
}

function enter(ctx: PlayerLedgeCtx, mode: 'hanging' | 'climbing', time: number) {
  ctx.mode = mode
  ctx.ledgeTimer = time
  ctx.body.setGravityScale(0, true)
  // The body moves close to the wall and over its edge, so contacts must not
  // push it away. Bullets still hit it.
  ctx.collider.setSensor(true)
  ctx.ledgeError.copy(ctx.position)
  ctx.ledgeError.sub(mode === 'climbing' ? climbPoint(ctx, time) : ledgePoint(ctx, HANG_RISE, HANG_DEPTH))
}

/** Hand the body back to normal movement. */
export function releaseLedge(ctx: PlayerLedgeCtx) {
  ctx.body.setGravityScale(PLAYER_GRAVITY_SCALE, true)
  ctx.collider.setSensor(false)
  if (ctx.mode !== 'normal') ctx.regrabCooldown = LEDGE_REGRAB_COOLDOWN
  ctx.mode = 'normal'
}

export function updateClimbing(ctx: PlayerLedgeCtx, dt: number): boolean {
  if (ctx.mode !== 'climbing') return false
  ctx.ledgeTimer += dt
  placeBody(ctx, climbPoint(ctx, ctx.ledgeTimer), dt)
  if (ctx.ledgeTimer >= CLIMB_END) releaseLedge(ctx)
  return true
}

export function updateHanging(ctx: PlayerLedgeCtx, input: InputManager, dt: number): boolean {
  if (ctx.mode !== 'hanging') return false

  if (input.isDown('KeyS') || input.isDown('ControlLeft') || input.isDown('ControlRight')) {
    // Drop from clear of the wall, where the capsule fits again.
    placeBody(ctx, ledgePoint(ctx, HANG_RISE, -(CAPSULE_RADIUS + 0.02)), dt)
    releaseLedge(ctx)
    return true
  }

  // Time spent holding W; letting go keeps hanging.
  ctx.ledgeTimer = input.isDown('KeyW') ? ctx.ledgeTimer + dt : 0
  if (input.wasPressedInStep('Space') || ctx.ledgeTimer >= LEDGE_HOLD_TO_CLIMB) {
    if (canStandOn(ctx)) {
      enter(ctx, 'climbing', 0)
      return true
    }
  }

  const shimmy = (input.isDown('KeyA') ? 1 : 0) - (input.isDown('KeyD') ? 1 : 0)
  if (shimmy !== 0 && shimmyAlong(ctx, shimmy, dt)) ctx.ledgeShimmyDir = shimmy as -1 | 1

  placeBody(ctx, ledgePoint(ctx, HANG_RISE, HANG_DEPTH), dt)
  return true
}

/** Slide the grip sideways if nothing is in the way and the ledge continues. */
function shimmyAlong(ctx: PlayerLedgeCtx, direction: number, dt: number): boolean {
  const n = ctx.ledgeWallNormal
  const side = { x: -n.z * direction, y: 0, z: n.x * direction }
  const from = ledgePoint(ctx, HANG_RISE, -CAPSULE_RADIUS)
  for (const y of [from.y + LEDGE_CHEST_OFFSET, ctx.ledgeAnchor.y - 0.05]) {
    if (ctx.physics.raycast({ x: from.x, y, z: from.z }, side, LEDGE_SHIMMY_OBSTACLE_REACH, ctx.body)) return false
  }

  // Look a hand's width ahead so the hands don't leave the end of the wall.
  const x = ctx.ledgeAnchor.x + side.x * 0.25 - n.x * 0.05
  const z = ctx.ledgeAnchor.z + side.z * 0.25 - n.z * 0.05
  const top = ctx.physics.raycast({ x, y: ctx.ledgeAnchor.y + 0.1, z }, { x: 0, y: -1, z: 0 }, 0.2, ctx.body)
  if (!top) return false

  const step = LEDGE_SHIMMY_SPEED * dt
  ctx.ledgeAnchor.x += side.x * step
  ctx.ledgeAnchor.z += side.z * step
  if (hasRoomToHang(ctx)) return true
  ctx.ledgeAnchor.x -= side.x * step
  ctx.ledgeAnchor.z -= side.z * step
  return false
}

/**
 * Whether the body can hang here without its feet in the ground. The ray starts
 * at the top of the wall: starting at the hips would miss a floor above them.
 */
function hasRoomToHang(ctx: PlayerLedgeCtx): boolean {
  const from = ledgePoint(ctx, -0.05, -(CAPSULE_RADIUS + 0.02))
  const feet = -HANG_RISE + STAND_HEIGHT + 0.1
  return !ctx.physics.raycast(from, { x: 0, y: -1, z: 0 }, feet, ctx.body)
}

/** Whether a standing player fits on top of the grabbed wall. */
function canStandOn(ctx: PlayerLedgeCtx): boolean {
  const { x, y, z } = ledgePoint(ctx, 0.05, 0.05)
  const up = { x: 0, y: 1, z: 0 }
  const inward = { x: -ctx.ledgeWallNormal.x, y: 0, z: -ctx.ledgeWallNormal.z }
  if (ctx.physics.raycast({ x, y, z }, up, LEDGE_STAND_CLEARANCE, ctx.body)) return false
  for (const height of [0.3, STAND_HEIGHT, STAND_HEIGHT * 1.8]) {
    if (ctx.physics.raycast({ x, y: y + height, z }, inward, STAND_DEPTH + CAPSULE_RADIUS, ctx.body)) return false
  }
  const stand = ledgePoint(ctx, 0.05, STAND_DEPTH)
  if (ctx.physics.raycast(stand, up, LEDGE_STAND_CLEARANCE, ctx.body)) return false
  // The rays can pass between small obstacles, so also try the whole body.
  const body = ledgePoint(ctx, STAND_HEIGHT + 0.06, STAND_DEPTH)
  return !ctx.physics.overlapCapsule(body, CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, ctx.body)
}

/**
 * Grab a wall the player is moving into. Tall walls are hung from; walls too low
 * to hang from are climbed straight away, joining the pull-up at the height the
 * player is already at.
 */
export function tryGrabLedge(
  ctx: PlayerLedgeCtx,
  t: { x: number; y: number; z: number },
  wishDir: Vector3,
) {
  if (wishDir.lengthSq() < 0.01) return

  const findWall = (height: number) =>
    ctx.physics.raycast(
      { x: t.x, y: t.y + height, z: t.z },
      { x: wishDir.x, y: 0, z: wishDir.z },
      LEDGE_FORWARD_REACH,
      ctx.body,
    )
  let wall: ReturnType<typeof findWall> = null
  for (const height of LEDGE_WALL_PROBES) {
    wall = findWall(height)
    if (wall) break
  }
  if (!wall || Math.abs(wall.normal.y) > LEDGE_WALL_NORMAL_MAX_Y) return

  const normalLength = Math.hypot(wall.normal.x, wall.normal.z)
  const nx = wall.normal.x / normalLength
  const nz = wall.normal.z / normalLength
  // Only when heading at the wall, not when brushing along it.
  if (wishDir.x * nx + wishDir.z * nz > -0.5) return

  const top = ctx.physics.raycast(
    { x: wall.point.x - nx * 0.05, y: t.y + LEDGE_TOP_MAX_RELATIVE + 0.05, z: wall.point.z - nz * 0.05 },
    { x: 0, y: -1, z: 0 },
    LEDGE_TOP_MAX_RELATIVE - LEDGE_TOP_MIN_RELATIVE + 0.05,
    ctx.body,
  )
  // A ray starting inside a taller wall hits at once, facing any direction.
  if (!top || top.toi < 0.01 || top.normal.y < 0.7) return

  ctx.ledgeWallNormal.set(nx, 0, nz)
  ctx.ledgeAnchor.set(wall.point.x, top.point.y, wall.point.z)
  ctx.ledgeYaw = Math.atan2(-nx, -nz)
  ctx.position.set(t.x, t.y, t.z)

  // Without room on top the player would get stuck there.
  if (!canStandOn(ctx)) return
  if (hasRoomToHang(ctx)) enter(ctx, 'hanging', 0)
  else enter(ctx, 'climbing', climbTimeAt(t.y - top.point.y))
}
