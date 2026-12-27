import { Color } from 'three'
import type { Scene } from '../Scene'
import { GLSLParticleSystem } from '../particle/GLSLParticleSystem'
import { HitFx } from '../particle/HitFx'
import { Smoke } from '../particle/Smoke'
import { DecalSystem } from '../particle/DecalSystem'
import { BulletInstancedParticleSystem } from '../particle/BulletInstancedParticleSystem'

export interface Particles {
  muzzleFx: GLSLParticleSystem
  hitFx: HitFx
  smoke: Smoke
  decals: DecalSystem
  shells: BulletInstancedParticleSystem
  /** How bright it is outside, 0 to 1. */
  setLight(light: number): void
  /** Step every particle system one frame. */
  update(dt: number): void
}

/**
 * Create the bullet/impact/smoke/shell particle systems and add them to the
 * scene root (so they aren't culled with the FPP arms). Returns the systems plus
 * a single `update(dt)` that ticks them all.
 */
export function createParticles(scene: Scene): Particles {
  const muzzleFx = new GLSLParticleSystem(new Color(0xffe07a), 0)
  scene.add(muzzleFx.points)
  const hitFx = new HitFx()
  scene.add(hitFx.object)
  const smoke = new Smoke()
  scene.add(smoke.object)
  const decals = new DecalSystem()
  scene.add(decals.object)
  const shells = new BulletInstancedParticleSystem()
  scene.add(shells.mesh)

  return {
    muzzleFx,
    hitFx,
    smoke,
    decals,
    shells,
    setLight(light: number) {
      hitFx.light = smoke.light = light
    },
    update(dt: number) {
      muzzleFx.update(dt)
      hitFx.update(dt)
      smoke.update(dt)
      decals.update(dt)
      shells.update(dt)
    },
  }
}
