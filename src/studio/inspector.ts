import { el } from '../menu/dom'
import { align, copySelected, deleteSelected, dropToFloor, selectRoute, setTool, spaceEvenly, updateSelected } from './actions'
import { REACTIVE_HP } from './catalog'
import { createDropdown, type Choice } from './dropdown'
import { KIND_LABELS, type Entity, type Reactive } from './entity'
import { getRoutes } from './layout'
import { refresh } from './refresh'
import { primarySelection, state, toolAsset } from './state'

/** The right-hand panel: the selection's values, and options of the active tool. */

const repeat = { count: 3, x: 4, z: 0 }
const degrees = (radians: number) => Math.round((radians * 1800) / Math.PI) / 10
const rounded = (value: number) => Math.round(value * 100) / 100

export function updateInspector() {
  const panel = document.getElementById('inspector-content')!
  // Keep the cursor where it was, e.g. after moving on with Tab.
  const focused = document.activeElement instanceof HTMLElement && panel.contains(document.activeElement)
    ? document.activeElement.dataset.field : undefined
  panel.replaceChildren(...buildSections())
  if (!focused) return
  const input = panel.querySelector<HTMLElement>(`[data-field="${focused}"]`)
  input?.focus()
  if (input instanceof HTMLInputElement && input.type === 'number') input.select()
}

function buildSections(): HTMLElement[] {
  const sections: HTMLElement[] = []
  if (toolAsset()) sections.push(scatterSection())
  const main = primarySelection()
  if (!main) {
    if (!sections.length) sections.push(el('div', 'inspector-empty', 'Select something on the map to change it.'))
    return sections
  }
  const isGroup = state.selection.size > 1
  sections.push(isGroup ? groupSection() : transformSection(main))
  if (!isGroup && main.data.kind === 'enemySpawn') sections.push(enemySection(main))
  if (!isGroup && main.data.kind === 'waypoint') sections.push(routeSection(main))
  if (!isGroup && main.data.kind === 'prop') sections.push(propSection(main))
  if (isGroup || main.data.kind !== 'playerSpawn') sections.push(repeatSection())
  sections.push(el('div', 'inspector-actions', button('Duplicate', () => copySelected()), button('Delete', deleteSelected, 'delete')))
  return sections
}

// ── Sections ────────────────────────────────────────────────────────────────

function transformSection({ name, data }: Entity): HTMLElement {
  const rows = [
    numberRow('X', data.x, (x) => updateSelected({ x }), { step: 0.5 }),
    numberRow('Height', data.y, (y) => updateSelected({ y }), { step: 0.1 }),
    numberRow('Z', data.z, (z) => updateSelected({ z }), { step: 0.5 }),
  ]
  if (data.kind === 'prop' || data.kind === 'enemySpawn') rows.push(turnRow(degrees(data.rotY)))
  if (data.kind === 'prop') rows.push(scaleRow(data.scale))
  return section(data.kind === 'prop' ? name : KIND_LABELS[data.kind], ...rows, buttons(button('Drop to floor', dropToFloor)))
}

function groupSection(): HTMLElement {
  return section(
    `${state.selection.size} selected`,
    turnRow(null),
    scaleRow(null),
    buttons(button('Align X', () => align('x')), button('Align Z', () => align('z'))),
    buttons(button('Space evenly', spaceEvenly), button('Drop to floor', dropToFloor)),
  )
}

function enemySection({ data }: Entity): HTMLElement {
  const routes = [...getRoutes().keys()]
  // Keep showing a route that was deleted, so the setting isn't hidden.
  if (data.patrolId && !routes.includes(data.patrolId)) routes.push(data.patrolId)
  return section(
    'Enemy',
    numberRow('Health', data.hp ?? null, (hp) => updateSelected({ hp }), { min: 1, empty: '100', onClear: () => updateSelected({ hp: undefined }) }),
    selectRow('Patrol', String(data.patrolId ?? ''), [['', 'Wander around'], ...routes.map((id): Choice => [String(id), `Route ${id}`])],
      (id) => updateSelected({ patrolId: Number(id) || undefined })),
    numberRow('Territory (m)', data.territoryRadius ?? null, (territoryRadius) => updateSelected({ territoryRadius }), {
      min: 1, empty: 'random', onClear: () => updateSelected({ territoryRadius: undefined }),
    }),
  )
}

