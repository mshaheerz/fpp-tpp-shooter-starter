import { el } from '../menu/dom'
import { MAPS } from '../maps'
import { CUSTOM_MAPS } from '../maps/mapScenes'
import { initAi } from './ai'
import { copySelected, deleteSelected, select, setTool } from './actions'
import { findProblems } from './check'
import { createDropdown } from './dropdown'
import { assetName, KIND_LABELS, type EntityKind } from './entity'
import { initGizmo, setTransformMode, updateGizmo } from './gizmo'
import { canRedo, canUndo, redo, undo } from './history'
import { updateInspector } from './inspector'
import { buildLayoutText } from './layout'
import { initOverlays, updateOverlays } from './overlays'
import { cancelPress, initPointer } from './pointer'
import { initNewMap } from './newMap'
import { onRefresh, refresh } from './refresh'
import { discardDraft, importLayout, initSession, openMap, playMap, saveToGame, setPublished } from './session'
import { buildPalette, updateSidebar } from './sidebar'
import { state, toolAsset, type TransformMode } from './state'
import { injectStyles } from './styles'
import { messageOf, toast } from './toast'
import { focusOn, grid, initView, toggleTopView } from './view'

/** Map Studio: the level editor at `/studio`. */

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const onClick = (id: string, run: () => void) => byId(id).addEventListener('click', run)

const mapDropdown = createDropdown('Map', MAPS.map(({ id, name, isDraft }) => [id, isDraft ? `${name} (draft)` : name]), '', (id) => void openMap(id))
const snapDropdown = createDropdown(
  'Snap',
  [['0', 'No snap'], ...[0.25, 0.5, 1, 2, 4].map((step): [string, string] => [String(step), `${step} m`])],
  String(state.snap),
  (step) => {
    state.snap = Number(step)
    refresh()
  },
)

const focusSelection = () => focusOn(state.selection.size ? state.selection : state.entities)
const toggleMeasure = () => setTool(state.tool === 'measure' ? null : 'measure')

function main() {
  injectStyles()
  initView()
  initOverlays()
  initGizmo()
  initPointer()
  buildPalette()
  setupToolbar()
  setupTabs()
  setupDialogs()
  initNewMap()
  initAi()
  document.addEventListener('keydown', onKeyDown)

  for (const listener of [updateGizmo, updateOverlays, updateInspector, updateSidebar, updateToolbar]) onRefresh(listener)
  window.addEventListener('studio-model-loaded', refresh)
  void initSession()
}

// ── Toolbar ─────────────────────────────────────────────────────────────────

function setupToolbar() {
  byId('map-dropdown').replaceWith(mapDropdown.button, mapDropdown.list)
  byId('snap-dropdown').replaceWith(snapDropdown.button, snapDropdown.list)
  onClick('undo-btn', undo)
  onClick('redo-btn', redo)
  for (const mode of ['translate', 'rotate', 'scale'] as TransformMode[]) onClick(`mode-${mode}`, () => useTransformMode(mode))
  onClick('focus-btn', focusSelection)
  onClick('top-btn', toggleTopView)
  onClick('measure-btn', toggleMeasure)
  onClick('grid-toggle', () => {
    grid.visible = !grid.visible
    refresh()
  })
  onClick('discard-btn', () => void discardDraft())
  onClick('publish-btn', () => void togglePublished())
  onClick('run-btn', () => void playMap())
  // It writes into the project, which only the dev server can.
  byId('guns-link').hidden = !import.meta.env.DEV
  onClick('save-btn', () => void saveToGame())
  // Only the dev server can write files.
  byId('save-btn').hidden = !import.meta.env.DEV
}

const openCustomMap = () => CUSTOM_MAPS.find(({ id }) => id === state.mapId)

async function togglePublished() {
  const map = openCustomMap()
  if (!map) return
  if (map.isDraft) {
    const problems = await findProblems()
    const warning = problems.length ? `\n\nCheck found ${problems.length === 1 ? 'a problem' : `${problems.length} problems`} on it.` : ''
    if (!confirm(`Show "${map.name}" in the game's menu?${warning}`)) return
  }
  await setPublished(Boolean(map.isDraft))
}

function useTransformMode(mode: TransformMode) {
  // The gizmo is hidden while placing things.
  if (state.tool) setTool(null)
  setTransformMode(mode)
}

function updateToolbar() {
  mapDropdown.setValue(state.mapId)
  byId<HTMLButtonElement>('undo-btn').disabled = !canUndo()
  byId<HTMLButtonElement>('redo-btn').disabled = !canRedo()
  for (const mode of ['translate', 'rotate', 'scale']) {
    byId(`mode-${mode}`).classList.toggle('active', !state.tool && state.transformMode === mode)
  }
  byId('measure-btn').classList.toggle('active', state.tool === 'measure')
  byId('grid-toggle').classList.toggle('active', grid.visible)
  byId('draft-state').textContent = state.isDraft ? 'Unsaved changes' : 'Saved'
  byId('draft-state').classList.toggle('is-draft', state.isDraft)
  byId('discard-btn').hidden = !state.isDraft
  const map = openCustomMap()
  const publish = byId('publish-btn')
  // The built-in maps are always in the game, and only the dev server can change the list.
  publish.hidden = !map || !import.meta.env.DEV
  publish.textContent = map?.isDraft ? 'Publish' : 'Make draft'
  publish.title = map?.isDraft ? 'Show this map in the game\'s menu' : 'Take this map out of the game\'s menu until it is finished'
  byId('status').textContent = statusText()
}

