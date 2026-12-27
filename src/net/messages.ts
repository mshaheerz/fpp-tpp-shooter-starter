import { Vector3 } from 'three'
import type { Team } from '../ai/DamageSystem'
import type { EnemyPose } from '../ai/Enemy'
import type { Blow } from '../character/Ragdoll'
import type { ItemKind } from '../modes/Loot'
import type { ZoneState } from '../modes/SafeZone'
import type { PropPose } from '../Scene'
import type { CarState } from '../vehicle/Garage'
import type { VehiclePose } from '../vehicle/Vehicle'
import type { ConditionsId } from '../weather/conditions'
import type { WeaponId } from '../weapon/WeaponData'
import type { ThrowableId } from '../weapon/throwables'
import type { ScopeId } from '../weapon/scopes'
import type { LedgePose } from '../character/ThirdPersonCharacter'
import type { Side } from './room'

/**
 * What the computers in a match say to each other. The host's computer runs the
 * bots, the rules and everyone's health; the others tell it what they hit.
 *
 * People are called `p<id>` in here and bots by the id they have at the host.
 */

export type Vec = [x: number, y: number, z: number]

/** A person, 20 times a second. */
export interface PersonPose {
  /** Middle of the body, and velocity. */
  p: Vec
  v: Vec
  yaw: number
  pitch: number
  /** `POSE_FLAGS` */
  f: number
  /** From the middle down to the feet; less when crouching. */
  b: number
  w: WeaponId
  /** The scope on it. */
  s?: ScopeId
  /** How far they lean out: 1 is all the way to the right, -1 to the left. */
  lean?: number
  /** Lying down: where the head points, and the slope of the ground. */
  lie?: [yaw: number, slope: number]
  /** The clip the arms hold. */
  arms: string | null
  ledge?: LedgePose
  /** The car they drive. */
  car?: [id: number, pose: VehiclePose]
}
export const POSE_FLAGS = { grounded: 1, jumping: 2, crouching: 4, sliding: 8, aiming: 16, torch: 32 }

export interface TdmScore {
  mode: 'tdm'
  phase: 'waiting' | 'countdown' | 'active' | 'roundEnd' | 'matchEnd'
  timer: number
  round: number
  roundsToWin: number
  wins: Record<Side, number>
  /** Who won the round or, at the end, the match; null for a draw. */
  winner: Side | null
}

export interface BattlegroundScore {
  mode: 'battleground'
  phase: 'waiting' | 'countdown' | 'active' | 'over'
  timer: number
  alive: number
  /** Teams that took part; someone alone is a team too. */
  teams: number
  /** Where people came, once they are out or have won. */
  places: Record<number, number>
}

export type Score = TdmScore | BattlegroundScore

/** What the host simulates, 10 times a second. */
export interface World {
  bots: Array<[id: string, ...pose: EnemyPose]>
  /** Cars that move without a driver. */
  cars: Array<[id: number, pose: VehiclePose]>
  zone?: ZoneState
}

export interface BotState {
  id: string
  name: string
  team: Team
  hp: number
  pose: EnemyPose
}

export interface PersonState {
  id: number
  at: Vec
  yaw: number
  hp: number
  armor: number
}

/** Everything someone needs who has just loaded the map. */
export interface Init {
  t: 'init'
  conditions: ConditionsId
  cars: CarState[]
  drivers: Array<[carId: number, personId: number]>
  items: Array<[id: number, kind: ItemKind, floor: Vec, count: number]>
  broken: string[]
  bots: BotState[]
  people: PersonState[]
  score: Score
  zone?: ZoneState
}

/** What a hit does to the body if it kills: the push, and the place if there is one. `h` is a headshot. */
export type PackedBlow = { p: Vec; a?: Vec; h?: boolean }

export type GameMessage =
  // From everyone to everyone
  | { t: 'me'; at: number; pose: PersonPose }
  | { t: 'shot'; w: WeaponId; m: Vec; d: Vec; l: number }
  | { t: 'act'; clip: string; speed: number }
  /** The tank someone drives fires its cannon. */
  | { t: 'shell'; car: number; m: Vec; d: Vec }
  /** Someone threw a grenade, from `m` and as fast as `v`, `f` seconds before its time is up. */
  | { t: 'throw'; k: ThrowableId; m: Vec; v: Vec; f: number }
  // To the host
  | { t: 'ready' }
  | { t: 'hit'; who: string; n: number; head?: boolean; car?: boolean; blow?: PackedBlow }
  | { t: 'prop'; id: string; n: number; p: Vec; d: Vec }
  | { t: 'take'; id: number }
  | { t: 'drop'; kind: ItemKind; n: number }
  | { t: 'heal' }
  | { t: 'drive'; id: number }
  | { t: 'left'; id: number; pose: VehiclePose }
  | { t: 'worn'; id: number; n: number }
  // From the host
  | Init
  | { t: 'world'; at: number; world: World; score: Score; props: PropPose[] }
  | { t: 'bots'; bots: BotState[] }
  | { t: 'spawn'; person: PersonState }
  | { t: 'hurt'; who: string; n: number; hp: number; armor: number; team: Team; by?: string; head?: boolean; car?: boolean; blow?: PackedBlow }
  | { t: 'health'; id: number; hp: number; armor: number }
  | { t: 'botshot'; id: string; d: Vec; hit: boolean; at: string }
  | { t: 'botreload'; id: string; stage: 'start' | 'end' }
  | { t: 'broken'; id: string }
  | { t: 'item'; id: number; kind: ItemKind; floor: Vec; n: number }
  | { t: 'taken'; id: number; by: number }
  | { t: 'driven'; id: number; by: number }
  | { t: 'parked'; id: number; pose: VehiclePose }
  | { t: 'carhealth'; id: number; hp: number }
  | { t: 'boom'; id: number }

/** Millimetres are enough, and make messages much shorter. */
export const brief = (value: number) => Math.round(value * 1000) / 1000
export const pack = ({ x, y, z }: Pick<Vector3, 'x' | 'y' | 'z'>): Vec => [brief(x), brief(y), brief(z)]
export const packBlow = (blow: Blow | undefined): PackedBlow | undefined =>
  blow && { p: pack(blow.push), a: blow.at && pack(blow.at), h: blow.isHeadshot || undefined }
export const unpackBlow = (blow: PackedBlow | undefined): Blow | undefined =>
  blow && { push: new Vector3(...blow.p), at: blow.a && new Vector3(...blow.a), isHeadshot: blow.h }
export const packAll = <T extends number[]>(values: T) => values.map(brief) as T
