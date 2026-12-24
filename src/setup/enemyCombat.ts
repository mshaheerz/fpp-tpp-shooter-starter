import { Vector3 } from 'three'
import type AudioManager from '../audio/AudioManager'
import { stepVolume } from '../audio/StepTracker'
import { stepSound } from '../audio/surfaces'
import type { EnemyEvents } from '../ai/Enemy'
import type { Scene } from '../Scene'
import type { GLSLParticleSystem } from '../particle/GLSLParticleSystem'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'
import { spawnMuzzleFlash } from './muzzleFx'

const _passing = new Vector3()

export interface EnemyCombatDeps {
  audio: AudioManager
  scene: Scene
  muzzleFx: GLSLParticleSystem
  getFlashSprites: () => SpriteFxSystem | null
  /** Where the player's ears are. */
  getEarPosition: () => Vector3
}

/** Sounds and effects for what enemies do. */
export function createEnemyEvents({ audio, scene, muzzleFx, getFlashSprites, getEarPosition }: EnemyCombatDeps): EnemyEvents {
  return {
    onFire(muzzle, dir, hit, target) {
      muzzleFx.spawn(muzzle, 1, 0.025, 0.6, 3, dir)
      spawnMuzzleFlash(getFlashSprites(), muzzle, dir, {
        count: 1,
        life: [0.025, 0.045],
        speed: [0.03, 0.1],
        size: [0.12, 0.2],
        grow: 1.2,
        spread: 0.1,
        opacity: 0.9,
        gravity: 0,
        drag: 4,
      })
      audio.play('ak47', { position: muzzle })
      // A miss cracks past just behind the player's head.
      if (!hit && target.id === 'player') audio.play('bulletPass', { position: _passing.copy(getEarPosition()).addScaledVector(dir, 1.5) })
    },
    onReload(position, stage) {
      audio.play(stage === 'start' ? 'rifleMagOut' : 'rifleMagIn', { position, volume: 2 })
    },
    onStep(position, speed) {
      audio.play(stepSound(scene.surfaceBelow(position)), { position, volume: 1.6 * stepVolume(speed) })
    },
    onDeath(enemy) {
      audio.play('collapse', { position: enemy.position })
    },
  }
}
