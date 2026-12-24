import type RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { CameraRig } from '../Camera'
import type { HitInfo, PhysicsSystem } from '../PhysicsSystem'
import type { WeaponStats } from './WeaponData'

/** Metres from the eyes that the knife reaches. */
const REACH = 1.9
/** An enemy this close (m) to the line of aim is still hit. */
const SWING_RADIUS = 0.3
const MAX_AIM_DISTANCE = 300

const _eye = new Vector3()
const _aim = new Vector3()

/**
 * Finds what a knife attack hits. It reaches from the player's eyes, not the
 * camera, so third person has the same reach as first person. An enemy near the
 * line of aim counts, because a swing is wider than a bullet.
 */
export class MeleeAttack {
  constructor(
    private physics: PhysicsSystem,
    private isEnemy: (colliderHandle: number) => boolean,
    private onHit: (hit: HitInfo, stats: WeaponStats, direction: Vector3) => void,
  ) {}

  strike(camera: CameraRig, stats: WeaponStats, playerBody: RAPIER.RigidBody) {
    const { x, y, z } = playerBody.translation()
    _eye.set(x, y, z).add(camera.eyeOffset)
    this.aimFrom(_eye, camera, playerBody)

    const straight = this.physics.raycast(_eye, _aim, REACH, playerBody)
    const hit = straight && this.isEnemy(straight.colliderHandle)
      ? straight
      : this.physics.sweepSphere(_eye, _aim, SWING_RADIUS, REACH - SWING_RADIUS, playerBody, this.isEnemy)
    if (hit && this.inReach(hit, playerBody)) this.onHit(hit, stats, _aim)
    else if (straight) this.onHit(straight, stats, _aim)
  }

  /** Aim at what is under the crosshair, which in third person starts beside the player. */
  private aimFrom(eye: Vector3, camera: CameraRig, playerBody: RAPIER.RigidBody) {
    const { origin, dir } = camera.getCrosshairRay()
    const target = this.physics.raycast(origin, dir, MAX_AIM_DISTANCE, playerBody)
    if (target) _aim.set(target.point.x, target.point.y, target.point.z).sub(eye)
    // A point beside or behind the player is something the camera sees past them.
    if (!target || _aim.dot(dir) < 0.5) _aim.copy(dir)
    _aim.normalize()
  }

  /** False when a wall stands between the player and the enemy. */
  private inReach(hit: HitInfo, playerBody: RAPIER.RigidBody): boolean {
    const toHit = new Vector3(hit.point.x, hit.point.y, hit.point.z).sub(_eye)
    const distance = toHit.length()
    if (distance < 0.05) return true
    const first = this.physics.raycast(_eye, toHit.divideScalar(distance), distance + 0.05, playerBody)
    return !first || first.colliderHandle === hit.colliderHandle
  }
}
