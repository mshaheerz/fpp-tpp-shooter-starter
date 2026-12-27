import { Vector3 } from 'three'
import { stepVolume } from '../audio/StepTracker'
import { stepSound } from '../audio/surfaces'
import type { RemotePlayer } from '../net/RemotePlayer'
import type { ImpactParticle } from '../particle/ImpactParticle'
import type { WeaponStats } from '../weapon/WeaponData'
import { createShotEffect, type EnemyCombatDeps } from './enemyCombat'

/** Bullets are heard when they pass within this (m) of the ears. */
const CLOSE = 2.5
/** Bullets that fly this far (m) hit nothing. */
const MISS_LENGTH = 299

const _muzzle = new Vector3()
const _point = new Vector3()
const _normal = new Vector3()

/** Sounds and effects for what people on other computers do. */
export function createOnlineEffects(deps: EnemyCombatDeps & { impactFx: ImpactParticle }) {
  const { audio, scene, impactFx, getEarPosition } = deps
  const showShot = createShotEffect(deps)
  return {
    shot(shooter: RemotePlayer, weapon: WeaponStats, muzzle: Vector3, direction: Vector3, length: number) {
      shooter.fired()
      // Where their gun is seen here, which is a little behind.
      showShot(shooter.car ? muzzle : shooter.muzzle(_muzzle.copy(muzzle)), direction, weapon.sound)
      if (length < MISS_LENGTH) {
        impactFx.spawn(_point.copy(muzzle).addScaledVector(direction, length), _normal.copy(direction).negate())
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
