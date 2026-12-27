import type RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { CameraRig } from '../Camera'
import type { InputManager } from '../InputManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Vehicle } from './Vehicle'

const RANGE = 300
/** Backwards speed (m/s) that a shot of the cannon gives the tank. */
const RECOIL = 0.35
/** Cone half-angle (radians) of the machine gun. */
const GUN_SPREAD = 0.006

export interface GunnerDeps {
  physics: PhysicsSystem
  cam: CameraRig
  fireShell: (vehicle: Vehicle, muzzle: Vector3, direction: Vector3) => void
  fireGun: (muzzle: Vector3, direction: Vector3, body: RAPIER.RigidBody) => void
}

const _target = new Vector3()
const _muzzle = new Vector3()
const _direction = new Vector3()

/** What the player does with the guns of a tank they drive: the turret follows the view. */
export class Gunner {
  private reloadLeft = 0
  private burstLeft = 0
  /** Where a shell would land now. */
  readonly sight = new Vector3()

  constructor(private deps: GunnerDeps) {}

  /** 1 when the cannon is loaded. */
  loaded(vehicle: Vehicle): number {
    return 1 - this.reloadLeft / (vehicle.kind.cannon?.reload ?? 1)
  }

  board(vehicle: Vehicle) {
    this.reloadLeft = Math.max(this.reloadLeft, 0.6)
    this.burstLeft = 0
    this.updateSight(vehicle)
  }

  update(dt: number, vehicle: Vehicle, input: InputManager) {
    const { turret, kind: { cannon } } = vehicle
    if (!turret || !cannon) return
    turret.aimAt(this.lookedAt(vehicle), dt)
    this.updateSight(vehicle)
    this.reloadLeft = Math.max(0, this.reloadLeft - dt)
    this.burstLeft = Math.max(0, this.burstLeft - dt)
    if (input.lmb && !input.muted && this.reloadLeft === 0) {
      this.reloadLeft = cannon.reload
      const muzzle = turret.muzzle(new Vector3())
      const direction = turret.direction(new Vector3())
      turret.recoil()
      const push = -RECOIL * vehicle.kind.mass
      vehicle.body.applyImpulseAtPoint({ x: direction.x * push, y: direction.y * push, z: direction.z * push }, vehicle.placeBeside(0, 0.9, 0, _target), true)
      this.deps.fireShell(vehicle, muzzle, direction)
    }
    if (input.rmb && !input.muted && this.burstLeft === 0) {
      this.burstLeft = cannon.burst
      turret.direction(_direction)
      const [angle, off] = [Math.random() * Math.PI * 2, Math.random() * GUN_SPREAD]
      _direction.x += Math.cos(angle) * off
      _direction.y += Math.sin(angle) * off
      this.deps.fireGun(turret.gunMuzzle(_muzzle), _direction.normalize(), vehicle.body)
    }
  }

  /** The place in the middle of the picture. */
  private lookedAt({ body, position }: Vehicle): Vector3 {
    const { cam, physics } = this.deps
    cam.three.getWorldDirection(_direction)
    // From beside the tank on, or something between it and the camera would turn the turret around.
    const start = _target.copy(cam.three.position).addScaledVector(_direction, cam.three.position.distanceTo(position))
    const hit = physics.raycast(start, _direction, RANGE, body)
    return start.addScaledVector(_direction, Math.max(6, hit?.toi ?? RANGE))
  }

  private updateSight({ turret, body }: Vehicle) {
    if (!turret) return
    turret.muzzle(_muzzle)
    turret.direction(_direction)
    const hit = this.deps.physics.raycast(_muzzle, _direction, RANGE, body)
    this.sight.copy(_muzzle).addScaledVector(_direction, hit?.toi ?? RANGE)
  }
}
