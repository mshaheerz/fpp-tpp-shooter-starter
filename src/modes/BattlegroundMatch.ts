import { Vector3 } from 'three'
import type { CharacterPool } from '../ai/CharacterPool'
import { ZONE_TEAM, type DamageSystem } from '../ai/DamageSystem'
import type { Enemy, EnemyEvents } from '../ai/Enemy'
import { EnemySquad } from '../ai/EnemySquad'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import type { MapLayout } from '../maps/layoutTypes'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import { isSpawnSafe, spawnRegisteredEnemy } from '../setup/enemyLifecycle'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import { ITEM_NAMES, Loot } from './Loot'
import { SafeZone, type Circle } from './SafeZone'
import type { Match } from './session'

export interface BattlegroundConfig {
  /** Opponents, who also fight each other. */
  bots: number
}

export interface BattlegroundState {
  mode: 'battleground'
  phase: 'countdown' | 'active' | 'over'
  /** Everyone still in the game, the player included. */
  alive: number
  total: number
  /** The player's rank once it is out or has won. */
  place: number | null
  /** Seconds left of the countdown or the result. */
  timer: number
  zone: { shrinking: boolean; closed: boolean; timer: number; current: Circle; next: Circle }
  /** What F would pick up. */
  prompt: string | null
  medkits: number
  /** 0..1 through using a med kit, or null. */
  healing: number | null
}

export interface BattlegroundDeps {
  physics: PhysicsSystem
  scene: Scene
  pool: CharacterPool
  player: Player
  damage: DamageSystem
  logic: WeaponLogicSystem
  nav: NavGrid
  layout: MapLayout | null
  /** How far from the centre one can walk (m). */
  playArea: number
  enemyEvents: EnemyEvents
}

const COUNTDOWN_TIME = 4
const RESULT_TIME = 7
const SPAWN_GAP = 22
const PLAYER_SPAWN_GAP = 45
/** Heights of layouts and the navigation grid differ by the middle of a body. */
const SETTLE_HEIGHT = 0.5
const MEDKIT_HEALTH = 60
const HEAL_TIME = 2.5
/** Chance that a bot goes for whoever is closest instead of wandering. */
const HUNT_CHANCE = 0.3
/** With this few left they all go looking for each other. */
const FINAL_FEW = 5

const _place = new Vector3()

/**
 * Everyone for themselves on a large map, with one life. The player starts with
 * a pistol and finds the rest. The safe zone shrinks until one is left.
 */
export class BattlegroundMatch implements Match {
  readonly squad: EnemySquad
  private readonly zone: SafeZone
  private readonly loot = new Loot()
  private phase: BattlegroundState['phase'] = 'countdown'
  private timer = COUNTDOWN_TIME
  private place: number | null = null
  private medkits = 0
  private healTimer = 0
  private zoneClock = 0
  private readonly total: number

  /** Fired when it starts and when the player is out or has won. */
  onPhaseChange?: (phase: 'active' | 'over', playerWon: boolean) => void
  /** Fired once the result has been shown. */
  onMatchOver?: () => void
  onPickUp?: () => void

  constructor(private deps: BattlegroundDeps, { bots }: BattlegroundConfig) {
    const { player, damage, nav, scene, playArea, layout, logic } = deps
    player.team = 'blue'
    this.squad = new EnemySquad({ player, damage, events: deps.enemyEvents }, {
      everyoneForThemselves: true,
      guide: { destination: (bot) => this.destinationOf(bot), refuge: (bot) => this.refugeOf(bot) },
    })
    this.zone = new SafeZone(nav, playArea)
    this.loot.scatter(nav, layout)
    scene.add(this.zone.object)
    scene.add(this.loot.object)

    const spawn = this.pickSpawn([], playArea * 0.8)
    // There is always a rifle to be found close by.
    this.loot.dropNear(nav, spawn, 16, 'rifle')
    this.loot.dropNear(nav, spawn, 12, 'rifleAmmo')
    player.respawn(spawn)
    logic.setLoadout({ pistol: { mag: 15, reserve: 15 } })

    for (let i = 0; i < bots; i++) this.addBot()
    this.total = this.squad.members.length + 1
  }

