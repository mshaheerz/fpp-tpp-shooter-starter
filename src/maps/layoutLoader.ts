import { loadLayoutFromIndexedDB } from '../studio/storage'
import type { MapLayout } from './layoutTypes'

/** URL flag the Studio adds so the game plays its unsaved draft of the map. */
const STUDIO_DRAFT_PARAM = 'studio'

/**
 * Load the `.layout.json` for a map, or null if it has none.
 *
 * Drafts saved in the browser by the Map Studio are only used when the Studio
 * launched the game. Otherwise an old draft would keep hiding the real file.
 */
export async function loadLayout(mapId: string): Promise<MapLayout | null> {
  if (new URLSearchParams(location.search).has(STUDIO_DRAFT_PARAM)) {
    const draft = await loadStudioDraft(mapId)
    if (draft) return draft
  }

  try {
    const res = await fetch(`./assets/maps/${mapId}.layout.json`)
    // The dev server answers missing files with the HTML page, not a 404.
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    const layout: MapLayout = await res.json()
    return layout.version ? layout : null
  } catch (error) {
    console.warn('[layout] could not load the layout for', mapId, error)
    return null
  }
}

async function loadStudioDraft(mapId: string): Promise<MapLayout | null> {
  const json = await loadLayoutFromIndexedDB(mapId)
  if (!json) return null
  try {
    const draft: MapLayout = JSON.parse(json)
    return draft.version ? draft : null
  } catch {
    console.warn('[layout] ignoring an unreadable Studio draft for', mapId)
    return null
  }
}
