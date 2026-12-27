import { Vector3 } from 'three'
import { stepVolume } from '../audio/StepTracker'
import { stepSound } from '../audio/surfaces'
import type { RemotePlayer } from '../net/RemotePlayer'
import type { HitFx } from '../particle/HitFx'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { WeaponStats } from '../weapon/WeaponData'
import { createShotEffect, type EnemyCombatDeps } from './enemyCombat'

/** Bullets are heard when they pass within this (m) of the ears. */
const CLOSE = 2.5
/** Bullets that fly this far (m) hit nothing. */
const MISS_LENGTH = 299
/** How far (m) from where a bullet ended to look for what it hit. */
const SEARCH = 0.6

const _muzzle = new Vector3()
const _point = new Vector3()
const _normal = new Vector3()
const _from = new Vector3()

/** What a bullet knocks out of whatever is around `point`. */
export function showHit({ physics, scene, hitFx }: { physics: PhysicsSystem; scene: Scene; hitFx: HitFx }, point: Vector3, direction: Vector3) {
  _from.copy(point).addScaledVector(direction, -SEARCH)
  const hit = physics.raycast(_from, direction, SEARCH * 2)
  const isBody = hit !== null && physics.isCharacter(hit.colliderHandle)
  if (hit) _normal.set(hit.normal.x, hit.normal.y, hit.normal.z)
  else _normal.copy(direction).negate()
  hitFx.spawn(point, _normal, isBody || !hit ? 'body' : physics.vehicles.has(hit.colliderHandle) ? 'metal' : scene.surfaceOf(hit.colliderHandle))
}

/** Sounds and effects for what people on other computers do. */
export function createOnlineEffects(deps: EnemyCombatDeps & { hitFx: HitFx; physics: PhysicsSystem }) {
  const { audio, scene, getEarPosition } = deps
  const showShot = createShotEffect(deps)
  return {
    shot(shooter: RemotePlayer, weapon: WeaponStats, muzzle: Vector3, direction: Vector3, length: number) {
      shooter.fired()
      // Where their gun is seen here, which is a little behind.
      showShot(shooter.car ? muzzle : shooter.muzzle(_muzzle.copy(muzzle)), direction, weapon.sound)
      if (length < MISS_LENGTH) {
        showHit(deps, _point.copy(muzzle).addScaledVector(direction, length), direction)
      }
      const ear = getEarPosition()
      const along = _point.subVectors(ear, muzzle).dot(direction)
      if (along < 3 || along > length + 1) return
      const passed = _point.copy(muzzle).addScaledVector(direction, along)
      if (passed.distanceTo(ear) < CLOSE) audio.play('bulletPass', { position: passed })
    },
    step(who: RemotePlayer, speed: number) {
      audio.play(stepSound(scene.surfaceBelow(who.position)), { position: who.position, volume: 1.6 * stepVolume(speed) })
    },
  }
}
