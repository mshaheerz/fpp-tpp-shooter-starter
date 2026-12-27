import { MAPS } from '../maps'
import { getMapScene, type MapScene } from '../maps/mapScenes'
import type { MapLayout, RaceTrack, SoftSpawn } from '../maps/layoutTypes'
import { newMapId } from '../maps/newMapId'
import type { Entity } from './entity'
import { commit, onEdit, resetHistory, setEntities } from './history'
import { buildLayout, buildLayoutText, createEntities, parseLayout } from './layout'
import { mapFile, ROOT } from './paths'
import { refresh } from './refresh'
import { state } from './state'
import { deleteLayoutFromIndexedDB, loadDraft, saveLayoutToIndexedDB } from './storage'
import { messageOf, toast } from './toast'
import { loadMapScene, setRaceTrack, showMapScene, toggleTopView } from './view'

/** Opening maps and keeping the user's work: drafts, map files and the game. */

const LAST_MAP_KEY = 'map-studio-session'
const AUTOSAVE_DELAY = 300

let autosaveTimer = 0
let openRequest = 0

export function initSession() {
  onEdit(() => {
    state.isDraft = true
    clearTimeout(autosaveTimer)
    autosaveTimer = window.setTimeout(() => void saveDraft(), AUTOSAVE_DELAY)
  })
  window.addEventListener('pagehide', () => void saveDraft())
  document.addEventListener('visibilitychange', () => void saveDraft())
  // Sent by the dev server when something else wrote a map file.
  import.meta.hot?.on('studio:layout-changed', ({ mapId }: { mapId: string }) => void showChangedFile(mapId))

  const params = new URLSearchParams(location.search)
  // Without the address part, reloading opens the map used last.
  if (params.has('map')) history.replaceState(null, '', location.pathname)
  document.documentElement.classList.toggle('is-picture', params.has('picture'))
  return openMap(params.get('map') ?? lastMap()).then(() => {
    if (params.get('view') === 'top') toggleTopView()
  })
}

function lastMap(): string {
  try {
    const { mapId } = JSON.parse(localStorage.getItem(LAST_MAP_KEY) ?? '{}')
    if (getMapScene(mapId)) return mapId
  } catch {
    // Fall through to the first map.
  }
  return MAPS[0].id
}

const rememberMap = (mapId: string) => localStorage.setItem(LAST_MAP_KEY, JSON.stringify({ mapId }))

// ── Opening ─────────────────────────────────────────────────────────────────

export async function openMap(id: string) {
  const map = getMapScene(id)
  if (!map) return
  const request = ++openRequest
  const overlay = document.getElementById('loading-map')!
  overlay.classList.remove('hidden')
  try {
    const [root, { entities, soft, raceTrack, isDraft }] = await Promise.all([loadMapScene(map), loadEntities(id, map)])
    // The user may have picked yet another map in the meantime.
    if (request !== openRequest) {
      for (const entity of entities) entity.dispose()
      return
    }
    await saveDraft()
    showMapScene(root, map)
    state.mapId = id
    state.isDraft = isDraft
    state.tool = null
    setEntities(entities)
    state.soft = soft
    setRaceTrack(raceTrack)
    resetHistory()
    rememberMap(id)
    if (isDraft) toast('Opened this map with your unsaved changes.')
  } catch (error) {
    console.error('[studio] could not open', id, error)
    if (request === openRequest) toast(`Could not open the map: ${messageOf(error)}`, true)
  } finally {
    if (request === openRequest) overlay.classList.add('hidden')
    refresh()
  }
}

async function loadEntities(id: string, map: MapScene): Promise<{ entities: Entity[]; soft?: SoftSpawn[]; raceTrack?: RaceTrack; isDraft: boolean }> {
  const draft = await loadDraft(id)
  if (draft) {
    try {
      const layout = parseLayout(draft.json)
      if (draft.isOldFormat) fixOldDraft(layout, map)
      return { entities: createEntities(layout), soft: layout.soft, raceTrack: layout.raceTrack, isDraft: true }
    } catch (error) {
      console.warn('[studio] ignoring an unreadable draft of', id, error)
    }
  }
  const layout = await fetchLayout(id)
  return { entities: layout ? createEntities(layout) : [], soft: layout?.soft, raceTrack: layout?.raceTrack, isDraft: false }
}

/** The Studio used to show GLB maps at scale 1, whatever the game did. */
function fixOldDraft({ playerSpawn, enemies = [], waypoints = [], props = [] }: MapLayout, map: MapScene) {
  if (map.kind !== 'glb') return
  for (const spot of [playerSpawn, ...enemies, ...props, ...waypoints.flatMap(({ points }) => points)]) {
    if (!spot) continue
    spot.x *= map.scale
    spot.z *= map.scale
    if (spot.y) spot.y *= map.scale
  }
}

