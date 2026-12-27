import { Vector3 } from 'three'
import type { HitInfo } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { Player } from '../Player'
import type { DamageSystem } from '../ai/DamageSystem'
import type AudioManager from '../audio/AudioManager'
import { bulletHitSound } from '../audio/surfaces'
import type { WeaponStats } from '../weapon/WeaponData'
import type { ImpactParticle } from '../particle/ImpactParticle'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'
import { spawnMuzzleFlash } from './muzzleFx'

const _hitPoint = new Vector3()
const _hitNormal = new Vector3()

/** Milliseconds until a spent shell reaches the ground. */
const SHELL_FALL_TIME = 480

export interface WeaponHitHandlerDeps {
  damage: DamageSystem
  player: Player
  scene: Scene
  smokeSprites: SpriteFxSystem | null
  flashSprites: SpriteFxSystem | null
  impactFx: ImpactParticle
  audio: AudioManager
  /** Passes a shot on to the car it hit; false if it hit something else. */
  hitVehicle: (colliderHandle: number, damage: number) => boolean
  /** Fired when a shot destroys a barrel. */
  onBarrelDestroyed: (center: Vector3) => void
  /** Fired when the player's gun goes off, so enemies can hear it. The bullet flew `length` metres. */
  onGunshot: (direction: Vector3, length: number, stats: WeaponStats, muzzle: Vector3) => void
  /** Fired when a shot or stab hits a prop that can break or move, with its id. */
  onPropHit?: (id: string, damage: number, point: Vector3, direction: Vector3) => void
}

export function createWeaponHitHandlers(deps: WeaponHitHandlerDeps) {
  const spawnImpactSmoke = (point: Vector3, normal: Vector3) => {
    deps.smokeSprites?.spawn(point, {
      count: 2,
      life: [0.2, 0.45],
      speed: [0.12, 0.45],
      size: [0.14, 0.24],
      grow: 1.8,
      spread: 0.35,
      dir: normal,
      opacity: 0.42,
      gravity: -0.16,
      drag: 2.2,
    })
  }

  const spawnCombatantSmoke = (point: Vector3, normal: Vector3) => {
    deps.smokeSprites?.spawn(point, {
      count: 3,
      life: [0.18, 0.4],
      speed: [0.2, 0.7],
      size: [0.12, 0.2],
      grow: 1.6,
      spread: 0.5,
      dir: normal,
      opacity: 0.5,
      gravity: -0.1,
      drag: 2.0,
    })
  }

  return {
    onHit(hit: HitInfo, stats: WeaponStats, shotDir: Vector3) {
      _hitPoint.set(hit.point.x, hit.point.y, hit.point.z)
      _hitNormal.set(hit.normal.x, hit.normal.y, hit.normal.z)

      const bullet = stats.id === 'knife' ? undefined : { point: _hitPoint, direction: shotDir }
      if (deps.damage.applyHitByCollider(hit.colliderHandle, stats.damage, deps.player.team, deps.player, bullet)) {
        spawnCombatantSmoke(_hitPoint, _hitNormal)
        deps.audio.play('bodyHit', { position: _hitPoint, volume: 2 })
        return
      }
      const surface = deps.hitVehicle(hit.colliderHandle, stats.damage) ? 'metal' : deps.scene.surfaceOf(hit.colliderHandle)
      deps.audio.play(bulletHitSound(surface), { position: _hitPoint, volume: 1.5 })

      const prop = deps.scene.propIdOf(hit.colliderHandle)
      if (prop) deps.onPropHit?.(prop, stats.damage, _hitPoint, shotDir)
      deps.scene.applyBulletImpulse(hit.colliderHandle, _hitPoint, shotDir, stats.damage)
      const reaction = deps.scene.applyBulletHit(hit.colliderHandle, stats.damage)

      if (deps.smokeSprites) {
        spawnImpactSmoke(_hitPoint, _hitNormal)
      } else {
        deps.impactFx.spawn(_hitPoint, _hitNormal, 4)
      }

      if (reaction.kind === 'barrel' && reaction.center) deps.onBarrelDestroyed(reaction.center)
    },

    onMuzzle(muzzle: Vector3, shotDir: Vector3, stats?: WeaponStats, length = 300) {
      if (stats && stats.id !== 'knife') deps.audio.play(stats.sound)
      setTimeout(() => deps.audio.play('shell'), SHELL_FALL_TIME + (stats?.bolt?.delay ?? 0) * 1000)
      if (stats) deps.onGunshot(shotDir, length, stats, muzzle)

      spawnMuzzleFlash(deps.flashSprites, muzzle, shotDir, {
        count: 1,
        life: [0.025, 0.045],
        speed: [0.03, 0.12],
        size: [0.14, 0.22],
        grow: 1.2,
        spread: 0.1,
        opacity: 0.55,
        gravity: 0,
        drag: 7.0,
      })
    },
  }
}
