import { Vector3 } from 'three'
import type { Combatant, DamageSystem } from '../ai/DamageSystem'
import type AudioManager from '../audio/AudioManager'
import type { CameraRig } from '../Camera'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import { throwBodies } from '../character/Ragdoll'
import { clamp } from '../common/math'
import { ExplosionFx } from '../particle/ExplosionFx'
import type { SoftThings } from '../soft/SoftThings'

/** Everyone this close (m) gets the full damage; it falls to nothing at `BLAST_RADIUS`. */
const FULL_DAMAGE_RADIUS = 2
export const BLAST_RADIUS = 8
export const BLAST_DAMAGE = 140
/** Players get less, so one mistake at a few metres isn't the end. */
const PLAYER_SHARE = 0.6
const SHAKE_RANGE = 35
/** Speed (m/s) that bodies lying next to it are thrown with. */
const THROW_SPEED = 7
/** Seconds until a barrel set off by another one goes too. */
const CHAIN_DELAY = [0.12, 0.3]
/** A destroyed barrel only leaves the physics world after a step. */
const FUSE = 0.04

export interface ExplosionDeps {
  scene: Scene
  physics: PhysicsSystem
  damage: DamageSystem
  player: Player
  cam: CameraRig
  audio: AudioManager
  soft: SoftThings
  /** Tell the vehicles about it. */
  onBlast: (center: Vector3, source: Combatant) => void
}

const _target = new Vector3()
const _direction = new Vector3()

/** Exploding barrels: what they look and sound like, and whom they hurt. */
export function createExplosions({ scene, physics, damage, player, cam, audio, soft, onBlast }: ExplosionDeps) {
  const fx = new ExplosionFx()
  scene.add(fx.object)
  let pending: Array<{ at: Vector3; wait: number; source: Combatant }> = []

  const strengthAt = (distance: number) =>
    clamp((BLAST_RADIUS - distance) / (BLAST_RADIUS - FULL_DAMAGE_RADIUS), 0, 1)

  /** Damage to someone, or 0 when they are far away or fully behind cover. */
  function damageTo(target: Combatant, center: Vector3): number {
    const halfHeight = target.isHuman ? target.bodyTop : 0.9
    target.getPosition(_target)
    const strength = strengthAt(_target.distanceTo(center))
    if (strength === 0) return 0
    const bodyY = _target.y
    const exposed = [-0.5, 0.1, 0.75].some((share) => {
      _direction.copy(_target).setY(bodyY + share * halfHeight).sub(center)
      const distance = _direction.length()
      if (distance < 0.5) return true
      return !physics.raycastMap(center, _direction.normalize(), distance - 0.3)
    })
    return exposed ? BLAST_DAMAGE * strength * (target.isHuman ? PLAYER_SHARE : 1) : 0
  }

  function explode(center: Vector3, source: Combatant) {
    const floor = physics.raycastMap(center, { x: 0, y: -1, z: 0 }, 3)
    fx.spawn(center, floor?.point.y ?? null)
    audio.play('explosion', { position: center })
    const distance = cam.three.position.distanceTo(center)
    cam.shake(0.4 * Math.max(0, 1 - distance / SHAKE_RANGE) ** 2)

    // Before anyone dies, who is thrown by what killed them.
    throwBodies(center, (away) => THROW_SPEED * strengthAt(away))
    soft.blast(center, (away) => THROW_SPEED * strengthAt(away))
    // Before the props, so a crate still protects whoever is behind it.
    damage.applyBlast(center, (target) => damageTo(target, center), source)
    onBlast(center, source)
    for (const at of scene.applyBlast(center, BLAST_RADIUS, (away) => BLAST_DAMAGE * strengthAt(away))) {
      pending.push({ at, source, wait: CHAIN_DELAY[0] + Math.random() * (CHAIN_DELAY[1] - CHAIN_DELAY[0]) })
    }
  }

  return {
    /** Blow up at a point, a moment from now. `source` gets the kills. */
    trigger(at: Vector3, source: Combatant = player) {
      pending.push({ at: at.clone(), wait: FUSE, source })
    },
    /** Forget explosions that are about to happen, e.g. when the session ends. */
    clear() {
      pending = []
    },
    update(dt: number) {
      for (const explosion of pending) explosion.wait -= dt
      const due = pending.filter(({ wait }) => wait <= 0)
      pending = pending.filter(({ wait }) => wait > 0)
      for (const { at, source } of due) explode(at, source)
      fx.update(dt)
    },
  }
}
export type Explosions = ReturnType<typeof createExplosions>
