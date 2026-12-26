import { Vector3 } from 'three'
import type { CharacterPool } from '../ai/CharacterPool'
import type { Combatant, DamageEvent, DamageSystem, Team } from '../ai/DamageSystem'
import type { Enemy, EnemyEvents, EnemyPose } from '../ai/Enemy'
import { EnemySquad } from '../ai/EnemySquad'
import type { NavGrid } from '../ai/NavGrid'
import type { CameraRig } from '../Camera'
import { lerp, wrapAngle } from '../common/math'
import type { MapLayout } from '../maps/layoutTypes'
import { Backpack, MEDKIT_HEALTH } from '../modes/Backpack'
import { createBotGuide, leaveBelongings } from '../modes/battlegroundBots'
import type { BattlegroundState } from '../modes/BattlegroundMatch'
import { describeItem, ITEM_NAMES, Loot, type Item, type ItemKind } from '../modes/Loot'
import { SafeZone, type ZoneState } from '../modes/SafeZone'
import type { BagAccess, Match, OnlineNotice } from '../modes/session'
import type { TdmState } from '../modes/TdmMatch'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import { spawnRegisteredEnemy } from '../setup/enemyLifecycle'
import type { Explosions } from '../setup/explosions'
import type { Garage } from '../vehicle/Garage'
import type { Vehicle } from '../vehicle/Vehicle'
import { pickConditions, type Conditions } from '../weather/conditions'
import { WEAPONS, type WeaponStats } from '../weapon/WeaponData'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'
import { HostBattleground, HostTdm, type BotSpawn, type HostRules, type Person, type Stage } from './hostRules'
import { lerpVehicle } from './lerpVehicle'
import {
  brief, pack, packAll, POSE_FLAGS,
  type BattlegroundScore, type BotState, type GameMessage, type Init, type PersonPose, type PersonState, type Score, type TdmScore, type Vec, type World,
} from './messages'
import { RemotePlayer } from './RemotePlayer'
import type { Side } from './room'
import type { RoomClient } from './RoomClient'
import { clock, Timeline } from './Timeline'

const PERSON_INTERVAL = 1 / 20
const WORLD_INTERVAL = 1 / 10
/** Seconds that events wait to be sent together. */
const EVENT_INTERVAL = 1 / 30
/** Seconds behind that what the host simulates is shown. */
const WORLD_DELAY = 0.2
/** Seconds after dying until the view goes to someone else, and from one to the next. */
const WATCH_AFTER = 4
const WATCH_ON = 2
const WATCH_DISTANCE = { onFoot: 3.4, driving: 8 }
/** Seconds that a result is shown to those who then go on watching. */
const RESULT_TIME = 7
/** No weapon or car does more than this at once. */
const MAX_HIT = 400
/** Nobody drops more rounds than this at once. */
const MAX_ROUNDS = 100

export interface OnlineDeps {
  connection: RoomClient
  physics: PhysicsSystem
  scene: Scene
  pool: CharacterPool
  player: Player
  damage: DamageSystem
  logic: WeaponLogicSystem
  cam: CameraRig
  garage: Garage
  explosions: Explosions
  enemyEvents: EnemyEvents
  nav: NavGrid
  layout: MapLayout | null
  playArea: number
  playerSpawn: Vector3
  setConditions: (conditions: Conditions) => void
  /** Someone on another computer fired; the bullet flew `length` metres. */
  onShot: (shooter: RemotePlayer, weapon: WeaponStats, muzzle: Vector3, direction: Vector3, length: number) => void
  onStep: (who: RemotePlayer, speed: number) => void
  onPhaseChange: (hasBegun: boolean, playerWon: boolean) => void
  onPickUp: () => void
  /** Watch until the next round. */
  sitOut: () => void
}

/** Whom the player watches after dying. */
export interface Watched {
  name: string
  position: Vector3
  yaw: number
  distance: number
  body: Enemy['body']
}

/** Name and place of someone on the player's side, for the label above their head. */
export interface Mate {
  name: string
  position: Vector3
  top: number
  isHuman: boolean
}

export interface RosterEntry {
  name: string
  kills: number
  alive: boolean
  isAlly: boolean
  isYou: boolean
}

const vector = ([x, y, z]: Vec) => new Vector3(x, y, z)
const otherSide = (side: Side): Side => (side === 'blue' ? 'red' : 'blue')

/**
 * A match with people on other computers. Everyone moves their own soldier and
 * decides what their bullets hit. The host's computer runs all else: health,
 * bots, rules, cars without a driver, and which things break or are taken.
 */
export class OnlineMatch implements Match {
  readonly squad: EnemySquad
  readonly isHost: boolean
  private readonly people = new Map<number, RemotePlayer>()
  private readonly ready = new Set<number>()
  private readonly you: number
  private readonly settings
  private readonly kills = new Map<string, number>()
  private readonly drivers = new Map<number, number>()
  private readonly broken: string[] = []
  private readonly wornCars = new Set<Vehicle>()

