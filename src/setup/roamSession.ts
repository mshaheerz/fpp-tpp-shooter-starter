import { Vector3 } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { Player } from '../Player'
import type { CharacterPool } from '../ai/CharacterPool'
import type { DamageSystem } from '../ai/DamageSystem'
import type { EnemyEvents } from '../ai/Enemy'
import { EnemySquad } from '../ai/EnemySquad'
import type { NavGrid } from '../ai/NavGrid'
import { spawnEnemiesFromLayout } from '../maps/entitySpawner'
import type { MapLayout } from '../maps/layoutTypes'
import { setupDevBots } from './devBots'

/** Seconds between dying and starting a new life. */
const RESPAWN_DELAY = 5

export interface RoamSessionDeps {
  physics: PhysicsSystem
  scene: Scene
  player: Player
  enemyPool: CharacterPool
  damage: DamageSystem
  params: URLSearchParams
  enemyEvents: EnemyEvents
  getViewpoint: () => Vector3
}

/** Free roam: the player plus the enemies placed in the map's layout. */
export function createRoamSession(deps: RoamSessionDeps) {
  const { physics, scene, player, enemyPool, damage, params } = deps
  const squad = new EnemySquad({ player, damage, events: deps.enemyEvents, getViewpoint: deps.getViewpoint })
  let playerSpawn = new Vector3()
  let respawnTimer = 0

  function start(nav: NavGrid, layout: MapLayout | null, spawn: Vector3) {
    squad.clear()
    playerSpawn = spawn
    respawnTimer = RESPAWN_DELAY
    player.respawn(spawn)
    const enemies = layout?.enemies?.length
      ? spawnEnemiesFromLayout({ physics, scene, pool: enemyPool, damage, nav }, layout)
      : setupDevBots({ physics, scene, enemyPool, damage, nav, params })
    for (const enemy of enemies) squad.add(enemy)
  }

  /** `isPicking`: the player is choosing guns, so the next life waits. */
  function update(dt: number, nav: NavGrid, isPicking: boolean) {
    if (!player.alive && !isPicking) {
      respawnTimer -= dt
      if (respawnTimer <= 0) {
        respawnTimer = RESPAWN_DELAY
        player.respawn(playerSpawn)
      }
    }
    squad.update(dt, nav, true)
  }

  return {
    start,
    update,
    squad,
    /** Seconds until the player is back, while dead. */
    get respawnIn() {
      return respawnTimer
    },
  }
}
