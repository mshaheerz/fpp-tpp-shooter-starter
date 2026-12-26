import RAPIER from '@dimforge/rapier3d-compat'
import { Quaternion, Vector3 } from 'three'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import { clamp, smooth, wrapAngle } from '../common/math'
import {
  CROUCH_HALF_HEIGHT_SCALE, GROUND_NORMAL_Y_MIN, PRONE_DOWN_TIME, PRONE_LEGS, PRONE_LOOK_DOWN, PRONE_LOOK_UP, PRONE_MAX_TWIST, PRONE_TURN_RATE,
  PRONE_UP_TIME,
} from './movementConstants'

/** How someone lies: `yaw` is where the head points, like a camera's, and `slope` how far (radians) the ground rises that way. */
export interface Lying {
  yaw: number
  slope: number
}

/** The legs need this much room (m) around them, this high above the ground, so that low bumps don't count. */
const LEG_ROOM = 0.13
const LEG_HEIGHT = 0.32
/** Something this far (m) into the legs is left alone. */
const LEG_SLACK = 0.04
/** Falling longer than this (s) ends the lying. */
const MAX_AIR_TIME = 0.2
/** Steepest ground (radians) the body follows. */
const MAX_SLOPE = 0.75
/** Seconds that the hint about missing room shows. */
const HINT_TIME = 1.6

const _back = new Vector3()
const _from = new Vector3()

/** The player lying on the ground. The capsule shrinks to the head and chest; the legs are checked on their own. */
export class Prone implements Lying {
  active = false
  /** 0 is up, 1 is all the way down. */
  private progress = 0
  yaw = 0
  slope = 0
  /** Seconds left to say that there is no room here. */
  noRoom = 0
  /** Speed (m/s) at which something behind the legs moves the player forward. */
  private push = 0
  /** Something keeps the legs from following the view. */
  private isBlocked = false

  /** Share of being down, for the size of the capsule and the view. */
  get share(): number {
    return smooth(this.progress, 0, 1)
  }

  reset() {
    this.active = false
    this.progress = 0
    this.push = 0
    this.noRoom = 0
  }

  /** Lie down or get up. Call every physics step, before the crouch is worked out. */
  update(player: Player, input: InputManager, cameraYaw: number, airTime: number, dt: number) {
    this.noRoom = Math.max(0, this.noRoom - dt)
    const toggled = input.wasPressedInStep('KeyZ')
    if (!this.active) {
      if (toggled && player.grounded) this.lieDown(player, cameraYaw)
    } else {
      const getsUp = toggled || ['Space', 'KeyC', 'ControlLeft', 'ControlRight'].some((key) => input.wasPressedInStep(key))
      if (airTime > MAX_AIR_TIME) this.active = false
      else if (getsUp) {
        if (hasRoomToCrouch(player)) this.active = false
        else this.noRoom = HINT_TIME
      }
    }
    this.progress = clamp(this.progress + (this.active ? dt / PRONE_DOWN_TIME : -dt / PRONE_UP_TIME), 0, 1)
    this.push = 0
    if (this.active) this.turn(player, cameraYaw, dt)
  }

  /** Move forward at least as fast as keeps the legs out of the wall behind them. */
  pushForward(velocity: Vector3) {
    if (this.push === 0) return
    const x = -Math.sin(this.yaw)
    const z = -Math.cos(this.yaw)
    const lacking = Math.max(0, this.push - (velocity.x * x + velocity.z * z))
    velocity.x += x * lacking
    velocity.z += z * lacking
  }

  /** `yaw` if the back can turn that far from the legs, otherwise the closest it can. */
  limitYaw(yaw: number): number {
    if (!this.isBlocked) return yaw
    const twist = wrapAngle(yaw - this.yaw)
    return Math.abs(twist) <= PRONE_MAX_TWIST ? yaw : this.yaw + Math.sign(twist) * PRONE_MAX_TWIST
  }

  /** Lowest and highest pitch that someone lying here can look at. */
  get pitchRange(): [min: number, max: number] {
    return [this.slope - PRONE_LOOK_DOWN, this.slope + PRONE_LOOK_UP]
  }