  private score: Score | null = null
  private rules: HostRules | null = null
  private readonly zone: SafeZone | null = null
  private readonly loot: Loot | null = null
  private readonly backpack: Backpack | null = null
  private conditions!: Conditions
  private readonly worlds = new Timeline<{ bots: Map<string, EnemyPose>; cars: Map<number, World['cars'][number][1]>; zone?: ZoneState }>(WORLD_DELAY)

  private outbox: GameMessage[] = []
  private personTimer = 0
  private worldTimer = 0
  private eventTimer = 0

  private deadTime = 0
  private watching: Combatant | null = null
  private watchedDeadTime = 0
  private outTime = 0
  private onInit?: () => void

  constructor(private deps: OnlineDeps) {
    const { connection, physics, scene, player, damage, garage, nav, playArea, logic } = deps
    const room = connection.room!
    this.isHost = connection.isHost
    this.you = connection.you
    this.settings = room.settings

    for (const { id, name, soldier, side } of room.players) {
      if (id === this.you) player.team = this.teamOf(id, side)
      else this.people.set(id, new RemotePlayer({ physics, scene, damage, onStep: deps.onStep }, id, name, soldier, this.teamOf(id, side)))
    }

    const isBattleground = room.settings.mode === 'battleground'
    if (isBattleground) {
      this.zone = new SafeZone(nav, playArea)
      this.loot = new Loot()
      this.backpack = new Backpack(player, logic, () => this.healed(), (kind, count) => this.dropped(kind, count))
      scene.add(this.zone.object)
      scene.add(this.loot.object)
    }
    this.squad = new EnemySquad({ player, damage, events: this.isHost ? this.broadcastingEvents() : deps.enemyEvents }, {
      everyoneForThemselves: isBattleground,
      foes: isBattleground ? () => this.humans : () => [...this.humans, ...this.squad.members],
      viewer: () => this.watched?.position ?? player.position,
      guide: this.zone
        ? createBotGuide({ nav, zone: this.zone, everyone: () => this.everyone, isActive: () => this.score?.phase === 'active' })
        : undefined,
    })

    logic.onAction = (clip, speed) => this.send({ t: 'act', clip, speed })
    garage.link = {
      isHost: this.isHost,
      askToDrive: (id) => this.isHost ? this.letDrive(id, this.you) : this.send({ t: 'drive', id }),
      onLeft: (vehicle) => this.leftCar(vehicle),
      onWorn: (id, amount) => {
        if (!this.isHost) this.send({ t: 'worn', id, n: brief(amount) })
        else this.wornCars.add(garage.find(id)!)
      },
      onDestroyed: (id) => {
        this.drivers.delete(id)
        if (this.isHost) this.send({ t: 'boom', id })
      },
    }
    if (this.isHost) {
      damage.tell = (event) => this.tellDamage(event)
      scene.onPropBroken = (id) => {
        this.broken.push(id)
        this.send({ t: 'broken', id })
      }
    } else {
      scene.breaksProps = false
      damage.claim = ({ target, amount, headshot, byVehicle }) =>
        this.send({ t: 'hit', who: this.idOf(target), n: amount, head: headshot || undefined, car: byVehicle || undefined })
    }
  }

  /** Load the others' soldiers and take part; resolves once this computer shows the match. */
  async begin() {
    const { connection } = this.deps
    await Promise.all([...this.people.values()].map((person) => person.load()))
    if (this.isHost) {
      this.setUp()
      connection.listen((from, message) => this.receiveAsHost(from, message))
      return
    }
    const init = new Promise<void>((resolve) => { this.onInit = resolve })
    connection.listen((from, message) => this.receive(from, message))
    connection.send({ t: 'send', to: connection.room?.hostId, data: { t: 'ready' } satisfies GameMessage })
    await init
  }

  // ── Who is who ────────────────────────────────────────────────────────────

  private teamOf(id: number, side: Side): Team {
    if (this.settings.mode === 'tdm') return side
    return this.settings.squad ? 'squad' : `p${id}`
  }

  private get humans(): Combatant[] {
    return [this.deps.player, ...this.people.values()]
  }

  private get everyone(): Combatant[] {
    return [...this.humans, ...this.squad.members]
  }

  private idOf(someone: Combatant): string {
    return someone === this.deps.player ? `p${this.you}` : someone.id
  }

  private find(id: string): Combatant | undefined {
    return this.everyone.find((someone) => this.idOf(someone) === id)
  }

  /** Take away the soldiers of those who left. */
  private updateRoom() {
    const { players } = this.deps.connection.room ?? { players: [] }
    for (const [id, person] of this.people) {
      if (players.some((player) => player.id === id)) continue
      this.people.delete(id)
      this.ready.delete(id)
      person.dispose()
      if (this.watching === person) this.watching = null
      const car = [...this.drivers].find(([, driver]) => driver === id)
      const vehicle = car && this.deps.garage.find(car[0])
      if (this.isHost && vehicle) this.parkCar(vehicle.id, vehicle.pose)
    }
  }

  // ── Sending ───────────────────────────────────────────────────────────────

  /** Tell everyone else, together with what else happens in the same moment. */
  private send(message: GameMessage) {
    this.outbox.push(message)
  }

