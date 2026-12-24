import type { ConditionsChoice } from '../weather/conditions'

/** What the game and the room server say to each other. Used by both, so it imports only types. */

export type OnlineMode = 'tdm' | 'battleground'
export type Side = 'blue' | 'red'

export const ROOM_SIZE = 10
export const NAME_LENGTH = 14
/** Where the room server listens, next to the game's own files. */
export const ROOMS_PATH = '/rooms'

export interface RoomSettings {
  mode: OnlineMode
  mapId: string
  conditions: ConditionsChoice
  /** Team deathmatch: soldiers on each side; bots fill the places without a player. */
  teamSize: number
  /** Team deathmatch: rounds a team must win. */
  rounds: number
  /** Battleground: bots to fight, who also fight each other. */
  opponents: number
  /** Battleground: the players are one squad instead of each other's foes. */
  squad: boolean
}

export const DEFAULT_ROOM_SETTINGS: RoomSettings = {
  mode: 'tdm', mapId: 'shootRange', conditions: 'day', teamSize: 4, rounds: 3, opponents: 15, squad: true,
}

export interface RoomPlayer {
  id: number
  name: string
  /** Id of the character they play. */
  soldier: string
  side: Side
}

export interface RoomState {
  code: string
  /** Whose computer runs the match. */
  hostId: number
  playing: boolean
  players: RoomPlayer[]
  settings: RoomSettings
}

export type Refusal = 'no-room' | 'full' | 'playing' | 'busy'

export type ToServer =
  | { t: 'create'; name: string; soldier: string }
  | { t: 'join'; code: string; name: string; soldier: string }
  | { t: 'me'; name?: string; soldier?: string; side?: Side }
  | { t: 'settings'; settings: Partial<RoomSettings> }
  | { t: 'start' }
  | { t: 'stop' }
  | { t: 'leave' }
  /** Passed on to one player, or to everyone else. `lossy`: skip it for those who can't keep up. */
  | { t: 'send'; to?: number; lossy?: boolean; data: unknown }

export type FromServer =
  | { t: 'joined'; you: number; room: RoomState }
  | { t: 'room'; room: RoomState }
  | { t: 'start'; room: RoomState }
  | { t: 'stop'; reason: 'over' | 'host-left' }
  | { t: 'refused'; reason: Refusal }
  | { t: 'data'; from: number; data: unknown }
