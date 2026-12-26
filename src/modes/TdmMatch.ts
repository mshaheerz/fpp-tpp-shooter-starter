import { Vector3 } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { Player } from '../Player'
import type { CharacterPool } from '../ai/CharacterPool'
import type { NavGrid } from '../ai/NavGrid'
import type { DamageSystem } from '../ai/DamageSystem'
import type { EnemyEvents } from '../ai/Enemy'
import { EnemySquad } from '../ai/EnemySquad'
import { dlog } from '../debug/log'
import type { Match, OnlineNotice } from './session'
import { spawnRegisteredEnemy, isSpawnSafe } from '../setup/enemyLifecycle'

export type MatchPhase = 'waiting' | 'countdown' | 'active' | 'roundEnd' | 'matchEnd'

export interface TdmConfig {
  bots: number
  /** Rounds a team must win to take the match. */
  roundsToWin: number
}

export interface TdmState extends OnlineNotice {
  /** Soldiers on the player's side, in an online match. */
  allies?: { alive: number; total: number }
  mode: 'tdm'
  phase: MatchPhase
  round: number
  playerRoundWins: number
  botRoundWins: number
  roundsToWin: number
  botsAlive: number
  botsTotal: number
  /** Transient banner text (round result / countdown / match result). */
  banner: string
  /** Seconds left on the current countdown/round-end timer (for UI). */
  timer: number
}

export interface TdmDeps {
  physics: PhysicsSystem
  scene: Scene
  pool: CharacterPool
  player: Player
  damage: DamageSystem
  getNav: () => NavGrid
  getPlayerSpawn: () => Vector3
  enemyEvents: EnemyEvents
  /** Where the player looks from, which is someone else's place while watching them. */
  getViewpoint: () => Vector3
}

const COUNTDOWN_TIME = 3
const ROUND_END_TIME = 3.5

/**
 * Team Deathmatch orchestrator. Round-based, NO respawn within a round: when one
 * team is fully eliminated the round ends, everyone respawns, and the winning
 * team's round score ticks up. First to `roundsToWin` takes the match, then it
 * returns to the menu (signalled via `onMatchOver`).
 *
 *   - The player is team `blue` (1 member). Bots are team `red`.
 *   - Bots are spawned at random walkable nav points, kept apart from the player.
 *   - All AI/firing runs through the same DamageSystem the player's shots use.
 */
export class TdmMatch implements Match {
  private readonly damage: DamageSystem
  readonly squad: EnemySquad
  private cfg: TdmConfig

  phase: MatchPhase = 'countdown'
  round = 1
  playerRoundWins = 0
  botRoundWins = 0
  private timer = COUNTDOWN_TIME
  private banner = ''

  /** Fired when a round or the match moves on, e.g. for sounds. */
  onPhaseChange?: (phase: MatchPhase, playerWon: boolean) => void
  /** Fired when the match is fully decided; caller returns to the menu. */
  onMatchOver?: (playerWon: boolean) => void

  constructor(private deps: TdmDeps, cfg: TdmConfig) {
    this.cfg = cfg
    this.damage = deps.damage
    this.squad = new EnemySquad({ player: deps.player, damage: deps.damage, events: deps.enemyEvents, getViewpoint: deps.getViewpoint })
    // Player is already registered by main; ensure team is correct.
    deps.player.team = 'blue'
    this.startRound()
  }

  get state(): TdmState {
    return {
      mode: 'tdm',
      phase: this.phase,
      round: this.round,
      playerRoundWins: this.playerRoundWins,
      botRoundWins: this.botRoundWins,
      roundsToWin: this.cfg.roundsToWin,
      botsAlive: this.damage.aliveOnTeam('red'),
      botsTotal: this.squad.members.length,
      banner: this.banner,
      timer: Math.max(0, this.timer),
    }
  }