  private flush() {
    this.eventTimer = EVENT_INTERVAL
    for (const vehicle of this.wornCars) this.outbox.push({ t: 'carhealth', id: vehicle.id, hp: brief(vehicle.health) })
    this.wornCars.clear()
    if (this.outbox.length === 0) return
    this.deps.connection.send({ t: 'send', data: this.outbox })
    this.outbox = []
  }

  private sendLossy(message: GameMessage) {
    // What happened before should also arrive before.
    this.flush()
    this.deps.connection.send({ t: 'send', lossy: true, data: message })
  }

  private updateNetwork(dt: number) {
    this.eventTimer -= dt
    this.personTimer -= dt
    this.worldTimer -= dt
    if (this.personTimer <= 0) {
      this.personTimer = PERSON_INTERVAL
      this.sendLossy({ t: 'me', at: clock(), pose: this.ownPose() })
    }
    if (this.isHost && this.worldTimer <= 0) {
      this.worldTimer = WORLD_INTERVAL
      this.sendLossy({ t: 'world', at: clock(), world: this.world(), score: this.score!, props: this.deps.scene.movedProps().map(([id, ...pose]) => [id, ...packAll(pose)]) })
    }
    if (this.eventTimer <= 0) this.flush()
  }

  private ownPose(): PersonPose {
    const { player, cam, logic, garage } = this.deps
    const { mode } = player
    const flags = (player.grounded ? POSE_FLAGS.grounded : 0) | (player.jumping ? POSE_FLAGS.jumping : 0) | (player.crouching ? POSE_FLAGS.crouching : 0)
      | (player.slide.active ? POSE_FLAGS.sliding : 0) | (logic.isAiming ? POSE_FLAGS.aiming : 0)
    return {
      p: pack(player.position), v: pack(player.velocity), yaw: brief(cam.yaw), pitch: brief(cam.pitch),
      f: flags, b: brief(player.capsuleBottomOffset), w: logic.current, s: logic.scopes.on(logic.current) ?? undefined, arms: logic.armPose,
      lean: brief(player.lean) || undefined,
      lie: player.prone.active ? [brief(player.prone.yaw), brief(player.prone.slope)] : undefined,
      ledge: mode === 'hanging' || mode === 'climbing'
        ? { mode, yaw: player.ledgeYaw, shimmy: player.ledgeShimmyDir, time: player.ledgeTimer } : undefined,
      car: garage.driving ? [garage.driving.id, packAll(garage.driving.pose)] : undefined,
    }
  }

  private world(): World {
    return {
      bots: this.squad.members.filter(({ alive }) => alive).map((bot) => [bot.id, ...packAll(bot.pose)]),
      cars: this.deps.garage.cars.filter((car) => car !== this.deps.garage.driving && !car.isAsleep).map((car) => [car.id, packAll(car.pose)]),
      zone: this.zone?.state,
    }
  }

  // ── What the player does ──────────────────────────────────────────────────

  /** The player fired. */
  shot(stats: WeaponStats, muzzle: Vector3, direction: Vector3, length: number) {
    this.send({ t: 'shot', w: stats.id, m: pack(muzzle), d: pack(direction), l: brief(length) })
  }

  propHit(id: string, amount: number, point: Vector3, direction: Vector3) {
    if (!this.isHost) this.send({ t: 'prop', id, n: amount, p: pack(point), d: pack(direction) })
  }

  pickUp(): boolean {
    const item = this.nearby[0]
    if (!item) return false
    this.take(item.id)
    return true
  }

  private get nearby(): Item[] {
    const { player } = this.deps
    return player.alive && this.score?.phase !== 'over' ? this.loot?.around(player.position) ?? [] : []
  }

  private take(id: number): boolean {
    const item = this.nearby.find((other) => other.id === id)
    if (!item || !this.backpack?.hasRoom(item)) return false
    if (this.isHost) {
      this.giveItem(item.id, this.you)
    } else {
      this.deps.onPickUp()
      this.send({ t: 'take', id: item.id })
    }
    return true
  }

  /** Something from the player's bag goes to the ground; the host puts it there. */
  private dropped(kind: ItemKind, count: number) {
    if (this.isHost) this.layDown(kind, count, this.deps.player.position)
    else this.send({ t: 'drop', kind, n: count })
  }

  private layDown(kind: ItemKind, count: number, near: Vector3) {
    this.loot?.dropNear(this.deps.nav, near, 1.2, kind, count)
  }

  get bag(): BagAccess | undefined {
    const { backpack } = this
    return backpack ? {
      medkits: backpack.medkits, space: backpack.space, nearby: this.nearby,
      hasRoom: (item) => backpack.hasRoom(item),
      take: (id) => this.take(id),
      drop: (kind) => backpack.drop(kind),
    } : undefined
  }

  useMedkit() {
    if (this.score?.phase === 'active') this.backpack?.useMedkit()
  }

  private healed() {
    const { player } = this.deps
    if (this.isHost) player.hp = Math.min(player.maxHp, player.hp + MEDKIT_HEALTH)
    else this.send({ t: 'heal' })
  }

  // ── Cars ──────────────────────────────────────────────────────────────────