function routeSection({ data }: Entity): HTMLElement {
  return section(
    `Route ${data.routeId}`,
    el('p', 'hint', 'Enemies walk a route in a loop. Pick it in an enemy\'s Patrol setting.'),
    buttons(
      button('Add points', () => setTool('waypoint')),
      button('Select route', () => selectRoute(data.routeId!)),
    ),
  )
}

function propSection({ data }: Entity): HTMLElement {
  const rows = [selectRow('When shot', data.reactive ?? '', [
    ['', 'Nothing'], ['crate', 'Breaks (crate)'], ['barrel', 'Breaks (barrel)'], ['target', 'Target'],
  ], (value) => {
    const reactive = (value || undefined) as Reactive | undefined
    updateSelected({ reactive, hp: reactive && REACTIVE_HP[reactive] })
  })]
  if (data.reactive) rows.push(numberRow('Health', data.hp ?? REACTIVE_HP[data.reactive], (hp) => updateSelected({ hp }), { min: 1 }))
  return section('Behaviour', ...rows)
}

function repeatSection(): HTMLElement {
  return section(
    'Repeat',
    numberRow('Copies', repeat.count, (count) => { repeat.count = Math.min(100, Math.round(count)) }, { min: 1 }),
    numberRow('Step X', repeat.x, (x) => { repeat.x = x }),
    numberRow('Step Z', repeat.z, (z) => { repeat.z = z }),
    buttons(button('Make copies', () => copySelected(repeat.count, repeat))),
  )
}

function scatterSection(): HTMLElement {
  const { scatter } = state
  const rows = [checkRow('Scatter', scatter.on, (on) => { scatter.on = on })]
  if (scatter.on) {
    rows.push(
      numberRow('Count', scatter.count, (count) => { scatter.count = Math.min(100, Math.round(count)) }, { min: 1 }),
      numberRow('Radius (m)', scatter.radius, (radius) => { scatter.radius = Math.min(60, radius) }, { min: 0.5 }),
      checkRow('Random turn', scatter.randomTurn, (on) => { scatter.randomTurn = on }),
      checkRow('Vary size', scatter.varySize, (on) => { scatter.varySize = on }),
    )
  }
  return section('Brush', ...rows)
}

// ── Building blocks ─────────────────────────────────────────────────────────

const section = (title: string, ...children: HTMLElement[]) =>
  el('div', 'inspector-section', el('div', 'inspector-section-title', title), ...children)

const buttons = (...children: HTMLElement[]) => el('div', 'inspector-buttons', ...children)

function button(label: string, onClick: () => void, className = ''): HTMLButtonElement {
  const element = el('button', `tb-btn ${className}`, label)
  element.type = 'button'
  element.addEventListener('click', onClick)
  return element
}

function row(label: string, input: HTMLInputElement): HTMLElement {
  input.dataset.field = label
  return el('label', 'inspector-row', el('span', '', label), input)
}

const turnRow = (value: number | null) =>
  numberRow('Turn (°)', value, (angle) => updateSelected({ rotY: (angle * Math.PI) / 180 }), { step: 15 })

const scaleRow = (value: number | null) =>
  numberRow('Scale', value, (scale) => updateSelected({ scale }), { step: 0.5, min: 0.05 })

function numberRow(label: string, value: number | null, set: (value: number) => void, options: {
  step?: number
  min?: number
  /** Shown when there is no value. */
  empty?: string
  onClear?: () => void
} = {}): HTMLElement {
  const input = el('input')
  input.type = 'number'
  input.step = String(options.step ?? 1)
  input.value = value === null ? '' : String(rounded(value))
  input.placeholder = options.empty ?? 'mixed'
  input.addEventListener('change', () => {
    const number = input.valueAsNumber
    if (Number.isFinite(number)) set(Math.max(options.min ?? -Infinity, number))
    else options.onClear?.()
    // Also puts the old value back if the new one was refused.
    refresh()
  })
  return row(label, input)
}

function selectRow(label: string, value: string, choices: Choice[], set: (value: string) => void): HTMLElement {
  const { button, list } = createDropdown(label, choices, value, set)
  button.dataset.field = label
  return el('div', 'inspector-row', el('span', '', label), button, list)
}

function checkRow(label: string, value: boolean, set: (value: boolean) => void): HTMLElement {
  const input = el('input')
  input.type = 'checkbox'
  input.checked = value
  input.addEventListener('change', () => {
    set(input.checked)
    refresh()
  })
  return row(label, input)
}