  get state(): BattlegroundState {
    const { zone } = this
    const item = this.phase !== 'over' ? this.loot.reachable(this.deps.player.position) : null
    return {
      mode: 'battleground',
      phase: this.phase,
      alive: this.alive,
      total: this.total,
      place: this.place,
      timer: Math.max(0, this.timer),
      zone: { shrinking: zone.isShrinking, closed: zone.isClosed, timer: Math.max(0, zone.timer), current: zone.current, next: zone.next },
      prompt: item && ITEM_NAMES[item.kind],
      medkits: this.medkits,
      healing: this.healTimer > 0 ? 1 - this.healTimer / HEAL_TIME : null,
    }
  }

  private get botsAlive(): number {
    return this.squad.members.filter(({ alive }) => alive).length
  }

  private get alive(): number {
    return this.botsAlive + (this.deps.player.alive ? 1 : 0)
  }

  update(dt: number) {
    const { nav, player } = this.deps
    this.squad.update(dt, nav, this.phase !== 'countdown')
    if (this.phase === 'active') {
      this.zone.update(dt)
      this.hurtOutsideZone(dt)
      this.heal(dt)
      if (!player.alive) this.finish(this.botsAlive + 1)
      else if (this.botsAlive === 0) this.finish(1)
      return
    }
    this.timer -= dt
    if (this.timer > 0) return
    if (this.phase === 'countdown') {
      this.phase = 'active'
      this.onPhaseChange?.('active', false)
    } else {
      this.timer = Infinity
      this.onMatchOver?.()
    }
  }

  /** Things that move with the picture instead of the physics. */
  animate(dt: number) {
    this.zone.animate(dt)
    this.loot.animate(dt, this.deps.player.position)
  }

  private finish(place: number) {
    this.place = place
    this.phase = 'over'
    this.timer = RESULT_TIME
    this.healTimer = 0
    this.onPhaseChange?.('over', place === 1)
  }

  // ── The player's things ───────────────────────────────────────────────────

  /** Take what lies here; false if there is nothing. */
  pickUp(): boolean {
    const { player, logic } = this.deps
    if (!player.alive || this.phase === 'over') return false
    const item = this.loot.reachable(player.position)
    if (!item) return false
    this.loot.take(item)
    this.onPickUp?.()
    if (item.kind === 'rifle') logic.give('ak47')
    else if (item.kind === 'rifleAmmo') logic.addAmmo('ak47', 30)
    else if (item.kind === 'pistolAmmo') logic.addAmmo('pistol', 15)
    else if (item.kind === 'medkit') this.medkits++
    else player.armor = player.maxArmor
    return true
  }

  useMedkit() {
    const { player } = this.deps
    if (this.phase !== 'active' || !player.alive || this.medkits <= 0 || this.healTimer > 0 || player.hp >= player.maxHp) return
    this.healTimer = HEAL_TIME
  }

  private heal(dt: number) {
    if (this.healTimer <= 0) return
    const { player, logic } = this.deps
    // Shooting takes both hands.
    if (!player.alive || logic.hasJustFired) {
      this.healTimer = 0
      return
    }
    this.healTimer -= dt
    if (this.healTimer > 0) return
    this.medkits--
    player.hp = Math.min(player.maxHp, player.hp + MEDKIT_HEALTH)
  }

  // ── Zone ──────────────────────────────────────────────────────────────────

  private hurtOutsideZone(dt: number) {
    this.zoneClock += dt
    if (this.zoneClock < 1) return
    this.zoneClock -= 1
    const { damage, player } = this.deps
    for (const someone of [player, ...this.squad.members]) {
      if (someone.alive && SafeZone.outside(this.zone.current, someone.position) > 0) {
        damage.applyDamage(someone, this.zone.damagePerSecond, ZONE_TEAM)
      }
    }
  }