  /** At the host: `by` gets the car if it is free. */
  private letDrive(id: number, by: number) {
    const vehicle = this.deps.garage.find(id)
    const driver = by === this.you ? this.deps.player : this.people.get(by)
    if (!vehicle || !driver?.alive || this.drivers.has(id) || [...this.drivers.values()].includes(by)) return
    this.send({ t: 'driven', id, by })
    this.setDriver(id, by)
  }

  private setDriver(id: number, by: number) {
    const { garage, player } = this.deps
    const vehicle = garage.find(id)
    if (!vehicle) return
    this.drivers.set(id, by)
    if (by !== this.you) {
      vehicle.follow(vehicle.pose)
      garage.setTaken(vehicle, true)
    } else if (player.alive && player.mode === 'normal' && !garage.driving) {
      garage.board(vehicle)
    } else {
      this.leftCar(vehicle)
    }
  }

  /** The player got out. */
  private leftCar(vehicle: Vehicle) {
    const pose = packAll(vehicle.pose)
    if (this.isHost) {
      this.drivers.delete(vehicle.id)
      this.send({ t: 'parked', id: vehicle.id, pose })
    } else {
      this.send({ t: 'left', id: vehicle.id, pose })
      vehicle.follow(pose)
    }
  }

  /** At the host: a car goes on without a driver. */
  private parkCar(id: number, pose: Vehicle['pose']) {
    const vehicle = this.deps.garage.find(id)
    this.drivers.delete(id)
    if (!vehicle) return
    vehicle.release(pose)
    this.deps.garage.setTaken(vehicle, false)
    this.send({ t: 'parked', id, pose })
  }

  private followDrivers() {
    for (const [id, person] of this.people) {
      if (!person.car || this.drivers.get(person.car[0]) !== id) continue
      this.deps.garage.find(person.car[0])?.follow(person.car[1])
    }
  }

  // ── At the host ───────────────────────────────────────────────────────────

  private setUp() {
    const { garage, nav, layout, playArea, playerSpawn, setConditions, physics, damage, player, cam } = this.deps
    this.conditions = pickConditions(this.settings.conditions)
    setConditions(this.conditions)
    player.respawn(playerSpawn)
    this.loot?.scatter(nav, layout)
    if (this.loot) this.loot.onDrop = ({ id, kind, position, count }) => this.send({ t: 'item', id, kind, floor: pack(position), n: count })

    const stage: Stage = {
      nav, physics, damage, playArea,
      people: () => this.persons,
      bots: () => this.squad.members,
      spawnPerson: (id, at, yaw) => this.spawnPerson(id, at, yaw),
      setBots: (bots) => this.setBots(bots),
      finish: () => this.deps.connection.send({ t: 'stop' }),
    }
    this.rules = this.zone && this.loot
      ? new HostBattleground(stage, this.settings, this.zone, this.loot)
      : new HostTdm(stage, this.settings)
    this.score = this.rules.score
    for (const person of this.people.values()) {
      person.shelter = (amount) => {
        const vehicle = person.car && garage.find(person.car[0])
        if (!vehicle) return 0
        garage.wear(vehicle, amount / 2)
        return amount / 2
      }
    }
    this.ready.add(this.you)
    this.rules.arrive(this.you)
    garage.fill(nav, layout, playArea, player.position)
    cam.pitch = 0
  }

  private get persons(): Person[] {
    const { players } = this.deps.connection.room ?? { players: [] }
    return players.flatMap(({ id, side }) => {
      const combatant = id === this.you ? this.deps.player : this.people.get(id)
      return combatant ? [{ id, side, combatant, isReady: this.ready.has(id) }] : []
    })
  }

  private spawnPerson(id: number, at: Vector3, yaw: number) {
    const person: PersonState = { id, at: pack(at), yaw: brief(yaw), hp: 100, armor: 0 }
    this.send({ t: 'spawn', person })
    this.placePerson(person)
  }

  private setBots(bots: BotSpawn[]) {
    this.squad.clear()
    for (const { at, yaw, team } of bots) {
      const { physics, scene, pool, damage, nav } = this.deps
      const bot = spawnRegisteredEnemy({ physics, scene, pool, damage }, at)
      bot.team = team ?? bot.id
      // Without this, a round could stall with nobody finding each other.
      bot.hunting = team !== undefined
      bot.face(yaw)
      this.squad.add(bot)
      const { onDeath } = bot
      bot.onDeath = (dead) => {
        onDeath?.(dead)
        if (this.loot) leaveBelongings(this.loot, nav, dead.position)
        // Those that fell off the map were not hurt by anyone.
        if (dead.hp > 0) this.send({ t: 'hurt', who: dead.id, n: 0, hp: 0, armor: 0, team: '' })
      }
    }
    this.send({ t: 'bots', bots: this.botStates })
  }

  private get botStates(): BotState[] {
    return this.squad.members.filter(({ alive }) => alive).map((bot) => ({ id: bot.id, name: bot.name, team: bot.team, hp: bot.hp, pose: packAll(bot.pose) }))
  }

