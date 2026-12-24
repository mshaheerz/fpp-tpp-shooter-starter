import type { ConditionsChoice } from '../weather/conditions'
import type { EnemySquad } from '../ai/EnemySquad'
import type { BattlegroundConfig, BattlegroundState } from './BattlegroundMatch'
import type { TdmConfig, TdmState } from './TdmMatch'

export type GameMode = 'roam' | 'tdm' | 'battleground'

/** What to play, as picked in the menu. */
export type SessionConfig = { conditions?: ConditionsChoice } & (
  | { mode: 'roam' }
  /** The rest is in the room's settings. */
  | { mode: 'online' }
  | ({ mode: 'tdm' } & TdmConfig)
  | ({ mode: 'battleground' } & BattlegroundConfig)
)

/** Set in online matches, where the usual message doesn't fit; null for none. */
export interface OnlineNotice {
  notice?: { title: string; detail?: string; tone: 'neutral' | 'good' | 'bad' } | null
}

/** A game with an end, as opposed to free roam. */
export interface Match {
  /** Take what lies here; false if there is nothing. */
  pickUp?(): boolean
  useMedkit?(): void
  /** Things that move with the picture instead of the physics. */
  animate?(dt: number): void
  readonly squad: EnemySquad
  readonly state: TdmState | BattlegroundState
  update(dt: number): void
  dispose(): void
}
