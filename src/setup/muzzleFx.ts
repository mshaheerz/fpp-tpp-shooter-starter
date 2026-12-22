import type { Vector3 } from 'three'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'

export interface MuzzleFlashConfig {
  count: number
  life: [number, number]
  speed: [number, number]
  size: [number, number]
  grow: number
  spread: number
  opacity: number
  gravity: number
  drag: number
}

export function spawnMuzzleFlash(
  flashSprites: SpriteFxSystem | null,
  muzzle: Vector3,
  shotDir: Vector3,
  config: MuzzleFlashConfig,
) {
  flashSprites?.spawn(muzzle, {
    count: config.count,
    life: config.life,
    speed: config.speed,
    size: config.size,
    grow: config.grow,
    spread: config.spread,
    dir: shotDir,
    opacity: config.opacity,
    gravity: config.gravity,
    drag: config.drag,
  })
}