  private describe(): Init {
    const { garage, player, cam } = this.deps
    const people: PersonState[] = [...this.people.values()].filter(({ alive }) => alive)
      .map(({ playerId, position, yaw, hp, armor }) => ({ id: playerId, at: pack(position), yaw, hp, armor }))
    if (player.alive) people.push({ id: this.you, at: pack(player.position), yaw: cam.yaw, hp: player.hp, armor: player.armor })
    return {
      t: 'init', conditions: this.conditions.id, people, broken: this.broken, bots: this.botStates, score: this.score!, zone: this.zone?.state,
      cars: garage.state,
      items: (this.loot?.all ?? []).map(({ id, kind, position, count }) => [id, kind, pack(position), count]),
      drivers: [...this.drivers],
    }
  }

  private giveItem(id: number, by: number) {
    const item = this.loot?.find(id)
    const who = by === this.you ? this.deps.player : this.people.get(by)
    if (!item || !who?.alive) return
    const { kind } = item
    this.send({ t: 'taken', id, by })
    this.takeItem(id, by)
    const person = this.people.get(by)
    if (person && kind === 'vest') person.give(this.deps.player.maxArmor)
  }

  private tellDamage({ target, amount, fromTeam, source, headshot, byVehicle, killed }: DamageEvent) {
    const { player } = this.deps
    const armor = target === player ? player.armor : target instanceof RemotePlayer ? target.armor : 0
    this.send({
      t: 'hurt', who: this.idOf(target), n: brief(amount), hp: brief(target.hp), armor: brief(armor), team: fromTeam,
      by: source && this.idOf(source), head: headshot || undefined, car: byVehicle || undefined,
    })
    this.countKill(target, source, killed)
    if (killed && target.isHuman && this.loot) leaveBelongings(this.loot, this.deps.nav, target.position)
  }

  /** The bots' events, passed on to everyone. */
  private broadcastingEvents(): EnemyEvents {
    const { enemyEvents } = this.deps
    return {
      ...enemyEvents,
      onFire: (muzzle, direction, hit, target, shooter) => {
        enemyEvents.onFire(muzzle, direction, hit, target, shooter)
        this.send({ t: 'botshot', id: shooter.id, d: pack(direction), hit, at: this.idOf(target) })
      },
      onReload: (position, stage, enemy) => {
        enemyEvents.onReload(position, stage, enemy)
        this.send({ t: 'botreload', id: enemy.id, stage })
      },
    }
  }

  private receiveAsHost(from: number, message: GameMessage) {
    const person = this.people.get(from)
    if (!person) return
    const { damage, garage, scene, explosions, connection } = this.deps
    switch (message.t) {
      case 'ready':
        this.flush()
        this.ready.add(from)
        connection.send({ t: 'send', to: from, data: this.describe() })
        this.rules!.arrive(from)
        return
      case 'hit': {
        const target = this.find(message.who)
        if (!target || !person.alive || !(message.n > 0)) return
        damage.hurt({ target, amount: Math.min(MAX_HIT, message.n), fromTeam: person.team, source: person, headshot: message.head, byVehicle: message.car })
        return
      }
      case 'prop': {
        if (!person.alive || !(message.n > 0)) return
        const { kind, destroyed, center } = scene.hitProp(message.id, Math.min(MAX_HIT, message.n), vector(message.p), vector(message.d))
        if (kind === 'barrel' && destroyed && center) explosions.trigger(center, person)
        return
      }
      case 'take':
        return this.giveItem(message.id, from)
      case 'drop':
        if (!person.alive || !(message.kind in ITEM_NAMES) || !(message.n >= 0)) return
        return this.layDown(message.kind, Math.min(MAX_ROUNDS, Math.floor(message.n)), person.position)
      case 'heal':
        if (!person.alive) return
        person.setHealth(Math.min(person.maxHp, person.hp + MEDKIT_HEALTH), person.armor)
        this.send({ t: 'health', id: from, hp: person.hp, armor: person.armor })
        return
      case 'drive':
        return this.letDrive(message.id, from)
      case 'left':
        if (this.drivers.get(message.id) === from) this.parkCar(message.id, message.pose)
        return
      case 'worn': {
        const vehicle = garage.find(message.id)
        if (!vehicle || !(message.n > 0)) return
        vehicle.wornBy = person
        garage.wear(vehicle, Math.min(MAX_HIT, message.n))
        return
      }
      case 'shot':
        this.receive(from, message)
        this.squad.hearGunshot(vector(message.m), vector(message.d), message.l, person)
        return
      case 'me':
      case 'act':
        this.receive(from, message)
    }
  }

  // ── On every computer ─────────────────────────────────────────────────────

  private receive(from: number, message: GameMessage) {
    const person = this.people.get(from)
    switch (message.t) {
      case 'me':
        return person?.receive(message.at, message.pose)
      case 'act':
        return person?.act(message.clip, message.speed)
      case 'shot': {
        if (!person || !WEAPONS[message.w]) return
        this.deps.onShot(person, WEAPONS[message.w], vector(message.m), vector(message.d), message.l)
        return
      }
    }
    // The rest is for the host to say.
    if (this.isHost || from !== this.deps.connection.room?.hostId) return
    if (message.t !== 'init' && !this.score) return
    this.follow(message)
  }

