import { Vector3 } from 'three'
import type { Combatant } from '../ai/DamageSystem'
import type { Enemy } from '../ai/Enemy'
import type { SquadGuide } from '../ai/EnemySquad'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import type { PhysicsSystem } from '../PhysicsSystem'
import { isSpawnSafe } from '../setup/enemyLifecycle'
import type { ItemKind, Loot } from './Loot'
import { SafeZone, type Circle } from './SafeZone'

const SPAWN_GAP = 22
const PLAYER_SPAWN_GAP = 45
/** Heights of layouts and the navigation grid differ by the middle of a body. */
const SETTLE_HEIGHT = 0.5
/** Chance that a bot goes for whoever is closest instead of wandering. */
const HUNT_CHANCE = 0.3
/** With this few left they all go looking for each other. */
const FINAL_FEW = 5

const _place = new Vector3()

export interface BotGuideDeps {
  nav: NavGrid
  zone: SafeZone
  /** Everyone who takes part, players and bots. */
  everyone: () => readonly Combatant[]
  isActive: () => boolean
}

/** How bots move in a battleground: into the zone, and after each other. */
export function createBotGuide({ nav, zone, everyone, isActive }: BotGuideDeps): SquadGuide {
  /** Into the next circle first; then around in it, or after someone. */
  function destination(bot: Enemy): Vector3 | null {
    const { next } = zone
    if (SafeZone.outside(next, bot.position) > -1) return placeInside(next)
    const alive = everyone().filter((someone) => someone.alive)
    if (Math.random() < HUNT_CHANCE || alive.length <= FINAL_FEW) {
      let prey: Vector3 | null = null
      for (const other of alive) {
        if (other === bot || SafeZone.outside(next, other.position) > 0) continue
        if (!prey || distXZ(other.position, bot.position) < distXZ(prey, bot.position)) prey = other.position
      }
      if (prey) return nav.nearestWalkable(prey, 12)
    }
    for (let tries = 0; tries < 6; tries++) {
      const angle = Math.random() * Math.PI * 2
      const off = 12 + Math.random() * 30
      _place.set(bot.position.x + Math.cos(angle) * off, bot.position.y, bot.position.z + Math.sin(angle) * off)
      if (SafeZone.outside(next, _place) > -1) continue
      const place = nav.nearestWalkable(_place, 6)
      if (place) return place
    }
    return placeInside(next)
  }

  /** Those caught outside run for it. */
  function refuge(bot: Enemy): Vector3 | null {
    const { current, next } = zone
    if (!isActive() || SafeZone.outside(current, bot.position) < -1) return null
    return placeInside(next)
  }

  function placeInside({ center, radius }: Circle): Vector3 | null {
    const angle = Math.random() * Math.PI * 2
    const off = Math.sqrt(Math.random()) * radius * 0.8
    return nav.nearestWalkable(_place.set(center.x + Math.cos(angle) * off, 1, center.z + Math.sin(angle) * off), 12)
  }

  return { destination, refuge }
}

/** A free place within `reach` of the middle, away from the `others` and farther still from `players`. */
export function pickBattlegroundSpawn(nav: NavGrid, physics: PhysicsSystem, reach: number, others: Vector3[], players: Vector3[] = []): Vector3 {
  for (let tries = 0; tries < 400; tries++) {
    // Less picky the longer it takes.
    const patience = 1 - tries / 400
    const place = nav.randomWalkable()
    if (!place || Math.max(Math.abs(place.x), Math.abs(place.z)) > reach) continue
    if (players.some((player) => distXZ(place, player) < PLAYER_SPAWN_GAP * patience)) continue
    if (others.some((other) => distXZ(other, place) < SPAWN_GAP * patience)) continue
    if (isSpawnSafe(physics, place)) return place.setY(place.y + SETTLE_HEIGHT)
  }
  return (nav.randomWalkable() ?? new Vector3(0, 1, 0)).add(_place.set(0, SETTLE_HEIGHT, 0))
}

/** The weaker, the more common. */
function pickScope(): ItemKind {
  const luck = Math.random()
  return luck < 0.4 ? 'x2' : luck < 0.7 ? 'x3' : luck < 0.9 ? 'x4' : 'x8'
}

/** There is always a rifle with ammunition and a scope to be found close to where someone starts. */
export function leaveStarterItems(loot: Loot, nav: NavGrid, start: Vector3) {
  loot.dropNear(nav, start, 16, 'rifle')
  loot.dropNear(nav, start, 12, 'rifleAmmo')
  loot.dropNear(nav, start, 12, pickScope())
}

/** What someone who died leaves for others to find. */
export function leaveBelongings(loot: Loot, nav: NavGrid, position: Vector3) {
  const drop = (kind: ItemKind) => loot.dropNear(nav, position, 1.5, kind)
  if (Math.random() < 0.06) loot.leaveNear(nav, position, 1.5, 'sniper')
  else drop(Math.random() < 0.5 ? 'rifle' : 'rifleAmmo')
  if (Math.random() < 0.3) drop(pickScope())
  if (Math.random() < 0.3) drop(Math.random() < 0.6 ? 'grenade' : 'smoke')
  if (Math.random() < 0.4) drop(Math.random() < 0.6 ? 'medkit' : 'vest')
}