async function fetchLayout(id: string): Promise<MapLayout | null> {
  const response = await fetch(mapFile(`${id}.layout.json`), { cache: 'no-store' })
  // The dev server answers missing files with a page, not a 404.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null
  return parseLayout(await response.text())
}

/** Show a map file that was changed outside the Studio, e.g. by `npm run map`. */
async function showChangedFile(mapId: string) {
  if (mapId !== state.mapId) return
  try {
    const layout = await fetchLayout(mapId)
    // Saving here changes the file as well.
    if (!layout || mapId !== state.mapId || JSON.stringify(layout) === JSON.stringify(buildLayout())) return
    if (state.isDraft) return toast('The file of this map changed. Discard your changes to see it.')
    showSaved(layout)
    toast('The map was changed outside the Studio.')
  } catch (error) {
    // The file may be half written; another message follows then.
    console.warn('[studio] could not read the changed layout of', mapId, error)
  }
}

/** Show what is in the map's file, as a step that can be undone. */
function showSaved(layout: MapLayout | null) {
  setEntities(layout ? createEntities(layout) : [])
  state.soft = layout?.soft
  setRaceTrack(layout?.raceTrack)
  commit()
  cancelAutosave()
  state.isDraft = false
  refresh()
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** Write waiting changes to the browser now. */
async function saveDraft() {
  if (!autosaveTimer) return
  cancelAutosave()
  try {
    await saveLayoutToIndexedDB(state.mapId, buildLayoutText())
  } catch (error) {
    toast(`Your changes could not be kept: ${messageOf(error)}`, true)
  }
}

function cancelAutosave() {
  clearTimeout(autosaveTimer)
  autosaveTimer = 0
}

/** Write the layout into the project, so the game always uses it. Returns whether it worked. */
export async function saveToGame(): Promise<boolean> {
  const { mapId } = state
  const text = buildLayoutText()
  try {
    const response = await fetch(`/__studio/layout?map=${mapId}`, { method: 'POST', body: text })
    if (!response.ok) throw new Error(await response.text())
    // Leave a draft alone that changed while saving.
    if (state.mapId === mapId && buildLayoutText() === text) {
      cancelAutosave()
      await deleteLayoutFromIndexedDB(mapId)
      state.isDraft = false
      refresh()
    }
    toast(`Saved to public/assets/maps/${mapId}.layout.json`)
    return true
  } catch (error) {
    toast(`Could not save: ${messageOf(error)}`, true)
    return false
  }
}

/**
 * Add a map to the project: empty, or a copy of the open one. The list of maps
 * is part of the code, so the page then reloads, with the new map open.
 */
export async function createMap(name: string, scene: MapScene, isCopy: boolean) {
  await saveDraft()
  const id = newMapId(name, MAPS.map((map) => map.id))
  const layout: MapLayout = isCopy
    ? { ...buildLayout(), mapId: id }
    : { version: 1, mapId: id, playerSpawn: { x: 0, y: 0, z: 0 } }
  const previous = state.mapId
  // Before asking, because the dev server may reload the page before it answers.
  rememberMap(id)
  const response = await fetch('/__studio/maps', { method: 'POST', body: JSON.stringify({ id, name, scene, layout }) })
  if (!response.ok) {
    rememberMap(previous)
    throw new Error(await response.text())
  }
  reloadSoon()
}

/** Show the open map in the game's menus, or keep it as a draft in the Studio. */
export async function setPublished(isPublished: boolean) {
  const { mapId } = state
  // The game should get what is on screen, not an older version.
  if (isPublished && state.isDraft && !(await saveToGame())) return
  await saveDraft()
  try {
    const response = await fetch('/__studio/draft', { method: 'POST', body: JSON.stringify({ id: mapId, isDraft: !isPublished }) })
    if (!response.ok) throw new Error(await response.text())
    reloadSoon()
  } catch (error) {
    toast(`Could not change the map: ${messageOf(error)}`, true)
  }
}

/** The dev server reloads the page when the list of maps changes. This is for when it doesn't. */
const reloadSoon = () => setTimeout(() => location.reload(), 1500)

/** Play the map as it is now, without saving it to the project. */
export async function playMap() {
  await saveDraft()
  if (!window.open(`${ROOT}?map=${state.mapId}&studio=1`, '_blank')) {
    toast('The browser blocked the game window. Allow pop-ups for this page.', true)
  }
}

export async function discardDraft() {
  if (!confirm('Go back to the saved version of this map? You can still undo this.')) return
  try {
    showSaved(await fetchLayout(state.mapId))
    await deleteLayoutFromIndexedDB(state.mapId)
  } catch (error) {
    toast(`Could not go back: ${messageOf(error)}`, true)
  }
}

/** Replace the map's contents with a pasted or opened layout. Can be undone. */
export function importLayout(text: string) {
  const layout = parseLayout(text)
  setEntities(createEntities(layout))
  state.soft = layout.soft
  setRaceTrack(layout.raceTrack)
  commit()
}
