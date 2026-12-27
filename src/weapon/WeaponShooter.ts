import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import type { HitInfo, PhysicsSystem } from '../PhysicsSystem'
import { SCOPES } from './scopes'
import type { WeaponStats } from './WeaponData'
import type { GLSLParticleSystem } from '../particle/GLSLParticleSystem'
import type { ImpactParticle } from '../particle/ImpactParticle'
import type { DecalSystem } from '../particle/DecalSystem'
import type { BulletInstancedParticleSystem } from '../particle/BulletInstancedParticleSystem'
import type { WeaponRenderer } from './WeaponRenderer'
import type { CameraRig } from '../Camera'

const _origin = new Vector3()
const _dir = new Vector3()
const _muzzle = new Vector3()
const _eject = new Vector3()
const _normalV = new Vector3()
const _pointV = new Vector3()
const _ejectDir = new Vector3()
const _dirOut = new Vector3()
const _muzzleOut = new Vector3()
const _shotDirOut = new Vector3()

/** Lying down steadies the gun: what is left of its spread. */
const PRONE_SPREAD = 0.6

/**
 * Performs the raycast for a shot. The ray origin/direction is whatever the
 * CameraRig considers "crosshair-forward" — gameplay-identical in FPP and TPP.
 *
 * On hit: spawns impact debris, places a decal, kicks back the FPS arm recoil
 * spring (via `onCameraShake`). Brass is ejected from the weapon's eject anchor.
 */
export class WeaponShooter {
  constructor(
    private physics: PhysicsSystem,
    private weapons: WeaponRenderer,
    private muzzleFx: GLSLParticleSystem,
    private impactFx: ImpactParticle,
    private decals: DecalSystem,
    private shells: BulletInstancedParticleSystem,
    private onHit?: (hit: HitInfo, stats: WeaponStats, shotDir: Vector3) => void,
    private onShot?: (muzzle: Vector3, shotDir: Vector3, stats?: WeaponStats, length?: number) => void,
    /** A rocket leaves: where the line of sight starts, its direction, and the muzzle. */
    private onRocket?: (from: Vector3, direction: Vector3, muzzle: Vector3, stats: WeaponStats) => void,
  ) {}

  fire(camera: CameraRig, stats: WeaponStats, playerBody: RAPIER.RigidBody, isProne: boolean, onCameraShake: (amount: number) => void) {
    const ray = camera.getCrosshairRay()
    _origin.copy(ray.origin)
    _dir.copy(ray.dir)

    // Apply spread (reduced ×0.2 while ADS — much tighter cone).
    const adsFactor = camera.adsFactor
    const spreadMul = (1 - adsFactor * 0.8) * (camera.scoped ? SCOPES[camera.scoped].spread : 1) * (isProne ? PRONE_SPREAD : 1)
    if (stats.spread > 0) {
      const effective = camera.scoped && stats.scopedSpread !== undefined ? stats.scopedSpread : stats.spread * spreadMul
      const ang = Math.random() * Math.PI * 2
      const r = Math.random() * effective
      _dir.x += Math.cos(ang) * r
      _dir.y += Math.sin(ang) * r
      _dir.normalize()
    }

    if (stats.isLauncher) {
      this.weapons.getMuzzleWorld(_muzzle)
      this.muzzleFx.spawn(_muzzle, 1, 0.05, 0.9, 5, _dir)
      this.onRocket?.(_origin.clone(), _dir.clone(), _muzzle.clone(), stats)
      onCameraShake(stats.cameraShake)
      return
    }

    this.weapons.getMuzzleWorld(_muzzle)
    this.fireFrom(_origin, _dir, _muzzle, stats, playerBody)

    // The shell stays in until the bolt is pulled back.
    if (!stats.bolt) this.throwShell(_dir)

    onCameraShake(stats.cameraShake)
  }

  /** A bullet along a line, seen to leave from `muzzle`. */
  fireFrom(origin: Vector3, direction: Vector3, muzzle: Vector3, stats: WeaponStats, ownBody: RAPIER.RigidBody) {
    const hit = this.physics.raycast(origin, direction, 300, ownBody)
    if (hit) {
      _pointV.set(hit.point.x, hit.point.y, hit.point.z)
      _normalV.set(hit.normal.x, hit.normal.y, hit.normal.z)
      this.impactFx.spawn(_pointV, _normalV)
      if (!this.physics.vehicles.has(hit.colliderHandle)) this.decals.spawn(_pointV, _normalV)
      _dirOut.copy(direction)
      this.onHit?.(hit, stats, _dirOut)
    }

    // Muzzle flash at the weapon muzzle anchor (works in both views since the
    // weapon model is the same Object3D, just reparented).
    // Small + bright + ultra-brief — additive blending makes large size-px values
    // look like a torch beam, so keep size tiny and life under one frame at 60fps.
    // Tight spark-like muzzle effect (avoid torch/bomb look).
    this.muzzleFx.spawn(muzzle, 1, 0.025, 0.7, 3, direction)
    _muzzleOut.copy(muzzle)
    _shotDirOut.copy(direction)
    this.onShot?.(_muzzleOut, _shotDirOut, stats, hit?.toi)
  }

  /** The bolt throws out the shell of the last shot. */
  ejectShell(camera: CameraRig) {
    this.throwShell(camera.getCrosshairRay().dir)
  }

  /** Brass shell out the ejection port, perpendicular-ish to the weapon forward. */
  private throwShell(forward: Vector3) {
    this.weapons.getEjectWorld(_eject)
    _ejectDir.set(forward.z, 0.6, -forward.x).normalize()
    this.shells.spawn(_eject, _ejectDir)
  }
}