function statusText(): string {
  const { tool, selection, entities } = state
  const asset = toolAsset()
  if (asset) return `Placing ${assetName(asset)} · click the map · Esc to stop`
  if (tool === 'measure') return 'Measuring · click two points · Esc to stop'
  if (tool === 'waypoint') return 'Drawing a route · click each point · Esc to finish'
  if (tool) return `Placing ${KIND_LABELS[tool as EntityKind].toLowerCase()} · click the map · Esc to stop`
  if (selection.size) return `${selection.size} of ${entities.length} selected · drag to move · Shift+click to add`
  return 'Click to select · drag for a box · middle button turns the view, right button moves it'
}

function setupTabs() {
  const tabs = document.querySelectorAll<HTMLElement>('.panel-tab')
  for (const tab of tabs) {
    tab.addEventListener('click', () => {
      for (const other of tabs) {
        other.classList.toggle('active', other === tab)
        byId(other.dataset.tab!).classList.toggle('active', other === tab)
      }
      refresh()
    })
  }
}

// ── Dialogs ─────────────────────────────────────────────────────────────────

function setupDialogs() {
  for (const dialog of document.querySelectorAll('dialog')) {
    // A click on the dialog itself is a click on the backdrop around its content.
    dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close() })
    dialog.querySelector('[data-close]')!.addEventListener('click', () => dialog.close())
  }

  const exportText = byId<HTMLTextAreaElement>('export-text')
  onClick('export-btn', () => {
    exportText.value = buildLayoutText()
    byId<HTMLDialogElement>('export-modal').showModal()
  })
  onClick('export-copy', () => {
    navigator.clipboard.writeText(exportText.value).then(
      () => toast('Copied.'),
      () => {
        exportText.select()
        toast('The browser did not allow copying. Press Ctrl+C.', true)
      },
    )
  })
  onClick('export-download', () => {
    const link = el('a')
    link.href = URL.createObjectURL(new Blob([exportText.value], { type: 'application/json' }))
    link.download = `${state.mapId}.layout.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  })

  const importText = byId<HTMLTextAreaElement>('import-text')
  const importDialog = byId<HTMLDialogElement>('import-modal')
  const fileInput = byId<HTMLInputElement>('file-input')
  onClick('import-btn', () => {
    importText.value = ''
    importDialog.showModal()
  })
  onClick('import-file', () => fileInput.click())
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0]
    // Lets the same file be picked again.
    if (file) importText.value = await file.text()
    fileInput.value = ''
  })
  onClick('import-apply', () => {
    try {
      importLayout(importText.value)
      importDialog.close()
      toast('Imported.')
    } catch (error) {
      toast(messageOf(error), true)
      importDialog.close()
    }
  })

  onClick('check-btn', () => void showProblems())
}

async function showProblems() {
  const dialog = byId<HTMLDialogElement>('check-modal')
  const problems = await findProblems()
  byId('check-list').replaceChildren(...problems.map(({ text, entities }) => {
    const button = el('button', 'problem', text)
    button.type = 'button'
    button.disabled = !entities.length
    button.addEventListener('click', () => {
      dialog.close()
      setTool(null)
      select(entities)
      focusOn(entities)
    })
    return button
  }))
  byId('check-summary').textContent = problems.length
    ? 'Click a problem to go to it.'
    : 'No problems found. The map is ready to play.'
  dialog.showModal()
}

// ── Keyboard ────────────────────────────────────────────────────────────────

function onKeyDown(event: KeyboardEvent) {
  // Typing in a field, list or dialog must not edit the map.
  if (event.target instanceof Element && event.target.closest('input, textarea, dialog, [popover]')) {
    if (event.key === 'Escape' && !event.target.closest('dialog, [popover]')) (event.target as HTMLElement).blur()
    return
  }
  const key = event.key.toLowerCase()
  if (event.ctrlKey || event.metaKey) {
    const run = { z: event.shiftKey ? redo : undo, y: redo, d: () => copySelected(), a: () => select(state.entities), s: () => void saveToGame() }[key]
    if (!run || (key === 's' && !import.meta.env.DEV)) return
    event.preventDefault()
    run()
    return
  }
  if (event.altKey) return
  const run = {
    delete: deleteSelected,
    backspace: deleteSelected,
    escape: () => {
      cancelPress()
      if (state.tool) setTool(null)
      else select([])
    },
    '1': () => setTool('playerSpawn'),
    '2': () => setTool('enemySpawn'),
    '3': () => setTool('waypoint'),
    w: () => useTransformMode('translate'),
    e: () => useTransformMode('rotate'),
    r: () => useTransformMode('scale'),
    f: focusSelection,
    t: toggleTopView,
    m: toggleMeasure,
  }[key]
  if (!run) return
  event.preventDefault()
  run()
}

main()
