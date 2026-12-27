import type RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import { TAP_TIME, type PressMode } from '../common/HeldButton'
import { LEAN_HEAD_RADIUS, LEAN_RATE, LEAN_REACH } from './movementConstants'

const _side = new Vector3()

/** The two keys for leaning out, which can be held or tapped. */
export class LeanKeys {
  /** The side a tap leans to, until the next one: 1 is right, -1 is left. */
  private kept = 0
  /** The side whose key is held down since a press that ended that. */
  private closing = 0
  private held = 0
  private time = 0

  /** Which way the player wants to lean. Call once every physics step. */
  read(input: InputManager, mode: PressMode, dt: number): number {
    const down = (input.isDown('KeyE') ? 1 : 0) - (input.isDown('KeyQ') ? 1 : 0)
    if (mode === 'hold') {
      this.kept = this.closing = 0
      return down
    }
    if (down !== this.held) {
      if (down !== 0) {
        this.closing = this.kept === down ? down : 0
        this.kept = mode === 'tap' && !this.closing ? down : 0
        this.time = 0
      } else if (mode === 'mixed' && !this.closing && this.time < TAP_TIME) {
        this.kept = this.held
      }
      this.held = down
    }
    this.time += dt
    return down !== 0 && down !== this.closing ? down : this.kept
  }

  /** Stop leaning after a tap. */
  drop() {
    this.kept = 0
  }
}

/** Where the head goes when someone who looks along `yaw` leans. */
export const headShift = (out: Vector3, yaw: number, lean: number) =>
  out.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(lean * LEAN_REACH)

/** `lean` after one step toward `wanted`, but not with the head in a wall beside `eye`. */
export function stepLean(lean: number, wanted: number, eye: Vector3, yaw: number, physics: PhysicsSystem, body: RAPIER.RigidBody, dt: number): number {
  let next = lean + (wanted - lean) * (1 - Math.exp(-LEAN_RATE * dt))
  if (Math.abs(next) < 0.002) return wanted === 0 ? 0 : next
  const free = physics.spherecast(eye, headShift(_side, yaw, Math.sign(next)).normalize(), LEAN_HEAD_RADIUS, LEAN_REACH, body)
  const most = Math.max(0, free / LEAN_REACH)
  next = Math.max(-most, Math.min(most, next))
  return next
}