  private lieDown(player: Player, yaw: number) {
    const slope = slopeAlong(player, yaw)
    const missing = this.missingRoom(player, yaw, slope)
    // With a wall right behind, the player moves forward while going down.
    if (missing > LEG_SLACK) {
      const { x, y, z } = player.body.translation()
      const ahead = player.physics.sweepCapsule(
        { x, y, z }, { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, player.currentHalfHeight, player.currentRadius - 0.03, missing, player.body)
      if (ahead) {
        this.noRoom = HINT_TIME
        return
      }
    }
    player.slide.stop()
    this.active = true
    this.yaw = yaw
    this.slope = slope
  }

  /** Bring the legs behind the view, but not through walls. */
  private turn(player: Player, cameraYaw: number, dt: number) {
    const step = PRONE_TURN_RATE * dt
    const wanted = this.yaw + clamp(wrapAngle(cameraYaw - this.yaw), -step, step)
    let missing = this.missingRoom(player, wanted, this.slope)
    this.isBlocked = missing >= 3 * LEG_SLACK
    if (!this.isBlocked) this.yaw = wanted
    else missing = Math.max(this.missingRoom(player, this.yaw, this.slope), Math.min(missing, 3 * LEG_SLACK))
    this.push = clamp((missing - LEG_SLACK) * 10, 0, 2)
    this.slope += (slopeAlong(player, this.yaw) - this.slope) * (1 - Math.exp(-10 * dt))
  }

  /** How far (m) the feet of someone lying along `yaw` would be in a wall. */
  private missingRoom(player: Player, yaw: number, slope: number): number {
    const { physics, body } = player
    const { x, y, z } = body.translation()
    const origin = { x, y: y - player.capsuleBottomOffset + LEG_HEIGHT, z }
    behind(_back, yaw, slope)
    const reach = PRONE_LEGS - LEG_ROOM
    const hit = physics.sweepSphere(origin, _back, LEG_ROOM, reach, body, (handle) => !physics.isCharacter(handle))
    // Ground to lie on, such as the foot of a slope, isn't in the way.
    return !hit || hit.normal.y >= GROUND_NORMAL_Y_MIN ? 0 : reach - hit.toi
  }
}

/** From the head to the feet of someone who lies along `yaw`. */
function behind(out: Vector3, yaw: number, slope: number): Vector3 {
  return out.set(Math.sin(yaw) * Math.cos(slope), -Math.sin(slope), Math.cos(yaw) * Math.cos(slope))
}

/** How far (radians) the ground rises from the feet to the head. */
function slopeAlong(player: Player, yaw: number): number {
  const { x, y, z } = player.body.translation()
  const sole = y - player.capsuleBottomOffset
  let ground = sole
  let reached = 0
  // In two parts, to follow a steep slope without starting under it.
  for (const distance of [PRONE_LEGS * 0.45, PRONE_LEGS * 0.9]) {
    _from.set(x + Math.sin(yaw) * distance, ground + 0.6, z + Math.cos(yaw) * distance)
    const hit = player.physics.raycastMap(_from, { x: 0, y: -1, z: 0 }, 1.3)
    if (!hit || hit.toi <= 0 || hit.normal.y < GROUND_NORMAL_Y_MIN) break
    ground = hit.point.y
    reached = distance
  }
  return reached === 0 ? 0 : clamp(Math.atan2(sole - ground, reached), -MAX_SLOPE, MAX_SLOPE)
}

/** Whether nothing low hangs over someone lying who wants to get up. */
function hasRoomToCrouch(player: Player): boolean {
  const { x, y, z } = player.body.translation()
  const sole = y - player.capsuleBottomOffset
  const half = player.standingHalfHeight * CROUCH_HALF_HEIGHT_SCALE
  // Walls beside the player only push them aside, so the shape is thin.
  const radius = player.radius * 0.6
  const top = half + player.radius - radius
  return !player.physics.overlapCapsule({ x, y: sole + 0.1 + half + player.radius, z }, top, radius, player.body)
}

/** Length and thickness (m) of what bullets hit of the back and the legs. */
const TRUNK_HALF_LENGTH = 0.52
const TRUNK_RADIUS = 0.17
/** From the middle of the capsule back to the middle of that. */
const TRUNK_BEHIND = 0.7

const UP = new Vector3(0, 1, 0)
const _turn = new Quaternion()

/** The back and legs of someone lying, for bullets. Nothing bumps into it. */
export class LyingBody {
  readonly collider: RAPIER.Collider

  constructor(physics: PhysicsSystem, body: RAPIER.RigidBody) {
    // A capsule, like all of a character.
    const shape = RAPIER.ColliderDesc.capsule(TRUNK_HALF_LENGTH, TRUNK_RADIUS).setSolverGroups(0).setDensity(0)
    this.collider = physics.world.createCollider(shape, body)
    this.collider.setEnabled(false)
  }

  /** Put it where they lie, or take it away with null. `feet` is how far (m) the ground is below the middle of the body. */
  place(lying: Lying | null, feet: number) {
    if (this.collider.isEnabled() !== (lying !== null)) this.collider.setEnabled(lying !== null)
    if (!lying) return
    behind(_back, lying.yaw, lying.slope)
    const { x, y, z } = _back
    this.collider.setTranslationWrtParent({ x: x * TRUNK_BEHIND, y: y * TRUNK_BEHIND + TRUNK_RADIUS - feet, z: z * TRUNK_BEHIND })
    this.collider.setRotationWrtParent(_turn.setFromUnitVectors(UP, _back))
  }
}
