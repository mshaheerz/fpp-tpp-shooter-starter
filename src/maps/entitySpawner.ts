import { Vector3 } from 'three'
import type { MapBuilder } from '../Scene'
import type { Enemy } from '../ai/Enemy'
import type { NavGrid } from '../ai/NavGrid'
import { spawnRegisteredEnemy, type EnemyLifecycleDeps } from '../setup/enemyLifecycle'
import type { MapLayout } from './layoutTypes'
import { buildPoles } from '../soft/supports'
import { PROPS_FOLDER } from './modelsOfMap'

/** Middle of an enemy above its feet, with some room to settle on the ground. */
const ENEMY_SPAWN_HEIGHT = 1.2
/** Layouts give the height of the feet, the navigation grid that of the body's middle. */
const FEET_TO_BODY = 1

/** Spawn the enemies placed in a layout, moved off any geometry they overlap. */
export function spawnEnemiesFromLayout(
  deps: EnemyLifecycleDeps & { nav: NavGrid },
  layout: MapLayout,
): Enemy[] {
  return (layout.enemies ?? []).map((def) => {
    const spawn = new Vector3(def.x, (def.y ?? 0) + FEET_TO_BODY, def.z)
    deps.nav.nearestWalkable(spawn, 10, spawn)
    spawn.y += ENEMY_SPAWN_HEIGHT - FEET_TO_BODY
    const enemy = spawnRegisteredEnemy(deps, spawn, def.territoryRadius)
    if (def.rotY !== undefined) enemy.face(def.rotY)
    if (def.hp) enemy.hp = enemy.maxHp = def.hp

    const route = layout.waypoints?.find((r) => r.id === def.patrolId)
    if (route) enemy.setPatrolRoute(route.points.map(({ x, y, z }) => new Vector3(x, (y ?? 0) + FEET_TO_BODY, z)))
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
  baseAssetPath = PROPS_FOLDER,
): Promise<void> {
  for (const spawn of layout.soft ?? []) {
    const poles = await buildPoles(spawn)
    if (poles) b.addSolid(poles, 'metal')
  }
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
