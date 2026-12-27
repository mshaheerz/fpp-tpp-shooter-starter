import type { RaceTrack } from '../maps/layoutTypes'
import type { Entity } from './entity'

/** Click-to-place tools. Props are `prop:` plus the asset path. */
export type Tool = 'playerSpawn' | 'enemySpawn' | 'waypoint' | 'measure' | `prop:${string}`
export type TransformMode = 'translate' | 'rotate' | 'scale'

/** What the editor is working on. Change it, then call `refresh()` or `commit()`. */
export const state = {
  mapId: '',
  entities: [] as Entity[],
  /** The Studio shows it and keeps it, but can't change it. */
  raceTrack: undefined as RaceTrack | undefined,
  /** The entity added last is the main one: the inspector and aligning use it. */
  selection: new Set<Entity>(),
  tool: null as Tool | null,
  transformMode: 'translate' as TransformMode,
  /** Grid step in metres; 0 is off. */
  snap: 0.5,
  scatter: { on: false, count: 8, radius: 6, randomTurn: true, varySize: true },
  /** Whether the open map has changes that aren't in its layout file. */
  isDraft: false,
}

export function primarySelection(): Entity | null {
  return [...state.selection].at(-1) ?? null
}

/** The asset the active tool places, if it is a prop tool. */
export function toolAsset(): string | null {
  return state.tool?.startsWith('prop:') ? state.tool.slice('prop:'.length) : null
}