  // ── Bots ──────────────────────────────────────────────────────────────────

  private addBot() {
    const { physics, scene, pool, damage, player } = this.deps
    const others = this.squad.members.map(({ position }) => position)
    const spawn = this.pickSpawn(others, this.deps.playArea * 0.95, player.position)
    const bot = spawnRegisteredEnemy({ physics, scene, pool, damage }, spawn)
    bot.team = bot.id
    this.squad.add(bot)
    const { onDeath } = bot
    bot.onDeath = (dead) => {
      onDeath?.(dead)
      this.leaveBelongings(dead)
    }
  }

  private leaveBelongings({ position }: Enemy) {
    const { nav } = this.deps
    this.loot.dropNear(nav, position, 1.5, Math.random() < 0.5 ? 'rifle' : 'rifleAmmo')
    if (Math.random() < 0.4) this.loot.dropNear(nav, position, 1.5, Math.random() < 0.6 ? 'medkit' : 'vest')
  }

  private pickSpawn(others: Vector3[], reach: number, player?: Vector3): Vector3 {
    const { nav, physics } = this.deps
    for (let tries = 0; tries < 400; tries++) {
      // Less picky the longer it takes.
      const patience = 1 - tries / 400
      const place = nav.randomWalkable()
      if (!place || Math.max(Math.abs(place.x), Math.abs(place.z)) > reach) continue
      if (player && distXZ(place, player) < PLAYER_SPAWN_GAP * patience) continue
      if (others.some((other) => distXZ(other, place) < SPAWN_GAP * patience)) continue
      if (isSpawnSafe(physics, place)) return place.setY(place.y + SETTLE_HEIGHT)
    }
    return (nav.randomWalkable() ?? new Vector3(0, 1, 0)).add(_place.set(0, SETTLE_HEIGHT, 0))
  }

  /** Into the next circle first; then around in it, or after someone. */
  private destinationOf(bot: Enemy): Vector3 | null {
    const { next } = this.zone
    const { nav, player } = this.deps
    if (SafeZone.outside(next, bot.position) > -1) return this.placeInside(next)
    if (Math.random() < HUNT_CHANCE || this.alive <= FINAL_FEW) {
      let prey: Vector3 | null = null
      for (const other of [player, ...this.squad.members]) {
        if (other === bot || !other.alive || SafeZone.outside(next, other.position) > 0) continue
        if (!prey || distXZ(other.position, bot.position) < distXZ(prey, bot.position)) prey = other.position
      }
      if (prey) return nav.nearestWalkable(prey, 12)
    }
    for (let tries = 0; tries < 6; tries++) {
      const angle = Math.random() * Math.PI * 2
      const off = 12 + Math.random() * 30
      _place.set(bot.position.x + Math.cos(angle) * off, bot.position.y, bot.position.z + Math.sin(angle) * off)
      if (SafeZone.outside(next, _place) > -1) continue
      const place = nav.nearestWalkable(_place, 6)
      if (place) return place
    }
    return this.placeInside(next)
  }

  /** Those caught outside run for it. */
  private refugeOf(bot: Enemy): Vector3 | null {
    const { current, next } = this.zone
    if (this.phase !== 'active' || SafeZone.outside(current, bot.position) < -1) return null
    return this.placeInside(next)
  }

  private placeInside({ center, radius }: Circle): Vector3 | null {
    const angle = Math.random() * Math.PI * 2
    const off = Math.sqrt(Math.random()) * radius * 0.8
    return this.deps.nav.nearestWalkable(_place.set(center.x + Math.cos(angle) * off, 1, center.z + Math.sin(angle) * off), 12)
  }

  dispose() {
    this.squad.clear()
    this.zone.dispose()
    this.loot.dispose()
  }
}
