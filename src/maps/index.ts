import type { Ground } from './realistic/surfaces'
import type { MapBuilder } from '../Scene'
import type { GameMode } from '../modes/session'
import { CUSTOM_MAPS, DEFAULT_PLAY_AREA, OPEN_MAP_PLAY_AREA, type CustomMap } from './mapScenes'

/**
 * Metadata for a map shown in the menu. Only id, name, and description are
 * included — the actual map logic is lazy-loaded on demand.
 */
export interface MapMeta {
  /** Stable id used by the menu + `Scene.loadMapById(id)`. */
  id: string
  /** Human-readable name shown in the map-selection menu. */
  name: string
  /** One-line subtitle for the menu. */
  description: string
  /** The modes it suits; the menu only offers it in these. */
  modes: GameMode[]
  /** Not finished yet, so the menu doesn't offer it at all. */
  isDraft?: boolean
}

/**
 * Full map definition including the build function. Only loaded when the map
 * is actually selected to play.
 */
export interface MapDefinition extends Omit<MapMeta, 'modes' | 'isDraft'> {
  /** Optional ground-plane override (size in meters, color, or skip the default
   *  flat plane entirely — set `noDefaultGround: true` for monolithic GLB maps
   *  that ship their own floor geometry). */
  scene?: { groundSize?: number; groundColor?: number; noDefaultGround?: boolean; realistic?: Ground | boolean }
  /** Only the ground is enough, e.g. for a new map without props yet. */
  canBeEmpty?: boolean
  /** Place props / set up reactive targets here. */
  build: (b: MapBuilder) => Promise<void>
}

/**
 * Metadata registry of all maps. Menus offer the ones in `PLAYABLE_MAPS`.
 * Order here is the order shown in the menu.
 * Maps made in the Studio follow the built-in ones. To add a built-in map, add an
 * entry here and implement the loader in `loadMap()`.
 */
export const MAPS: MapMeta[] = [
  {
    id: 'shootRange',
    name: 'Shooting Range',
    description: 'Crossroads with targets, crates and barrels to shoot.',
    modes: ['roam', 'tdm'],
  },
  {
    id: 'suburbanStreet',
    name: 'Suburban Street',
    description: 'Close fights between houses, gardens and fences.',
    modes: ['tdm'],
  },
  {
    id: 'industrialYard',
    name: 'Industrial Yard',
    description: 'An open yard with low cover, ringed by factories.',
    modes: ['tdm'],
  },
  {
    id: 'deathmatch1',
    name: 'Team deathmatch 1',
    description: 'A walled arena packed with containers and ramps.',
    modes: ['tdm'],
  },
  {
    id: 'deathmatch2',
    name: 'Team deathmatch 2',
    description: 'A wide scrapyard with towers and wrecks to climb.',
    modes: ['tdm'],
  },
  ...CUSTOM_MAPS.map((map) => ({
    id: map.id,
    name: map.name,
    description: map.description ?? 'Made in the Map Studio.',
    modes: modesOf(map),
    isDraft: map.isDraft,
  })),
]

/** The maps that are finished. Drafts stay in the Studio. */
export const PLAYABLE_MAPS = MAPS.filter(({ isDraft }) => !isDraft)

/** Large open maps are for a battleground; on small ones a team can find each other. */
function modesOf({ scene, modes }: CustomMap): GameMode[] {
  if (modes) return modes
  const isOpenMap = (scene.playArea ?? DEFAULT_PLAY_AREA) >= OPEN_MAP_PLAY_AREA
  return isOpenMap ? ['roam', 'battleground'] : ['roam', 'tdm']
}

/**
 * Lazy-load a map definition by id. Only loaded when the map is selected.
 * Returns null if the map id is not found.
 */
export async function loadMap(id: string): Promise<MapDefinition | null> {
  try {
    switch (id) {
      case 'shootRange':
        return (await import('./shootRange')).shootRange
      case 'suburbanStreet':
        return (await import('./suburbanStreet')).suburbanStreet
      case 'industrialYard':
        return (await import('./industrialYard')).industrialYard
      case 'deathmatch1':
        return (await import('./deathmatch1')).deathMatch1
      case 'deathmatch2':
        return (await import('./deathmatch2')).deathMatch2
      default: {
        const custom = CUSTOM_MAPS.find((map) => map.id === id)
        if (custom) return (await import('./customMap')).defineCustomMap(custom)
        console.warn('[maps] unknown map id:', id)
        return null
      }
    }
  } catch (e) {
    console.error('[maps] failed to load map:', id, e)
    return null
  }
}
