import type { ConditionsChoice } from '../weather/conditions'
import type { EnemySquad } from '../ai/EnemySquad'
import type { BattlegroundConfig, BattlegroundState } from './BattlegroundMatch'
import type { TdmConfig, TdmState } from './TdmMatch'

export type GameMode = 'roam' | 'tdm' | 'battleground'

/** What to play, as picked in the menu. */
export type SessionConfig = { conditions?: ConditionsChoice } & (
  | { mode: 'roam' }
  | ({ mode: 'tdm' } & TdmConfig)
  | ({ mode: 'battleground' } & BattlegroundConfig)
)

/** A game with an end, as opposed to free roam. */
export interface Match {
  readonly squad: EnemySquad
  readonly state: TdmState | BattlegroundState
  update(dt: number): void
  dispose(): void
}