  private follow(message: GameMessage) {
    const { garage, scene, explosions, player, enemyEvents } = this.deps
    switch (message.t) {
      case 'init':
        return this.apply(message)
      case 'world': {
        const { world, score, at, props } = message
        this.worlds.add(at, {
          bots: new Map(world.bots.map(([id, ...pose]) => [id, pose])),
          cars: new Map(world.cars),
          zone: world.zone,
        })
        this.setScore(score)
        scene.placeProps(props)
        return
      }
      case 'bots':
        return this.copyBots(message.bots)
      case 'spawn':
        return this.placePerson(message.person)
      case 'hurt':
        return this.applyHurt(message)
      case 'health':
        if (message.id === this.you) player.hp = message.hp
        else this.people.get(message.id)?.setHealth(message.hp, message.armor)
        return
      case 'botshot': {
        const bot = this.bot(message.id)
        const target = this.find(message.at)
        if (!bot || !target) return
        bot.showShot()
        enemyEvents.onFire(bot.muzzle.getWorldPosition(new Vector3()), vector(message.d), message.hit, target, bot)
        return
      }
      case 'botreload': {
        const bot = this.bot(message.id)
        if (!bot) return
        if (message.stage === 'start') bot.showReload()
        enemyEvents.onReload(bot.position, message.stage, bot)
        return
      }
      case 'broken': {
        const { kind, center } = scene.breakProp(message.id)
        if (kind === 'barrel' && center) explosions.trigger(center)
        return
      }
      case 'item':
        return this.loot?.drop(message.kind, vector(message.floor), message.n, message.id)
      case 'taken':
        return this.takeItem(message.id, message.by)
      case 'driven':
        return this.setDriver(message.id, message.by)
      case 'parked': {
        this.drivers.delete(message.id)
        const vehicle = garage.find(message.id)
        if (!vehicle) return
        vehicle.follow(message.pose)
        garage.setTaken(vehicle, false)
        return
      }
      case 'carhealth': {
        const vehicle = garage.find(message.id)
        if (vehicle) vehicle.health = message.hp
        return
      }
      case 'boom':
        garage.blowUp(message.id)
    }
  }

  private apply(init: Init) {
    const { scene, garage, setConditions, sitOut } = this.deps
    this.conditions = pickConditions(init.conditions)
    setConditions(this.conditions)
    for (const id of init.broken) scene.breakProp(id)
    for (const [id, kind, floor, count] of init.items) this.loot?.drop(kind, vector(floor), count, id)
    garage.copy(init.cars)
    for (const [id, by] of init.drivers) this.setDriver(id, by)
    this.copyBots(init.bots)
    if (init.zone) this.zone?.follow(init.zone)
    for (const person of init.people) this.placePerson(person)
    this.score = init.score
    if (!init.people.some(({ id }) => id === this.you)) {
      sitOut()
      this.deadTime = WATCH_AFTER
    }
    this.onInit?.()
  }

  private bot(id: string): Enemy | undefined {
    return this.squad.members.find((bot) => bot.id === id)
  }

  private copyBots(bots: BotState[]) {
    const { physics, scene, pool, damage } = this.deps
    this.squad.clear()
    this.worlds.clear()
    for (const { id, name, team, hp, pose } of bots) {
      const at = new Vector3(pose[0], pose[1], pose[2])
      const bot = spawnRegisteredEnemy({ physics, scene, pool, damage }, at, 0, { team, identity: { id, name } })
      bot.hp = hp
      bot.follow(pose)
      this.squad.add(bot)
    }
  }

  private placePerson({ id, at, yaw, hp, armor }: PersonState) {
    const { player, cam } = this.deps
    if (id !== this.you) {
      this.people.get(id)?.spawn(vector(at), yaw, hp, armor)
      return
    }
    this.deadTime = 0
    this.watching = null
    player.respawn(vector(at))
    cam.yaw = yaw
    cam.pitch = 0
    this.backpack?.empty()
  }

  private applyHurt({ who, n, hp, armor, team, by, head, car }: Extract<GameMessage, { t: 'hurt' }>) {
    const { player, damage } = this.deps
    const target = this.find(who)
    const source = by ? this.find(by) : undefined
    if (!target?.alive) return
    if (target === player) player.suffer(n, hp, armor, team, source)
    else if (target instanceof RemotePlayer) target.setHealth(hp, armor)
    else this.bot(who)?.setHealth(hp)
    if (n === 0) return
    const killed = hp <= 0
    this.countKill(target, source, killed)
    damage.report({ target, amount: n, fromTeam: team, source, killed, headshot: head, byVehicle: car })
  }

  private countKill(target: Combatant, source: Combatant | undefined, killed: boolean) {
    if (!killed || !source || source === target) return
    const id = this.idOf(source)
    this.kills.set(id, (this.kills.get(id) ?? 0) + 1)
  }

  private takeItem(id: number, by: number) {
    const item = this.loot?.find(id)
    if (!item) return
    this.loot!.take(item)
    if (by !== this.you) return
    // At the host there was no asking first.
    if (this.isHost) this.deps.onPickUp()
    this.backpack?.add(item.kind, item.count)
  }

