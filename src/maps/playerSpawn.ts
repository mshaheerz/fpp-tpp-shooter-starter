import { Vector3 } from 'three'
import type { NavGrid } from '../ai/NavGrid'
import type { MapLayout } from './layoutTypes'

/** Dropped from slightly above the ground so the capsule settles cleanly. */
const SPAWN_HEIGHT = 1.5

/** The layout's player spawn (or the map centre), moved to the nearest free spot. */
export function findPlayerSpawn(nav: NavGrid, layout: MapLayout | null): Vector3 {
  const wanted = new Vector3(layout?.playerSpawn?.x ?? 0, (layout?.playerSpawn?.y ?? 0) + 1, layout?.playerSpawn?.z ?? 0)
  const spawn = nav.nearestWalkable(wanted, 50) ?? nav.randomWalkable() ?? wanted.setY(1)
  return spawn.setY(spawn.y + SPAWN_HEIGHT)
}
