import { Vector3 } from 'three'
import type { InputManager } from '../InputManager'
import { settings } from '../settings'
import {
  COYOTE_TIME, JUMP_BUFFER_TIME, RUN_SPEED, SLIDE_BOOST, SLIDE_COOLDOWN, SLIDE_DECEL, SLIDE_END_SPEED, SLIDE_MAX_SPEED, SLIDE_MIN_SPEED,
} from './movementConstants'

const CROUCH_KEYS = ['KeyC', 'ControlLeft', 'ControlRight']

/** The slide a sprinting player goes into with the crouch key. */
export class Slide {
  active = false
  private readonly direction = new Vector3()
  private speed = 0
  private cooldown = 0
  /** Seconds that a press of the crouch key still counts, e.g. from just before a landing. */
  private wanted = 0

  /** Start or end the slide. Call every physics step, before the crouch is worked out. */
  update(input: InputManager, velocity: Vector3, grounded: boolean, airTime: number, dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt)
    this.wanted = CROUCH_KEYS.some((key) => input.wasPressedInStep(key)) ? JUMP_BUFFER_TIME : Math.max(0, this.wanted - dt)
    const speed = Math.hypot(velocity.x, velocity.z)

    if (this.active) {
      // `velocity` is what the walls left of it.
      this.speed = Math.min(this.speed, speed) - SLIDE_DECEL * dt
      if (this.speed < SLIDE_END_SPEED || airTime > COYOTE_TIME || input.isDown('KeyS') || !settings.sliding) this.stop()
      return
    }

    const sprinting = input.isDown('KeyW') && (input.isDown('ShiftLeft') || input.isDown('ShiftRight'))
    if (!settings.sliding || !this.wanted || !sprinting || !grounded || this.cooldown > 0 || speed < SLIDE_MIN_SPEED) return
    this.active = true
    this.wanted = 0
    this.direction.set(velocity.x / speed, 0, velocity.z / speed)
    this.speed = Math.min(speed + SLIDE_BOOST, SLIDE_MAX_SPEED)
  }

  stop() {
    if (!this.active) return
    this.active = false
    this.cooldown = SLIDE_COOLDOWN
  }

  /** The speed over the ground during the slide. */
  drive(velocity: Vector3) {
    velocity.copy(this.direction).multiplyScalar(this.speed)
  }

  /** Jump out of it, no faster than from a sprint. */
  leap(velocity: Vector3) {
    velocity.copy(this.direction).multiplyScalar(Math.min(this.speed, RUN_SPEED))
    this.stop()
  }
}
