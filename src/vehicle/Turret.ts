import { Quaternion, Vector3 } from 'three'
import { clamp, lerp, wrapAngle } from '../common/math'
import type { Cannon } from './kinds'
import type { VehicleModel } from './vehicleModel'

/** How far (m) the barrel jumps back at a shot, and how fast it returns (1/s). */
const KICK = 0.34
const KICK_RETURN = 3.2

const _local = new Vector3()
const _turn = new Quaternion()

/** The part of a tank that turns, with its cannon. Angles are seen from the hull. */
export class Turret {
  /** To the left (radians), and up. */
  turn = 0
  tip = 0
  private previousTurn = 0
  private previousTip = 0
  private kick = 0

  /** `base` is the height of the model's ground in the body. */
  constructor(readonly cannon: Cannon, private place: Vector3, private rotation: Quaternion, private base: number) {}

  beginStep() {
    this.previousTurn = this.turn
    this.previousTip = this.tip
  }

  /** Turn towards a place in the world, as fast as the motors can. */
  aimAt(target: Vector3, dt: number) {
    const { turret, hinge, turnSpeed, tipSpeed, tip } = this.cannon
    _local.subVectors(target, this.place).applyQuaternion(_turn.copy(this.rotation).invert())
    _local.z -= turret[1]
    _local.y -= this.base + turret[0] + hinge[0]
    const across = Math.hypot(_local.x, _local.z)
    const turn = wrapAngle(Math.atan2(_local.x, _local.z) - this.turn)
    this.turn = wrapAngle(this.turn + clamp(turn, -turnSpeed * dt, turnSpeed * dt))
    const wanted = clamp(Math.atan2(_local.y, Math.max(0.1, across - hinge[1])), ...tip)
    this.tip += clamp(wanted - this.tip, -tipSpeed * dt, tipSpeed * dt)
  }

  recoil() {
    this.kick = KICK
  }

  /** Where the barrel points in the world. */
  direction(out: Vector3): Vector3 {
    const level = Math.cos(this.tip)
    return out.set(Math.sin(this.turn) * level, Math.sin(this.tip), Math.cos(this.turn) * level).applyQuaternion(this.rotation)
  }

  /** The end of the cannon in the world. */
  muzzle(out: Vector3): Vector3 {
    return this.toWorld(out.set(0, 0, this.cannon.muzzle))
  }

  /** The end of the machine gun in the world. */
  gunMuzzle(out: Vector3): Vector3 {
    return this.toWorld(out.set(...this.cannon.gun))
  }

  /** From the hinge of the barrel to the world. */
  private toWorld(out: Vector3): Vector3 {
    const { turret, hinge } = this.cannon
    const [level, rise] = [Math.cos(this.tip), Math.sin(this.tip)]
    const [y, z] = [out.y * level + out.z * rise + hinge[0], out.z * level - out.y * rise + hinge[1]]
    const [c, s] = [Math.cos(this.turn), Math.sin(this.turn)]
    out.set(out.x * c + z * s, this.base + turret[0] + y, turret[1] + z * c - out.x * s)
    return out.applyQuaternion(this.rotation).add(this.place)
  }

  draw({ turret, barrel }: VehicleModel, alpha: number, dt: number) {
    if (!turret || !barrel) return
    turret.rotation.y = this.previousTurn + wrapAngle(this.turn - this.previousTurn) * alpha
    barrel.rotation.x = -lerp(this.previousTip, this.tip, alpha)
    this.kick *= Math.exp(-KICK_RETURN * dt)
    const { hinge } = this.cannon
    barrel.position.set(0, hinge[0] - Math.sin(this.tip) * this.kick, hinge[1] - Math.cos(this.tip) * this.kick)
  }
}
