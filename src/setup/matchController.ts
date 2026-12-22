import type { Vector3 } from 'three'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { CharacterPool } from '../ai/CharacterPool'
import type { DamageSystem } from '../ai/DamageSystem'
import type { NavGrid } from '../ai/NavGrid'
import type { EnemyEvents } from '../ai/Enemy'
import { TdmMatch, type MatchPhase, type TdmConfig } from '../modes/TdmMatch'

export interface MatchControllerDeps {
  physics: PhysicsSystem
  scene: Scene
  player: Player
  enemyPool: CharacterPool
  damage: DamageSystem
  getNav: () => NavGrid
  getPlayerSpawn: () => Vector3
  enemyEvents: EnemyEvents
  onPhaseChange: (phase: MatchPhase, playerWon: boolean) => void
  /** Called when a match is over and its result has been shown. */
  onMatchOver: () => void
}

export function createMatchController(deps: MatchControllerDeps) {
  let match: TdmMatch | null = null

  function startMatch(cfg: TdmConfig) {
    endMatch()
    match = new TdmMatch(
      {
        physics: deps.physics,
        scene: deps.scene,
        pool: deps.enemyPool,
        player: deps.player,
        damage: deps.damage,
        getNav: deps.getNav,
        getPlayerSpawn: deps.getPlayerSpawn,
        enemyEvents: deps.enemyEvents,
      },
      cfg,
    )

    match.onPhaseChange = deps.onPhaseChange
    match.onMatchOver = () => {
      endMatch()
      deps.onMatchOver()
    }
  }

  function endMatch() {
    if (!match) return
    match.dispose()
    match = null
  }

  return {
    startMatch,
    endMatch,
    getMatch: () => match,
  }
}
