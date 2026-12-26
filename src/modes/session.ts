import type { ConditionsChoice } from '../weather/conditions'
import type { EnemySquad } from '../ai/EnemySquad'
import type { ItemKind, Item } from './Loot'
import type { BattlegroundConfig, BattlegroundState } from './BattlegroundMatch'
import type { TdmConfig, TdmState } from './TdmMatch'
import type { TrainingState } from './Training'

export type GameMode = 'roam' | 'tdm' | 'battleground' | 'training'

/** What to play, as picked in the menu. */
export type SessionConfig = { conditions?: ConditionsChoice } & (
  | { mode: 'roam' }
  | { mode: 'training' }
  /** The rest is in the room's settings. */
  | { mode: 'online' }
  | ({ mode: 'tdm' } & TdmConfig)
  | ({ mode: 'battleground' } & BattlegroundConfig)
)

/** Set in online matches, where the usual message doesn't fit; null for none. */
export interface OnlineNotice {
  notice?: { title: string; detail?: string; tone: 'neutral' | 'good' | 'bad' } | null
}

/** What the bag can do where things are found and dropped. */
export interface BagAccess {
  readonly medkits: number
  readonly space: { used: number; total: number }
  /** What lies within reach. */
  readonly nearby: readonly Item[]
  hasRoom(item: Pick<Item, 'kind' | 'count'>): boolean
  /** Pick up something within reach; false if it is gone or doesn't fit. */
  take(id: number): boolean
  /** Put something on the ground; of ammunition, one box. */
  drop(kind: ItemKind): void
}

/** A game with an end, as opposed to free roam. */
export interface Match {
  /** Take what lies here; false if there is nothing. */
  pickUp?(): boolean
  useMedkit?(): void
  /** Missing where the player has everything from the start. */
  readonly bag?: BagAccess
  /** Things that move with the picture instead of the physics. */
  animate?(dt: number): void
  readonly squad: EnemySquad
  readonly state: TdmState | BattlegroundState | TrainingState
  update(dt: number): void
  dispose(): void
}
