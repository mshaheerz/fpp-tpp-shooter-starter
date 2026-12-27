import { Vector3 } from 'three'
import type { CharacterPool } from '../ai/CharacterPool'
import type { DamageEvent, DamageSystem } from '../ai/DamageSystem'
import type { Enemy, EnemyEvents } from '../ai/Enemy'
import { ENEMY_FULL_HALF } from '../ai/enemyConstants'
import { EnemySquad } from '../ai/EnemySquad'
import { wrapAngle } from '../common/math'
import type { EnemySpawn, MapLayout } from '../maps/layoutTypes'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import { spawnRegisteredEnemy } from '../setup/enemyLifecycle'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import type { Match, OnlineNotice } from './session'
import { LapTimer, type LapState } from './LapTimer'
import { createSigns, type Signs } from './trainingSigns'

export interface TrainingState extends OnlineNotice {
  mode: 'training'
  phase: 'active'
  timer: 0
  /** Bullets fired, and how many of them hit a target or a dummy. */
  shots: number
  hits: number
  lastHit: { what: string; damage: number; distance: number; age: number; isBest: boolean } | null
  /** Set while driving, on a map with a race track. */
  lap: LapState | null
  /** Seconds until the player is back, while dead. */
  respawnIn: number
}

export interface TrainingDeps {
  physics: PhysicsSystem
  scene: Scene
  pool: CharacterPool
  player: Player
  damage: DamageSystem
  logic: WeaponLogicSystem
  enemyEvents: EnemyEvents
  layout: MapLayout | null
  getPlayerSpawn: () => Vector3
  getViewpoint: () => Vector3
  /** The middle of the car the player drives. */
  getCar: () => Vector3 | null
}

/** Seconds until something that was shot is back. */
const DUMMY_BACK = 3
const TARGET_BACK = 2
const PROP_BACK = 8
const PLAYER_BACK = 2
/** Nothing comes back closer to the player than this (m), so nobody gets stuck in it. */
const CLEAR_OF_PLAYER = 2.5
/** The ground under a dummy is looked for from this far (m) above its place. */
const ABOVE_FLOOR = 0.5
/** How fast (m/s) the dummies on each route go: walking, jogging, running. */
const DUMMY_SPEEDS = [1.5, 3.2, 5]
/** The middle of a target, compared with its whole radius. */
const BULLSEYE = 0.22

/** A soldier that doesn't fight: it stands, or goes back and forth along its route. */
interface Dummy {
  spawn: EnemySpawn
  route: Vector3[]
  speed: number
  enemy: Enemy
  at: Vector3
  yaw: number
  next: number
  /** Seconds until it is replaced, once shot. */
  back: number
}

/**
 * The training ground: every gun with endless rounds, targets and dummies that
 * come back, and nobody who shoots. The map's enemies are the dummies.
 */
export class Training implements Match {
  readonly squad: EnemySquad
  private readonly dummies: Dummy[]
  private readonly signs: Signs = createSigns()
  /** Broken props by id, with the seconds until they are back. */
  private readonly broken = new Map<string, number>()
  private readonly laps: LapTimer | null
  readonly state: TrainingState = { mode: 'training', phase: 'active', timer: 0, shots: 0, hits: 0, lastHit: null, lap: null, respawnIn: PLAYER_BACK }

  constructor(private readonly deps: TrainingDeps) {
    const { scene, player, layout } = deps
    player.team = 'blue'
    this.laps = layout?.raceTrack ? new LapTimer(layout.raceTrack) : null
    this.squad = new EnemySquad({ player, damage: deps.damage, events: deps.enemyEvents, getViewpoint: deps.getViewpoint })
    for (const id of scene.brokenProps) scene.restoreProp(id)
    scene.onPropBroken = (id, kind) => this.broken.set(id, kind === 'target' ? TARGET_BACK : PROP_BACK)
    scene.add(this.signs.object)
    // Also hands out every gun and scope.
    player.respawn(deps.getPlayerSpawn())
    // The physics engine only finds what was added after a step.
    deps.physics.step(0)
    this.dummies = (layout?.enemies ?? []).map((spawn) => this.placeDummy(spawn, layout))
  }

  update(dt: number) {
    const { player, logic, scene } = this.deps
    logic.restock()
    if (this.state.lastHit) this.state.lastHit.age += dt
    if (!player.alive) {
      this.state.respawnIn -= dt
      if (this.state.respawnIn <= 0) {
        this.state.respawnIn = PLAYER_BACK
        player.respawn(this.deps.getPlayerSpawn())
      }
    }
    for (const dummy of this.dummies) this.moveDummy(dummy, dt)
    this.squad.updateFollowers(dt)
    this.timeLap(dt)

    for (const [id, left] of this.broken) {
      const home = scene.homeOf(id)
      if (!home) this.broken.delete(id)
      else if (left > dt) this.broken.set(id, left - dt)
      else if (home.distanceTo(player.position) > CLEAR_OF_PLAYER) {
        scene.restoreProp(id)
        this.broken.delete(id)
      }
    }
  }

