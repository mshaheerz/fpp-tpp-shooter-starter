import { clamp } from '../common/math'
import { el } from '../menu/dom'
import { BUTTONS, type ButtonKind } from './buttons'
import { arrange, arranged, exportLayout, importLayout, OPACITIES, placeAt, resetLayout, SIZES, type Arranged, type ArrangedSet } from './layout'
import { createButton, placeButton } from './TouchControls'

const SETS: Array<[ArrangedSet, string]> = [['foot', 'Walking'], ['car', 'Driving']]

/** Lets the player move the touch buttons, and make them larger, fainter or hidden. */
export class LayoutEditor {
  private readonly root = el('div', 'layout-editor hidden')
  private readonly field = el('div', 'layout-field')
  private readonly name = el('strong', '', '')
  private readonly size = range(SIZES)
  private readonly opacity = range(OPACITIES)
  private readonly hide = textButton('Hide', () => this.change((now) => ({ ...now, hidden: !now.hidden })))
  private readonly tabs = SETS.map(([set, name]) => ({ set, button: textButton(name, () => this.show(set)) }))
  private set: ArrangedSet = 'foot'
  private chosen: { kind: ButtonKind; element: HTMLElement } | null = null
  private elements = new Map<ButtonKind, HTMLElement>()
  private grip: { pointer: number; dx: number; dy: number } | null = null

  constructor(private onChange: () => void) {
    const slider = (label: string, input: HTMLElement) => el('label', '', label, input)
    const reset = textButton('Reset', () => { resetLayout(this.set); this.show(this.set) })
    const done = textButton('Done', () => this.close())
    done.classList.add('is-main')
    const bar = el('div', 'layout-bar')
    const move = textButton('Move down', () => { move.textContent = bar.classList.toggle('is-low') ? 'Move up' : 'Move down' })
    bar.append(
      el('div', '', ...this.tabs.map(({ button }) => button), reset, move, done),
      el('div', '', this.name, slider('Size', this.size), slider('Visible', this.opacity), this.hide))
    this.root.append(this.field, bar)
    document.body.append(this.root)
    this.size.addEventListener('input', () => this.change((now) => ({ ...now, scale: this.size.valueAsNumber })))
    this.opacity.addEventListener('input', () => this.change((now) => ({ ...now, opacity: this.opacity.valueAsNumber })))
    this.field.addEventListener('pointerdown', (event) => this.take(event))
    this.field.addEventListener('pointermove', (event) => this.move(event))
    for (const type of ['pointerup', 'pointercancel'] as const) this.field.addEventListener(type, () => {
      this.grip = null
      this.root.classList.remove('is-moving')
    })
    window.addEventListener('resize', () => { if (this.isOpen()) this.placeAll() })
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open() {
    this.root.classList.remove('hidden')
    this.show('foot')
  }

  private close() {
    this.root.classList.add('hidden')
    this.onChange()
  }

  private show(set: ArrangedSet) {
    this.set = set
    for (const { set: other, button } of this.tabs) button.setAttribute('aria-pressed', String(other === set))
    this.elements = new Map(BUTTONS[set].map((kind) => [kind, createButton(kind)]))
    this.field.replaceChildren(...this.elements.values())
    this.placeAll()
    const [kind, element] = [...this.elements][0]
    this.choose(kind, element)
  }

  private now(kind: ButtonKind): Arranged {
    return arranged(this.set, kind.id, kind.place)
  }

  private placeAll() {
    for (const [kind, element] of this.elements) this.place(kind, element)
  }

  private place(kind: ButtonKind, element: HTMLElement) {
    const now = this.now(kind)
    placeButton(element, kind, now)
    element.classList.toggle('is-off', now.hidden)
  }

  private choose(kind: ButtonKind, element: HTMLElement) {
    this.chosen?.element.classList.remove('is-chosen')
    this.chosen = { kind, element }
    element.classList.add('is-chosen')
    const now = this.now(kind)
    this.name.textContent = kind.name
    this.size.value = String(now.scale)
    this.opacity.value = String(now.opacity)
    this.hide.textContent = now.hidden ? 'Show' : 'Hide'
    this.hide.disabled = kind.isNeeded === true
  }

  private change(to: (now: Arranged) => Arranged) {
    if (!this.chosen) return
    const { kind, element } = this.chosen
    arrange(this.set, kind.id, to(this.now(kind)))
    this.place(kind, element)
    this.hide.textContent = this.now(kind).hidden ? 'Show' : 'Hide'
  }

  private take(event: PointerEvent) {
    const element = (event.target as Element).closest<HTMLElement>('[data-button]')
    const found = [...this.elements].find(([, other]) => other === element)
    if (!element || !found) return
    this.choose(found[0], element)
    const box = element.getBoundingClientRect()
    this.grip = { pointer: event.pointerId, dx: box.x + box.width / 2 - event.clientX, dy: box.y + box.height / 2 - event.clientY }
    this.field.setPointerCapture(event.pointerId)
    this.root.classList.add('is-moving')
  }

  private move(event: PointerEvent) {
    const { grip, chosen } = this
    if (!grip || !chosen || event.pointerId !== grip.pointer) return
    const reachX = chosen.element.offsetWidth / 2
    const reachY = chosen.element.offsetHeight / 2
    const x = clamp(event.clientX + grip.dx, reachX, Math.max(reachX, innerWidth - reachX))
    const y = clamp(event.clientY + grip.dy, reachY, Math.max(reachY, innerHeight - reachY))
    this.change((now) => ({ ...now, ...placeAt(x, y) }))
  }
}

function range({ min, max }: { min: number; max: number }) {
  const input = el('input')
  input.type = 'range'
  input.min = String(min)
  input.max = String(max)
  input.step = '0.05'
  return input
}

function textButton(label: string, onClick: () => void) {
  const button = el('button', '', label)
  button.type = 'button'
  button.addEventListener('click', onClick)
  return button
}

let editor: LayoutEditor | null = null
const listeners = new Set<() => void>()

const announce = () => { for (const listener of listeners) listener() }

/** Save the layout as a file. */
export function saveLayoutFile() {
  const link = el('a')
  link.href = URL.createObjectURL(new Blob([exportLayout()], { type: 'application/json' }))
  link.download = 'button-layout.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Let the player choose a file with a layout. `onRead` hears whether it could be used. */
export function openLayoutFile(onRead: (isLayout: boolean) => void) {
  const input = el('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    if (!file) return
    const isLayout = importLayout(await file.text().catch(() => ''))
    if (isLayout) announce()
    onRead(isLayout)
  })
  input.click()
}

export function openLayoutEditor() {
  editor ??= new LayoutEditor(announce)
  editor.open()
}

/** Run `listener` whenever the player is done changing the layout. */
export function onLayoutChange(listener: () => void) {
  listeners.add(listener)
}