  /** Show what the host simulates. */
  private showWorld() {
    const sample = this.worlds.sample()
    if (!sample) return
    const { from, to, t } = sample
    for (const bot of this.squad.members) {
      const a = from.bots.get(bot.id)
      const b = to.bots.get(bot.id) ?? a
      if (a && b) bot.follow(lerpBot(a, b, t))
    }
    for (const [id, pose] of from.cars) {
      const vehicle = this.deps.garage.find(id)
      if (!vehicle || this.drivers.has(id)) continue
      vehicle.follow(lerpVehicle(pose, to.cars.get(id) ?? pose, t))
    }
    if (from.zone && to.zone) this.zone?.follow(lerpZone(from.zone, to.zone, t))
  }

  // ── Every step ────────────────────────────────────────────────────────────

  update(dt: number) {
    const { damage, nav, player } = this.deps
    if (!this.score) return
    this.updateRoom()
    for (const person of this.people.values()) person.step(dt)
    this.followDrivers()
    if (this.rules) {
      const { phase } = this.score
      damage.isPaused = phase !== 'active'
      this.squad.update(dt, nav, phase === 'active')
      this.rules.update(dt)
      this.noticeScore()
    } else {
      this.showWorld()
      this.squad.updateFollowers(dt)
      this.score.timer = Math.max(0, this.score.timer - dt)
    }
    this.backpack?.update(dt)
    this.deadTime = player.alive ? 0 : this.deadTime + dt
    this.outTime = this.place === null ? 0 : this.outTime + dt
    this.updateWatching(dt)
    this.updateNetwork(dt)
  }

  animate(dt: number) {
    for (const person of this.people.values()) person.animate(dt)
    this.zone?.animate(dt)
    this.loot?.animate(dt, this.watched?.position ?? this.deps.player.position)
  }

  // ── Score ─────────────────────────────────────────────────────────────────

  private seenPhase: Score['phase'] | null = null
  private seenPlace: number | null = null

  private setScore(score: Score) {
    this.score = score
    this.noticeScore()
  }

  /** Sounds for what changed. */
  private noticeScore() {
    const { score, place } = this
    const { onPhaseChange } = this.deps
    if (!score) return
    if (score.phase !== this.seenPhase) {
      if (score.phase === 'active' && this.seenPhase) onPhaseChange(true, false)
      else if (score.phase === 'roundEnd' || score.phase === 'matchEnd') onPhaseChange(false, score.winner === this.mySide)
      this.seenPhase = score.phase
    }
    if (place !== this.seenPlace) {
      this.seenPlace = place
      this.backpack?.stopHealing()
      if (place !== null) onPhaseChange(false, place === 1)
    }
  }

  private get mySide(): Side {
    return this.deps.connection.me?.side ?? 'blue'
  }

  /** Where the player came in a battleground, once that is known. */
  private get place(): number | null {
    return this.score?.mode === 'battleground' ? this.score.places[this.you] ?? null : null
  }

  get ownKills(): number {
    return this.kills.get(`p${this.you}`) ?? 0
  }

  get state(): TdmState | BattlegroundState {
    const { score } = this
    if (score?.mode === 'battleground') return this.battlegroundState(score)
    return this.tdmState(score ?? { mode: 'tdm', phase: 'waiting', timer: 0, round: 1, roundsToWin: 1, wins: { blue: 0, red: 0 }, winner: null })
  }

  private tdmState(score: TdmScore): TdmState {
    const mine = this.mySide
    const count = (team: Team) => {
      const members = this.everyone.filter((someone) => someone.team === team)
      return { alive: members.filter(({ alive }) => alive).length, total: members.length }
    }
    const foes = count(otherSide(mine))
    return {
      mode: 'tdm', phase: score.phase, round: score.round, roundsToWin: score.roundsToWin,
      playerRoundWins: score.wins[mine], botRoundWins: score.wins[otherSide(mine)],
      botsAlive: foes.alive, botsTotal: foes.total, allies: count(mine),
      banner: '', timer: score.timer, notice: this.tdmNotice(score),
    }
  }

  private tdmNotice({ phase, timer, round, roundsToWin, wins, winner }: TdmScore): OnlineNotice['notice'] {
    const mine = this.mySide
    const detail = `Your team ${wins[mine]}, others ${wins[otherSide(mine)]}`
    if (phase === 'waiting') return { title: 'Get ready', detail: 'Waiting for the other players', tone: 'neutral' }
    if (phase === 'countdown') return { title: `Round ${round}`, detail: `Starts in ${Math.max(1, Math.ceil(timer))}. First to ${roundsToWin} wins`, tone: 'neutral' }
    if (phase === 'active') return null
    if (!winner) return { title: 'Nobody won the round', detail, tone: 'neutral' }
    const won = winner === mine
    if (phase === 'roundEnd') return { title: won ? 'Round won' : 'Round lost', detail, tone: won ? 'good' : 'bad' }
    return { title: won ? 'Your team wins the match' : 'Your team lost the match', detail, tone: won ? 'good' : 'bad' }
  }

