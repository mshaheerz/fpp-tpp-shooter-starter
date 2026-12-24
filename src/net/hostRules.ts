import { Vector3 } from 'three'
import { ZONE_TEAM, type Combatant, type DamageSystem, type Team } from '../ai/DamageSystem'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import { pickBattlegroundSpawn } from '../modes/battlegroundBots'
import type { Loot } from '../modes/Loot'
import { SafeZone } from '../modes/SafeZone'
import type { PhysicsSystem } from '../PhysicsSystem'
import { isSpawnSafe } from '../setup/enemyLifecycle'
import type { BattlegroundScore, Score, TdmScore } from './messages'
import type { RoomSettings, Side } from './room'

/** How long to wait for those whose computer takes long to load the map. */
const WAIT_TIME = 45
const TDM_TIMES = { countdown: 4, roundEnd: 3.5, matchEnd: 5 }
const BATTLEGROUND_TIMES = { countdown: 5, over: 7 }
/** How far apart (m) two teams start. */
const TEAM_GAP = { min: 35, max: 90 }
const TEAM_SPREAD = 6
const SETTLE_HEIGHT = 0.5
/** Loot kept close to where people start. */
const RIFLE_REACH = 16

export interface Person {
  id: number
  side: Side
  /** Has loaded the map. */
  isReady: boolean
  combatant: Combatant
}

export interface BotSpawn {
  at: Vector3
  yaw: number
  /** A team of its own if left out. */
  team?: Team
}

/** What the rules need from the match. */
export interface Stage {
  readonly nav: NavGrid
  readonly physics: PhysicsSystem
  readonly damage: DamageSystem
  readonly playArea: number
  readonly people: () => Person[]
  readonly bots: () => readonly Combatant[]
  spawnPerson: (id: number, at: Vector3, yaw: number) => void
  /** Replaces those of the round before. */
  setBots: (bots: BotSpawn[]) => void
  /** The result has been shown. */
  finish: () => void
}

/** Runs a match on the host's computer. */
export interface HostRules {
  readonly score: Score
  readonly zone?: SafeZone
  /** Someone has loaded the map. */
  arrive: (id: number) => void
  update: (dt: number) => void
}

const yawTo = (from: Vector3, to: Vector3) => Math.atan2(from.x - to.x, from.z - to.z)
const everyoneIsReady = (people: Person[]) => people.every(({ isReady }) => isReady)

// ── Team deathmatch ─────────────────────────────────────────────────────────

/** Rounds with one life each; bots fill the places without a player. */
export class HostTdm implements HostRules {
  readonly score: TdmScore

  constructor(private stage: Stage, private settings: RoomSettings) {
    this.score = {
      mode: 'tdm', phase: 'waiting', timer: WAIT_TIME, round: 1, roundsToWin: settings.rounds,
      wins: { blue: 0, red: 0 }, winner: null,
    }
  }

  /** Those who come during a round watch until the next one. */
  arrive() {}

  update(dt: number) {
    const { score, stage } = this
    score.timer = Math.max(0, score.timer - dt)
    if (score.phase === 'waiting') {
      if (score.timer <= 0 || everyoneIsReady(stage.people())) this.startRound()
    } else if (score.phase === 'active') {
      this.checkRoundEnd()
    } else if (score.timer <= 0) {
      this.goOn()
    }
  }

  private startRound() {
    const { stage, score, settings } = this
    const people = stage.people()
    const [first, second] = pickTeamPlaces(stage)
    const swap = Math.random() < 0.5
    const bots: BotSpawn[] = []
    for (const side of ['blue', 'red'] as const) {
      const [middle, other] = (side === 'blue') === swap ? [first, second] : [second, first]
      const mates = people.filter((person) => person.side === side)
      const places = placesAround(stage, middle, Math.max(settings.teamSize, mates.length))
      mates.forEach(({ id, isReady }, i) => {
        if (isReady) stage.spawnPerson(id, places[i], yawTo(places[i], other))
      })
      for (const at of places.slice(mates.length)) bots.push({ at, yaw: yawTo(at, other) + Math.PI, team: side })
    }
    stage.setBots(bots)
    score.phase = 'countdown'
    score.timer = TDM_TIMES.countdown
    score.winner = null
  }

  private checkRoundEnd() {
    const { score, stage } = this
    const blue = stage.damage.aliveOnTeam('blue')
    const red = stage.damage.aliveOnTeam('red')
    if (blue > 0 && red > 0) return
    score.winner = blue > 0 ? 'blue' : red > 0 ? 'red' : null
    if (score.winner) score.wins[score.winner]++
    score.phase = 'roundEnd'
    score.timer = TDM_TIMES.roundEnd
  }

  private goOn() {
    const { score, stage } = this
    if (score.phase === 'countdown') {
      score.phase = 'active'
    } else if (score.phase === 'matchEnd') {
      stage.finish()
    } else if (Math.max(score.wins.blue, score.wins.red) >= score.roundsToWin) {
      score.phase = 'matchEnd'
      score.timer = TDM_TIMES.matchEnd
      score.winner = score.wins.blue > score.wins.red ? 'blue' : 'red'
    } else {
      score.round++
      this.startRound()
    }
  }
}