  /** Spawn bots + player for a fresh round and begin the countdown. */
  private startRound() {
    this.squad.clear()
    const nav = this.deps.getNav()
    const player = this.deps.player

    player.respawn(this.deps.getPlayerSpawn())

    // Spawn bots away from the player.
    for (let i = 0; i < this.cfg.bots; i++) {
      const spawn = this.pickBotSpawn(nav, player.position, this.squad.members.map((e) => e.position))
      const e = spawnRegisteredEnemy(
        {
          physics: this.deps.physics,
          scene: this.deps.scene,
          pool: this.deps.pool,
          damage: this.damage,
        },
        spawn,
      )
      // Without this, a round could stall with nobody finding each other.
      e.hunting = true
      this.squad.add(e)
    }

    this.phase = 'countdown'
    this.timer = COUNTDOWN_TIME
    this.banner = `Round ${this.round}`
  }

  private pickBotSpawn(nav: NavGrid, playerPos: Vector3, existingSpawns: Vector3[]): Vector3 {
    const physics = this.deps.physics
    const MIN_PLAYER_DIST = 12
    // On a large map nobody would find each other from farther away.
    const MAX_PLAYER_DIST = 90
    const MIN_SPAWN_DIST = 3
    const MAX_ATTEMPTS = 600

    for (let tries = 0; tries < MAX_ATTEMPTS; tries++) {
      const p = nav.randomWalkable()
      if (!p) continue
      // Must be a fair distance from the player
      const distance = p.distanceTo(playerPos)
      if (distance < MIN_PLAYER_DIST || distance > MAX_PLAYER_DIST) continue
      // Must not overlap existing spawns
      let tooClose = false
      for (const s of existingSpawns) {
        if (p.distanceTo(s) < MIN_SPAWN_DIST) { tooClose = true; break }
      }
      if (tooClose) continue
      // Must be on safe ground
      if (isSpawnSafe(physics, p)) {
        dlog(`[TDM] bot spawn: tries=${tries}, dist=${p.distanceTo(playerPos).toFixed(1)}m`)
        return p
      }
    }
    // Fallback: spread spawns around the player at angles
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2 + Math.random() * 0.3
      const r = 14 + Math.random() * 6
      const x = playerPos.x + Math.cos(angle) * r
      const z = playerPos.z + Math.sin(angle) * r
      const p = nav.nearestWalkable(new Vector3(x, playerPos.y, z), 10)
      if (p) {
        if (isSpawnSafe(physics, p)) return p
      }
    }
    // Emergency fallback — couldn't validate any point (e.g. physics not yet
    // queryable). Spread bots around a ring by index so they don't all stack on
    // one spot; raise them slightly so they settle onto the ground.
    const n = existingSpawns.length
    const angle = (n / Math.max(1, this.cfg.bots)) * Math.PI * 2
    const r = 14
    return new Vector3(Math.cos(angle) * r, 5, Math.sin(angle) * r)
  }

  update(dt: number) {
    this.squad.update(dt, this.deps.getNav(), this.phase === 'active')
    if (this.phase === 'active') {
      this.checkRoundEnd()
      return
    }

    this.timer -= dt
    if (this.timer > 0) return
    if (this.phase === 'countdown') {
      this.banner = ''
      this.setPhase('active')
    } else if (this.phase === 'roundEnd') {
      if (Math.max(this.playerRoundWins, this.botRoundWins) >= this.cfg.roundsToWin) {
        this.banner = this.playerWon ? 'You win the match' : 'You lost the match'
        this.timer = ROUND_END_TIME
        this.setPhase('matchEnd')
      } else {
        this.round++
        this.startRound()
      }
    } else {
      this.onMatchOver?.(this.playerWon)
    }
  }

  private get playerWon(): boolean {
    return this.playerRoundWins > this.botRoundWins
  }

  private setPhase(phase: MatchPhase) {
    this.phase = phase
    this.onPhaseChange?.(phase, phase === 'roundEnd' ? this.deps.player.alive : this.playerWon)
  }

  private checkRoundEnd() {
    const botsAlive = this.damage.aliveOnTeam('red')
    const playerAlive = this.deps.player.alive
    if (botsAlive > 0 && playerAlive) return

    // Round decided.
    if (!playerAlive) {
      this.botRoundWins++
      this.banner = 'Round lost'
    } else {
      this.playerRoundWins++
      this.banner = 'Round won'
    }
    this.timer = ROUND_END_TIME
    this.setPhase('roundEnd')
  }

  /** Tear the match down (leaving TDM / changing map). Removes enemies but
   *  leaves the player registered in the shared damage system. */
  dispose() {
    this.squad.clear()
  }
}