  private battlegroundState(score: BattlegroundScore): BattlegroundState {
    const { zone } = this
    const item = this.nearby[0] ?? null
    return {
      mode: 'battleground', phase: score.phase === 'waiting' ? 'active' : score.phase,
      alive: score.alive, total: score.teams, place: this.place, timer: score.timer,
      zone: { shrinking: zone!.isShrinking, closed: zone!.isClosed, timer: Math.max(0, zone!.timer), current: zone!.current, next: zone!.next },
      prompt: item && describeItem(item), isBagFull: item !== null && !this.backpack!.hasRoom(item), medkits: this.backpack!.medkits, healing: this.backpack!.healing,
      notice: this.battlegroundNotice(score),
    }
  }

  private battlegroundNotice({ phase, timer, teams }: BattlegroundScore): OnlineNotice['notice'] {
    const { place, ownKills } = this
    if (phase === 'waiting') return { title: 'Get ready', detail: 'Waiting for the other players', tone: 'neutral' }
    if (phase === 'countdown') return { title: 'Battleground', detail: `Starts in ${Math.max(1, Math.ceil(timer))}`, tone: 'neutral' }
    if (place === null || (phase !== 'over' && this.outTime > RESULT_TIME)) return null
    const detail = `${ownKills} ${ownKills === 1 ? 'kill' : 'kills'}`
    if (place === 1) return { title: this.settings.squad ? 'Your squad won' : 'You won', detail, tone: 'good' }
    return { title: `Number ${place} of ${teams}`, detail, tone: 'bad' }
  }

  // ── What the player sees of the others ────────────────────────────────────

  /** Who to look at while out, or null for the player's own view. */
  get watched(): Watched | null {
    const { watching } = this
    if (!watching) return null
    if (watching instanceof RemotePlayer) {
      const vehicle = watching.car && this.deps.garage.find(watching.car[0])
      return {
        name: watching.name, position: watching.position, yaw: vehicle ? vehicle.cameraYaw : watching.yaw,
        distance: vehicle ? WATCH_DISTANCE.driving : WATCH_DISTANCE.onFoot, body: vehicle ? vehicle.body : watching.body,
      }
    }
    const bot = watching as Enemy
    return { name: bot.name, position: bot.rig.object.position, yaw: bot.facing, distance: WATCH_DISTANCE.onFoot, body: bot.body }
  }

  private updateWatching(dt: number) {
    if (this.deadTime < WATCH_AFTER) {
      this.watching = null
      return
    }
    const { watching } = this
    this.watchedDeadTime = watching && !watching.alive ? this.watchedDeadTime + dt : 0
    if (watching && this.watchedDeadTime < WATCH_ON && (watching.isHuman || this.squad.members.includes(watching as Enemy))) return
    const alive = this.everyone.filter((someone) => someone.alive)
    const rank = (someone: Combatant) => (someone.team === this.deps.player.team ? 0 : 2) + (someone.isHuman ? 0 : 1)
    this.watching = alive.sort((a, b) => rank(a) - rank(b))[0] ?? watching
  }

  /** Everyone but the player, for cars to run into. */
  get others(): Combatant[] {
    return [...this.people.values(), ...this.squad.members]
  }

  get mates(): Mate[] {
    const { player } = this.deps
    return this.everyone.filter((someone) => someone !== player && someone.alive && someone.team === player.team && someone !== this.watching)
      .map((someone) => ({
        name: someone.name, top: someone.bodyTop, isHuman: someone.isHuman === true,
        position: someone instanceof RemotePlayer ? someone.position : (someone as Enemy).position,
      }))
  }

  get roster(): RosterEntry[] {
    const { player } = this.deps
    return this.everyone
      .filter((someone) => someone.isHuman || this.settings.mode === 'tdm')
      .map((someone) => ({
        name: someone.name, kills: this.kills.get(this.idOf(someone)) ?? 0, alive: someone.alive,
        isAlly: someone.team === player.team, isYou: someone === player,
      }))
      .sort((a, b) => Number(b.isAlly) - Number(a.isAlly) || b.kills - a.kills)
  }

  dispose() {
    const { connection, scene, damage, garage, player, logic } = this.deps
    connection.listen(null)
    this.squad.clear()
    for (const person of this.people.values()) person.dispose()
    this.people.clear()
    this.zone?.dispose()
    this.loot?.dispose()
    damage.claim = damage.tell = null
    damage.isPaused = false
    scene.breaksProps = true
    scene.onPropBroken = undefined
    garage.link = null
    logic.onAction = undefined
    player.team = 'blue'
  }
}

function lerpBot(from: EnemyPose, to: EnemyPose, t: number): EnemyPose {
  // A bot that moved this far at once was put somewhere else.
  if (Math.hypot(to[0] - from[0], to[2] - from[2]) > 5) return to
  const pose = from.map((value, i) => lerp(value, to[i], t)) as EnemyPose
  pose[3] = from[3] + wrapAngle(to[3] - from[3]) * t
  pose[6] = t < 0.5 ? from[6] : to[6]
  return pose
}

function lerpZone(from: ZoneState, to: ZoneState, t: number): ZoneState {
  const current = from.current.map((value, i) => lerp(value, to.current[i], t)) as ZoneState['current']
  return { ...(t < 0.5 ? from : to), current }
}