/** Two places for teams to start: neither on top of each other nor in plain view if that can be helped. */
function pickTeamPlaces({ nav, physics, playArea }: Stage): [Vector3, Vector3] {
  let best: [Vector3, Vector3] | null = null
  let bestScore = -Infinity
  for (let tries = 0; tries < 150; tries++) {
    const a = nav.randomWalkable()
    const b = nav.randomWalkable()
    if (!a || !b || !isSpawnSafe(physics, a) || !isSpawnSafe(physics, b)) continue
    const gap = distXZ(a, b)
    const off = Math.max(0, TEAM_GAP.min - gap) + Math.max(0, gap - TEAM_GAP.max)
    const edge = [a, b].some(({ x, z }) => Math.max(Math.abs(x), Math.abs(z)) > playArea * 0.92) ? 6 : 0
    const direction = b.clone().sub(a).normalize()
    const hidden = physics.raycastMap(a, direction, a.distanceTo(b) - 0.5) !== null
    const score = -off - edge + (hidden ? 12 : 0)
    if (score > bestScore) [best, bestScore] = [[a, b], score]
    if (hidden && off === 0 && edge === 0) break
  }
  const middle = nav.randomWalkable() ?? new Vector3(0, 1, 0)
  return best ?? [middle, nav.randomWalkable() ?? middle.clone()]
}

/** Free places for a team around its middle. */
function placesAround({ nav, physics }: Stage, middle: Vector3, count: number): Vector3[] {
  const places: Vector3[] = []
  const wanted = new Vector3()
  for (let i = 0; i < count; i++) {
    let place = middle
    for (let tries = 0; tries < 40; tries++) {
      const reach = TEAM_SPREAD * (0.4 + tries / 20)
      const angle = Math.random() * Math.PI * 2
      const near = nav.nearestWalkable(wanted.set(middle.x + Math.cos(angle) * reach, middle.y, middle.z + Math.sin(angle) * reach), 3)
      if (!near || !isSpawnSafe(physics, near) || places.some((other) => distXZ(other, near) < 1.6)) continue
      place = near
      break
    }
    places.push(place.clone())
  }
  for (const place of places) place.y += SETTLE_HEIGHT
  return places
}

// ── Battleground ────────────────────────────────────────────────────────────

/** One life, things to find, and a zone that shrinks until one team is left. */
export class HostBattleground implements HostRules {
  readonly score: BattlegroundScore
  private zoneClock = 0
  private readonly start = new Map<number, Vector3>()

  constructor(private stage: Stage, private settings: RoomSettings, readonly zone: SafeZone, private loot: Loot) {
    this.score = { mode: 'battleground', phase: 'waiting', timer: WAIT_TIME, alive: 0, teams: 1, places: {} }
    const places: Vector3[] = []
    for (let i = 0; i < settings.opponents; i++) {
      places.push(pickBattlegroundSpawn(stage.nav, stage.physics, stage.playArea * 0.95, places))
    }
    stage.setBots(places.map((at) => ({ at, yaw: Math.random() * Math.PI * 2 })))
  }

  arrive(id: number) {
    const { stage, loot } = this
    if (this.score.phase === 'over') return
    const at = this.pickStart()
    this.start.set(id, at)
    stage.spawnPerson(id, at, Math.random() * Math.PI * 2)
    // There is always a rifle to be found close by.
    loot.dropNear(stage.nav, at, RIFLE_REACH, 'rifle')
    loot.dropNear(stage.nav, at, RIFLE_REACH * 0.75, 'rifleAmmo')
  }

  private pickStart(): Vector3 {
    const { nav, physics, playArea, bots, people } = this.stage
    const mates = people().filter(({ id, combatant }) => this.start.has(id) && combatant.alive)
    if (this.settings.squad && mates.length > 0) {
      const { position } = mates[0].combatant
      return placesAround(this.stage, position.clone().setY(position.y - SETTLE_HEIGHT), 1)[0]
    }
    return pickBattlegroundSpawn(nav, physics, playArea * 0.8, bots().map(({ position }) => position), mates.map(({ combatant }) => combatant.position))
  }

  update(dt: number) {
    const { score, stage, zone } = this
    const people = stage.people()
    const everyone = [...people.map(({ combatant }) => combatant), ...stage.bots()]
    const alive = everyone.filter((someone) => someone.alive)
    score.alive = alive.length
    score.timer = Math.max(0, score.timer - dt)
    if (score.phase === 'waiting') {
      if (score.timer > 0 && !everyoneIsReady(people)) return
      score.phase = 'countdown'
      score.timer = BATTLEGROUND_TIMES.countdown
    } else if (score.phase === 'countdown') {
      if (score.timer <= 0) score.phase = 'active'
    } else if (score.phase === 'active') {
      zone.update(dt)
      this.hurtOutsideZone(dt, alive)
      this.place(people, new Set(everyone.filter((someone) => someone.alive).map(({ team }) => team)))
    } else if (score.timer <= 0) {
      stage.finish()
    }
    score.teams = Math.max(score.teams, new Set(everyone.map(({ team }) => team)).size)
  }

  private place(people: Person[], teams: Set<Team>) {
    const { score } = this
    for (const { id, isReady, combatant } of people) {
      if (isReady && !(id in score.places) && !teams.has(combatant.team)) score.places[id] = teams.size + 1
    }
    const isAnyoneLeft = people.some(({ combatant }) => teams.has(combatant.team))
    if (teams.size > 1 && isAnyoneLeft) return
    for (const { id, combatant } of people) if (teams.has(combatant.team)) score.places[id] = 1
    score.phase = 'over'
    score.timer = BATTLEGROUND_TIMES.over
  }

  private hurtOutsideZone(dt: number, alive: Combatant[]) {
    this.zoneClock += dt
    if (this.zoneClock < 1) return
    this.zoneClock -= 1
    for (const someone of alive) {
      if (SafeZone.outside(this.zone.current, someone.position) > 0) {
        this.stage.damage.applyDamage(someone, this.zone.damagePerSecond, ZONE_TEAM)
      }
    }
  }
}