  private timeLap(dt: number) {
    const { laps, state } = this
    if (!laps) return
    const car = this.deps.getCar()
    if (car) laps.update(dt, car)
    else if (state.lap) laps.stop()
    state.lap = car && laps.state
  }

  countShot() {
    this.state.shots++
  }

  hitDummy({ target, amount, headshot }: DamageEvent) {
    // Explosions don't say what they hit.
    const isBlast = headshot === undefined
    this.noteHit(isBlast ? 'Blast' : headshot ? 'Head' : 'Body', amount, target.position, !!headshot)
    if (!isBlast) this.countHit()
  }

  /** A bullet hit a prop that can break; only targets count. */
  hitProp(id: string, damage: number, point: Vector3) {
    const prop = this.deps.scene.propInfo(id)
    if (prop?.kind !== 'target') return
    const isBullseye = point.distanceTo(prop.center) < prop.radius * BULLSEYE
    this.noteHit(isBullseye ? 'Bullseye' : 'Target', damage, point, isBullseye)
    this.countHit()
  }

  dispose() {
    this.squad.clear()
    this.deps.scene.remove(this.signs.object)
    this.signs.dispose()
    this.deps.scene.onPropBroken = undefined
  }

  private noteHit(what: string, damage: number, at: Vector3, isBest: boolean) {
    this.state.lastHit = { what, damage, distance: at.distanceTo(this.deps.player.position), age: 0, isBest }
  }

  private countHit() {
    // The knife fires no shots to compare with.
    if (this.deps.logic.stats.ammo) this.state.hits++
  }

  // ── Dummies ───────────────────────────────────────────────────────────────

  private placeDummy(spawn: EnemySpawn, layout: MapLayout | null): Dummy {
    const place = (spot: { x: number; y?: number; z: number }) => new Vector3(spot.x, this.floorAt(spot) + ENEMY_FULL_HALF, spot.z)
    const route = layout?.waypoints?.find(({ id }) => id === spawn.patrolId)?.points.map(place) ?? []
    const at = place(spawn)
    return {
      spawn, route, at,
      speed: DUMMY_SPEEDS[(spawn.patrolId ?? 0) % DUMMY_SPEEDS.length],
      enemy: this.makeEnemy(spawn, at),
      yaw: spawn.rotY ?? 0,
      next: 0,
      back: 0,
    }
  }

  /** Height of the ground at a place in the layout, which is given a little above it. */
  private floorAt({ x, y = 0, z }: { x: number; y?: number; z: number }): number {
    const { physics } = this.deps
    const ground = physics.raycast({ x, y: y + ABOVE_FLOOR, z }, { x: 0, y: -1, z: 0 }, ABOVE_FLOOR + 3, undefined, (collider) => !physics.isCharacter(collider.handle))
    return ground?.point.y ?? 0
  }

  private makeEnemy({ hp }: EnemySpawn, at: Vector3): Enemy {
    const { physics, scene, pool, damage } = this.deps
    const enemy = spawnRegisteredEnemy({ physics, scene, pool, damage }, at, 0, { identity: { id: `dummy_${dummyCount++}`, name: 'Dummy' } })
    if (hp) enemy.hp = enemy.maxHp = hp
    this.squad.add(enemy)
    return enemy
  }

  private moveDummy(dummy: Dummy, dt: number) {
    if (!dummy.enemy.alive) {
      dummy.back = dummy.back > 0 ? dummy.back - dt : DUMMY_BACK
      if (dummy.back > 0) return
      this.squad.remove(dummy.enemy)
      dummy.enemy = this.makeEnemy(dummy.spawn, dummy.at)
    }
    const { at, route, speed } = dummy
    let [vx, vz] = [0, 0]
    if (route.length > 1) {
      const goal = route[dummy.next]
      const left = goal.distanceTo(at)
      const step = Math.min(left, speed * dt)
      if (left > 0.01) {
        vx = ((goal.x - at.x) / left) * speed
        vz = ((goal.z - at.z) / left) * speed
        at.lerp(goal, step / left)
        dummy.yaw = turned(dummy.yaw, Math.atan2(vx, vz), dt)
      }
      if (left <= step + 0.01) dummy.next = (dummy.next + 1) % route.length
    }
    dummy.enemy.follow([at.x, at.y, at.z, dummy.yaw, vx, vz, 0, 0, 0])
  }
}

let dummyCount = 0

/** `yaw` a moment later, on the way to `wanted`. */
const turned = (yaw: number, wanted: number, dt: number) => yaw + wrapAngle(wanted - yaw) * (1 - Math.exp(-9 * dt))
