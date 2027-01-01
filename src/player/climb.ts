import { Vector3 } from 'three'
import type { Player } from '../Player'
import { bodyAt, endsInAir, motionOf, planClimb, RUNNING, type Climb } from './climbMotion'
import {
  CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, CLIMB_REACH, CLIMB_REACH_PER_SPEED, CROUCH_HALF_HEIGHT_SCALE, PLAYER_GRAVITY_SCALE, RUN_SPEED, STEP_MAX_HEIGHT,
} from './movementConstants'
import { measureObstacle } from './obstacle'

const STAND = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
/** How quickly the body comes onto its path from where it was, 1/s. */
const SETTLE_RATE = 9

/** Someone who jumped gets a foot onto edges from this high (m) above their feet. */
const LOWEST_IN_AIR = 0.03
/** A jump goes past an edge without touching it if the feet are this much (m) higher. */
const CLEARANCE = 0.05
const GRAVITY = 9.81 * PLAYER_GRAVITY_SCALE

const _at: number[] = []
const _place = new Vector3()
const _rest = new Vector3()

/** Whether the jump itself gets the feet above an edge `height` above them by the time they are there. */
function clears(height: number, distance: number, speed: number, rise: number): boolean {
  const time = Math.max(0, distance - CAPSULE_RADIUS * 0.6) / Math.max(speed, 0.5)
  return rise * time - (GRAVITY * time * time) / 2 > height + CLEARANCE
}

/** Takes a player onto, over or through what is in front of them; see `climbMotion`. */
export class ObstacleClimb {
  /** What the player is doing now, or null. */
  current: Climb | null = null
  time = 0
  private readonly error = new Vector3()
  private previousTime = 0
  /** `time` blended between physics steps. */
  renderTime = 0

  /** Look for something to climb in `direction` (horizontal, length 1) and begin. */
  tryStart(player: Player, direction: Vector3): boolean {
    const { x, y, z } = player.body.translation()
    const speed = Math.max(0, player.velocity.x * direction.x + player.velocity.z * direction.z)
    const feet = { x, y: y - player.capsuleBottomOffset, z }
    const reach = CLIMB_REACH + CLIMB_REACH_PER_SPEED * speed
    // In a jump, even an edge just above the feet is in the way.
    const obstacle = measureObstacle(player.physics, player.body, feet, direction, reach, speed > RUNNING, player.jumping ? LOWEST_IN_AIR : undefined)
    if (!obstacle) return false
    const { edge, ahead } = obstacle
    // Straight ahead of the player, even when they look at it from the side.
    const from = (x - edge.x) * ahead.x + (z - edge.z) * ahead.z
    if (player.jumping && obstacle.height <= STEP_MAX_HEIGHT && clears(obstacle.height, -from, speed, player.velocity.y)) return false
    const climb = planClimb(obstacle, Math.min(from, -0.2), Math.min(RUN_SPEED, speed))
    if (!climb) return false

    this.current = climb
    this.time = this.previousTime = this.renderTime = 0
    player.crouchT = 0
    player.currentHalfHeight = player.standingHalfHeight
    player.applyCapsuleSize()
    this.error.set(x, feet.y + STAND, z).sub(this.place(climb, 0))
    player.mode = 'crossing'
    player.ledgeYaw = Math.atan2(ahead.x, ahead.z)
    player.body.setGravityScale(0, true)
    // The body passes close to edges, which must not push it away. Bullets still hit it.
    player.collider.setSensor(true)
    return true
  }

  /** Go on; true while it lasts. */
  update(player: Player, dt: number): boolean {
    const { current } = this
    if (!current) return false
    this.previousTime = this.time
    this.time += dt
    this.error.multiplyScalar(Math.exp(-SETTLE_RATE * dt))
    const { duration } = motionOf(current)
    const isOver = this.time >= duration
    const place = this.place(current, this.time)
    if (!isOver) place.add(this.error)
    // The rest of this step already goes on at the speed it ends with.
    else place.addScaledVector(_rest.set(current.ahead[0], 0, current.ahead[1]), motionOf(current).flow!.end * (this.time - duration))
    player.velocity.copy(place).sub(player.position).divideScalar(dt)
    player.position.copy(place)
    player.body.setTranslation(place, true)
    player.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    player.debugMesh.position.copy(place)
    player.grounded = false
    if (isOver) this.finish(player, current)
    return true
  }

  interpolate(alpha: number) {
    this.renderTime = this.previousTime + (this.time - this.previousTime) * alpha
  }

  /** Stop where the body is. */
  stop(player: Player) {
    if (!this.current) return
    this.current = null
    player.mode = 'normal'
    player.body.setGravityScale(PLAYER_GRAVITY_SCALE, true)
    player.collider.setSensor(false)
  }

  private finish(player: Player, climb: Climb) {
    this.stop(player)
    const { end, rise } = motionOf(climb).flow!
    const [x, z] = climb.ahead
    player.setVelocity(x * end, rise, z * end)
    player.grounded = !endsInAir(climb)
    if (!climb.crouched) return
    player.crouching = true
    player.crouchT = 1
    player.currentHalfHeight = player.standingHalfHeight * CROUCH_HALF_HEIGHT_SCALE
    player.applyCapsuleSize()
  }

  private place(climb: Climb, time: number): Vector3 {
    const [along, up] = bodyAt(motionOf(climb), time, _at)
    const { edge, ahead } = climb
    return _place.set(edge[0] + ahead[0] * along, edge[1] + up, edge[2] + ahead[1] * along)
  }
}
