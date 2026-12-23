import { el } from '../menu/dom'
import { select, setTool, toggleSelected } from './actions'
import { CATALOG } from './catalog'
import { KIND_COLORS, KIND_LABELS } from './entity'
import { state, type Tool } from './state'
import { focusOn } from './view'

/** The left-hand panel: things to place, and the list of what is on the map. */

const PLACEABLE = ['playerSpawn', 'enemySpawn', 'waypoint'] as const
const CATEGORY_COLORS = ['#c08a5a', '#7fae62', '#b0a58c', '#7d8794']

const dot = (color: string) => {
  const element = el('span', 'dot')
  element.style.background = color
  return element
}

export function buildPalette() {
  const search = el('input', 'search-input')
  search.type = 'search'
  search.placeholder = 'Search props'

  const spawns = category('Spawns and routes', PLACEABLE.map((kind) => item(kind, KIND_LABELS[kind], KIND_COLORS[kind])))
  const props = Object.entries(CATALOG).map(([name, models], i) =>
    category(name, models.map(({ label, asset }) => item(`prop:${asset}`, label, CATEGORY_COLORS[i]))))
  document.getElementById('palette')!.append(spawns, search, ...props)

  search.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase()
    for (const group of props) {
      const matchesGroup = group.dataset.name!.includes(query)
      let found = false
      for (const button of group.querySelectorAll<HTMLElement>('.palette-item')) {
        const matches = matchesGroup || button.textContent!.toLowerCase().includes(query)
        button.classList.toggle('hidden', !matches)
        found ||= matches
      }
      group.classList.toggle('hidden', !found)
      if (query) group.open = true
    }
  })
}

function category(name: string, items: HTMLElement[]): HTMLDetailsElement {
  const group = el('details', 'palette-section', el('summary', 'palette-label', name), ...items)
  group.dataset.name = name.toLowerCase()
  group.open = true
  return group
}

function item(tool: Tool, label: string, color: string): HTMLButtonElement {
  const button = el('button', 'palette-item', dot(color), label)
  button.type = 'button'
  button.dataset.tool = tool
  button.addEventListener('click', () => setTool(state.tool === tool ? null : tool))
  return button
}

export function updateSidebar() {
  for (const button of document.querySelectorAll<HTMLElement>('.palette-item')) {
    button.classList.toggle('active', button.dataset.tool === state.tool)
  }
  document.getElementById('entity-count')!.textContent = String(state.entities.length)

  const list = document.getElementById('hierarchy-list')!
  // Building the hidden list would slow down every drag.
  if (!list.offsetParent) return
  if (!state.entities.length) {
    list.replaceChildren(el('div', 'inspector-empty', 'Nothing placed yet.'))
    return
  }
  const points = new Map<number, number>()
  list.replaceChildren(...state.entities.map((entity) => {
    const { kind, routeId } = entity.data
    let label = entity.name
    if (routeId !== undefined) {
      points.set(routeId, (points.get(routeId) ?? 0) + 1)
      label = `Route ${routeId} · ${points.get(routeId)}`
    }
    const button = el('button', 'hierarchy-item', dot(KIND_COLORS[kind]), el('span', 'label', label))
    button.type = 'button'
    button.classList.toggle('selected', state.selection.has(entity))
    button.addEventListener('click', (event) => (event.shiftKey ? toggleSelected(entity) : select([entity])))
    button.addEventListener('dblclick', () => focusOn([entity]))
    return button
  }))
}
