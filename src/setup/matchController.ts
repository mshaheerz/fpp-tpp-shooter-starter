import type { Vector3 } from 'three'
import type { Player } from '../Player'
import type { Scene } from '../Scene'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { CharacterPool } from '../ai/CharacterPool'
import type { DamageSystem } from '../ai/DamageSystem'
import type { NavGrid } from '../ai/NavGrid'
import type { EnemyEvents } from '../ai/Enemy'
import type { MapLayout } from '../maps/layoutTypes'
import { BattlegroundMatch } from '../modes/BattlegroundMatch'
import type { Match, SessionConfig } from '../modes/session'
import { TdmMatch } from '../modes/TdmMatch'
import { Training } from '../modes/Training'
import type { WeaponLogicSystem } from '../weapon/WeaponLogicSystem'

export interface MatchControllerDeps {
  physics: PhysicsSystem
  scene: Scene
  player: Player
  enemyPool: CharacterPool
  damage: DamageSystem
  logic: WeaponLogicSystem
  getNav: () => NavGrid
  getLayout: () => MapLayout | null
  getPlayArea: () => number
  getPlayerSpawn: () => Vector3
  enemyEvents: EnemyEvents
  getViewpoint: () => Vector3
  /** The middle of the car the player drives. */
  getCar: () => Vector3 | null
  /** A round or match began, or was won or lost. */
  onPhaseChange: (hasBegun: boolean, playerWon: boolean) => void
  onPickUp: () => void
  /** Called when a match is over and its result has been shown. */
  onMatchOver: () => void
}

export function createMatchController(deps: MatchControllerDeps) {
  let match: Match | null = null

  function startMatch(config: Exclude<SessionConfig, { mode: 'roam' | 'online' }>) {
    endMatch()
    if (config.mode === 'training') match = createTraining()
    else match = config.mode === 'tdm' ? createTdm(config) : createBattleground(config)
  }

  function createTraining() {
    const { physics, scene, player, damage, logic, enemyEvents } = deps
    return new Training({
      physics, scene, player, damage, logic, enemyEvents, pool: deps.enemyPool, layout: deps.getLayout(), getPlayerSpawn: deps.getPlayerSpawn,
      getViewpoint: deps.getViewpoint, getCar: deps.getCar,
    })
  }

  function finish() {
    endMatch()
    deps.onMatchOver()
  }

  function createBattleground(config: Extract<SessionConfig, { mode: 'battleground' }>) {
    const { physics, scene, player, damage, logic, enemyEvents } = deps
    const battleground = new BattlegroundMatch({
      physics, scene, player, damage, logic, enemyEvents,
      pool: deps.enemyPool, nav: deps.getNav(), layout: deps.getLayout(), playArea: deps.getPlayArea(),
      getViewpoint: deps.getViewpoint,
    }, config)
    battleground.onPhaseChange = (phase, playerWon) => deps.onPhaseChange(phase === 'active', playerWon)
    battleground.onMatchOver = finish
    battleground.onPickUp = deps.onPickUp
    return battleground
  }

  function createTdm(config: Extract<SessionConfig, { mode: 'tdm' }>) {
    const tdm = new TdmMatch(
      {
        physics: deps.physics,
        scene: deps.scene,
        pool: deps.enemyPool,
        player: deps.player,
        damage: deps.damage,
        getNav: deps.getNav,
        getPlayerSpawn: deps.getPlayerSpawn,
        enemyEvents: deps.enemyEvents,
        getViewpoint: deps.getViewpoint,
      },
      config,
    )

    tdm.onPhaseChange = (phase, playerWon) => deps.onPhaseChange(phase === 'active', playerWon)
    tdm.onMatchOver = finish
    return tdm
  }

  function endMatch() {
    if (!match) return
    match.dispose()
    match = null
  }

  return {
    startMatch,
    /** Run a match made elsewhere, in place of the current one. */
    adoptMatch(next: Match) {
      endMatch()
      match = next
    },
    endMatch,
    getMatch: () => match,
  }
}
