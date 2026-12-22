import { Vector3 } from 'three'
import type { MapBuilder } from '../Scene'
import type { Enemy } from '../ai/Enemy'
import type { NavGrid } from '../ai/NavGrid'
import { spawnRegisteredEnemy, type EnemyLifecycleDeps } from '../setup/enemyLifecycle'
import type { MapLayout } from './layoutTypes'

/** Height enemies are dropped from, so their capsule settles on the ground. */
const ENEMY_SPAWN_HEIGHT = 1.2

/** Spawn the enemies placed in a layout, moved off any geometry they overlap. */
export function spawnEnemiesFromLayout(
  deps: EnemyLifecycleDeps & { nav: NavGrid },
  layout: MapLayout,
): Enemy[] {
  return (layout.enemies ?? []).map((def) => {
    const spawn = new Vector3(def.x, def.y ?? 0, def.z)
    deps.nav.nearestWalkable(spawn, 10, spawn)
    spawn.y = ENEMY_SPAWN_HEIGHT
    const enemy = spawnRegisteredEnemy(deps, spawn, def.territoryRadius)
    if (def.hp) enemy.hp = enemy.maxHp = def.hp

    const route = layout.waypoints?.find((r) => r.id === def.patrolId)
    if (route) enemy.setPatrolRoute(route.points.map(({ x, y, z }) => new Vector3(x, y ?? 0, z)))
    return enemy
  })
}

/**
 * Place props from a layout into the given map builder.
 * Call this during map building (inside `build(b)`).
 */
export async function placePropsFromLayout(
  b: MapBuilder,
  layout: MapLayout,
  baseAssetPath = './assets/kenney/',
): Promise<void> {
  if (!layout.props) return
  await Promise.all(layout.props.map((prop) => {
    const pos: [number, number, number] = [prop.x, prop.y ?? 0, prop.z]
    const url = `${baseAssetPath}${prop.asset}`
    const scale = prop.scale ?? 1
    const rotY = prop.rotY ?? 0
    const reactive = prop.reactive
      ? { kind: prop.reactive, hp: prop.hp ?? 70 }
      : undefined
    return b.place(url, pos, rotY, scale, reactive, prop.desiredHeight)
  }))
}
