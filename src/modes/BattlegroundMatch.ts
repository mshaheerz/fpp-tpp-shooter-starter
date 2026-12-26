import type { Vector3 } from 'three'
import type { CharacterPool } from '../ai/CharacterPool'
import { ZONE_TEAM, type DamageSystem } from '../ai/DamageSystem'
import type { EnemyEvents } from '../ai/Enemy'
import { EnemySquad } from '../ai/EnemySquad'
import type { NavGrid } from '../ai/NavGrid'
import type { MapLayout } from '../maps/layoutTypes'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import { spawnRegisteredEnemy } from '../setup/enemyLifecycle'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import { Backpack, MEDKIT_HEALTH } from './Backpack'
import { createBotGuide, leaveBelongings, leaveStarterItems, pickBattlegroundSpawn } from './battlegroundBots'
import { describeItem, Loot } from './Loot'
import { SafeZone, type Circle } from './SafeZone'
import type { BagAccess, Match, OnlineNotice } from './session'

export interface BattlegroundConfig {
  /** Opponents, who also fight each other. */
  bots: number
}

export interface BattlegroundState extends OnlineNotice {
  mode: 'battleground'
  phase: 'countdown' | 'active' | 'over'
  /** Everyone still in the game, the player included. */
  alive: number
  total: number
  /** The player's rank, shown for a while once they are out or have won. */
  place: number | null
  /** Who was left in the end, if the player went on watching until then. */
  winner?: string
  /** Seconds left of the countdown or the result. */
  timer: number
  zone: { shrinking: boolean; closed: boolean; timer: number; current: Circle; next: Circle }
  /** What F would pick up. */
  prompt: string | null
  /** The bag has no room for it. */
  isBagFull: boolean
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
  /** Where the player looks from, which is someone else's place while watching them. */
  getViewpoint: () => Vector3
}

const COUNTDOWN_TIME = 4
const RESULT_TIME = 7

/**
 * Everyone for themselves on a large map, with one life. The player starts with
 * a pistol and finds the rest. The safe zone shrinks until one is left. Once out,
 * the player can watch the others until then.
 */
export class BattlegroundMatch implements Match {
  readonly squad: EnemySquad
  private readonly zone: SafeZone
  private readonly loot = new Loot()
  private phase: BattlegroundState['phase'] = 'countdown'
  private timer = COUNTDOWN_TIME
  private place: number | null = null
  /** Seconds since the player died or won. */
  private outTime = 0
  private winner: string | undefined
  private readonly backpack: Backpack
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
    this.zone = new SafeZone(nav, playArea)
    this.squad = new EnemySquad({ player, damage, events: deps.enemyEvents, getViewpoint: deps.getViewpoint }, {
      everyoneForThemselves: true,
      guide: createBotGuide({
        nav, zone: this.zone,
        everyone: () => [player, ...this.squad.members],
        isActive: () => this.phase === 'active',
      }),
    })
    this.backpack = new Backpack(player, logic, () => { player.hp = Math.min(player.maxHp, player.hp + MEDKIT_HEALTH) },
      (kind, count) => this.loot.dropNear(nav, player.position, 1.2, kind, count))
    this.loot.scatter(nav, layout)
    scene.add(this.zone.object)
    scene.add(this.loot.object)

    const spawn = pickBattlegroundSpawn(nav, deps.physics, playArea * 0.8, [])
    leaveStarterItems(this.loot, nav, spawn)
    player.respawn(spawn)
    this.backpack.empty()

    for (let i = 0; i < bots; i++) this.addBot()
    this.total = this.squad.members.length + 1
  }

  get state(): BattlegroundState {
    const { zone } = this
    const item = this.nearby[0] ?? null
    return {
      mode: 'battleground',
      phase: this.phase,
      alive: this.alive,
      total: this.total,
      place: this.phase === 'over' || this.outTime < RESULT_TIME ? this.place : null,
      winner: this.winner,
      timer: Math.max(0, this.timer),
      zone: { shrinking: zone.isShrinking, closed: zone.isClosed, timer: Math.max(0, zone.timer), current: zone.current, next: zone.next },
      prompt: item && describeItem(item),
      isBagFull: item !== null && !this.backpack.hasRoom(item),
      medkits: this.backpack.medkits,
      healing: this.backpack.healing,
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
      this.backpack.update(dt)
      if (this.place !== null) this.outTime += dt
      else if (!player.alive) this.settle(this.botsAlive + 1)
      else if (this.botsAlive === 0) this.settle(1)
      if (this.alive <= 1) this.finish()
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
    this.loot.animate(dt, this.deps.getViewpoint())
  }

  /** It is over for the player. */
  private settle(place: number) {
    this.place = place
    this.backpack.stopHealing()
    this.onPhaseChange?.('over', place === 1)
  }

  private finish() {
    this.phase = 'over'
    this.timer = RESULT_TIME
    if (this.outTime >= RESULT_TIME) this.winner = this.squad.members.find(({ alive }) => alive)?.name
  }

  // ── The player's things ───────────────────────────────────────────────────

  /** Take what lies here; false if there is nothing. */
  pickUp(): boolean {
    const item = this.nearby[0]
    if (!item) return false
    this.take(item.id)
    return true
  }

  private get nearby() {
    const { player } = this.deps
    return player.alive && this.phase !== 'over' ? this.loot.around(player.position) : []
  }

  private take(id: number): boolean {
    const item = this.nearby.find((other) => other.id === id)
    if (!item || !this.backpack.hasRoom(item)) return false
    this.loot.take(item)
    this.onPickUp?.()
    this.backpack.add(item.kind, item.count)
    return true
  }

  get bag(): BagAccess {
    const { backpack } = this
    return {
      medkits: backpack.medkits, space: backpack.space, nearby: this.nearby,
      hasRoom: (item) => backpack.hasRoom(item),
      take: (id) => this.take(id),
      drop: (kind) => backpack.drop(kind),
    }
  }

  useMedkit() {
    if (this.phase === 'active') this.backpack.useMedkit()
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
    const { physics, scene, pool, damage, player, nav, playArea } = this.deps
    const others = this.squad.members.map(({ position }) => position)
    const spawn = pickBattlegroundSpawn(nav, physics, playArea * 0.95, others, [player.position])
    const bot = spawnRegisteredEnemy({ physics, scene, pool, damage }, spawn)
    bot.team = bot.id
    this.squad.add(bot)
    const { onDeath } = bot
    bot.onDeath = (dead) => {
      onDeath?.(dead)
      leaveBelongings(this.loot, nav, dead.position)
    }
  }

  dispose() {
    this.squad.clear()
    this.zone.dispose()
    this.loot.dispose()
  }
}
