import { getCharacterOptions } from '../../character/characterRegistry'
import { el } from '../../menu/dom'
import { corrections, type CorrectedPart, type Correction } from '../../weapon/corrections'
import { FIRST_PERSON_HOLDS } from '../../weapon/firstPersonHolds'
import { WEAPONS, type WeaponId } from '../../weapon/WeaponData'
import { createDropdown } from '../dropdown'
import { injectStyles } from '../styles'
import { messageOf, toast } from '../toast'
import { Stage, type View } from './stage'

/** Corrects by hand how the guns are held: the page `/studio-guns` of the Map Studio. */

const byId = (id: string) => document.getElementById(id)!

const VIEWS: Array<[View, string]> = [['eyes', 'First person'], ['sights', 'First person, aiming'], ['outside', 'Third person'], ['aiming', 'Third person, aiming']]
/** The part of the gun's place that a view shows. */
const PART_IN: Record<View, CorrectedPart> = { eyes: 'rest', sights: 'aim', outside: 'third', aiming: 'third' }
const GUNS = Object.keys(FIRST_PERSON_HOLDS) as WeaponId[]
/** These are aimed through a scope, which is always in the middle. */
const SCOPED: WeaponId[] = ['sniper', 'launcher']

const FIELDS: Array<[kind: keyof Correction, axis: 0 | 1 | 2, label: string, most: number, step: number, unit: string]> = [
  ['move', 0, 'Right', 15, 0.1, 'cm'],
  ['move', 1, 'Up', 15, 0.1, 'cm'],
  ['move', 2, 'Ahead', 15, 0.1, 'cm'],
  ['turn', 0, 'Front up', 45, 0.5, '°'],
  ['turn', 1, 'Front left', 45, 0.5, '°'],
  ['turn', 2, 'Roll right', 45, 0.5, '°'],
]

let stage: Stage
let saved = ''

const asText = () => JSON.stringify(corrections)
const isChanged = () => asText() !== saved

function showState() {
  byId('draft-state').textContent = isChanged() ? 'Not saved' : 'Saved'
  byId('draft-state').classList.toggle('is-draft', isChanged())
}

function change(part: CorrectedPart, kind: keyof Correction, axis: 0 | 1 | 2, value: number) {
  const parts = (corrections[stage.gun] ??= {})
  const correction = (parts[part] ??= { move: [0, 0, 0], turn: [0, 0, 0] })
  correction[kind][axis] = value
  if (![...correction.move, ...correction.turn].some(Boolean)) reset(part)
  showState()
}

function reset(part: CorrectedPart) {
  const parts = corrections[stage.gun]
  if (!parts) return
  delete parts[part]
  if (!Object.keys(parts).length) delete corrections[stage.gun]
}

function section(title: string, hint: string, part: CorrectedPart): HTMLElement {
  const rows = FIELDS.map(([kind, axis, label, most, step, unit]) => {
    const inputs = (['range', 'number'] as const).map((type) => {
      const input = el('input')
      input.type = type
      input.min = String(-most)
      input.max = String(most)
      input.step = String(step)
      input.value = String(corrections[stage.gun]?.[part]?.[kind][axis] ?? 0)
      input.setAttribute('aria-label', `${title}: ${label} (${unit})`)
      return input
    })
    for (const input of inputs) {
      input.addEventListener('input', () => {
        if (!Number.isFinite(input.valueAsNumber)) return
        const value = Math.min(most, Math.max(-most, input.valueAsNumber))
        for (const other of inputs) if (other !== input) other.value = String(value)
        change(part, kind, axis, value)
      })
    }
    return el('div', 'correct-row', el('span', '', label), ...inputs, el('small', '', unit))
  })
  const button = el('button', 'tb-btn', 'Reset')
  button.addEventListener('click', () => {
    reset(part)
    showPanel()
  })
  const head = el('div', 'correct-head', el('div', 'inspector-section-title', title), button)
  return el('div', 'inspector-section', head, el('p', 'hint', hint), ...rows)
}

function showPanel() {
  const { view, gun } = stage
  const where = { eyes: 'In first person, not aiming.', sights: 'In first person, aiming.', outside: 'As others see it, always.', aiming: 'As others see it, always.' }[view]
  byId('inspector-panel').replaceChildren(
    view === 'sights' && SCOPED.includes(gun)
      ? el('p', 'inspector-empty', 'This gun is aimed through its scope, which is always in the middle of the view.')
      : section('Gun', where, PART_IN[view]),
    section('Right hand', 'Along the gun, in every view.', 'right'),
    section('Left hand', 'Along the gun, in every view.', 'left'),
  )
  for (const button of byId('views').children) button.classList.toggle('active', (button as HTMLElement).dataset.view === view)
  byId('around-label').hidden = view === 'outside' || view === 'aiming'
  const isFree = view === 'outside' || view === 'aiming' || stage.around
  byId('aim-dot').hidden = isFree
  byId('status').textContent = isFree
    ? 'Drag to turn the view, wheel to zoom, right button to move it' : 'What you see in the game'
  showState()
}

async function save() {
  const text = asText()
  try {
    const response = await fetch('/__studio/guns', { method: 'POST', body: text })
    if (!response.ok) throw new Error(await response.text())
    saved = text
    showState()
    toast('Saved. The game uses it now.')
  } catch (error) {
    toast(`Could not save: ${messageOf(error)}`, true)
  }
}

async function main() {
  injectStyles()
  stage = await Stage.create(byId('viewport'))
  saved = asText()

  const loading = async (load: Promise<void>) => {
    byId('loading-map').hidden = false
    try {
      await load
    } catch (error) {
      toast(`Could not load: ${messageOf(error)}`, true)
    }
    byId('loading-map').hidden = true
    showPanel()
  }
  const soldiers = getCharacterOptions('player')
  const soldier = createDropdown('Soldier', soldiers.map(({ id, label }) => [id, label]), soldiers[0].id, (id) => void loading(stage.setSoldier(id)))
  const gun = createDropdown('Gun', GUNS.map((id) => [id, WEAPONS[id].name]), stage.gun, (id) => void loading(stage.setGun(id as WeaponId)))
  byId('soldier-dropdown').append(soldier.button, soldier.list)
  byId('gun-dropdown').append(gun.button, gun.list)

  for (const [view, label] of VIEWS) {
    const button = el('button', 'tb-btn', label)
    button.dataset.view = view
    button.addEventListener('click', () => {
      stage.view = view
      stage.frame()
      showPanel()
    })
    byId('views').append(button)
  }
  byId('around').addEventListener('change', (event) => {
    stage.around = (event.target as HTMLInputElement).checked
    stage.frame()
    showPanel()
  })
  byId('save-btn').addEventListener('click', () => void save())
  document.addEventListener('keydown', (event) => {
    if (!(event.ctrlKey || event.metaKey) || event.code !== 'KeyS') return
    event.preventDefault()
    void save()
  })
  window.addEventListener('beforeunload', (event) => {
    if (isChanged()) event.preventDefault()
  })
  stage.frame()
  await loading(stage.setSoldier(soldiers[0].id))
}

void main()
