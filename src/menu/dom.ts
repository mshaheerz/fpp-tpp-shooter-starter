import type AudioManager from '../audio/AudioManager'
import { isTouch } from '../common/device'

type Child = Node | string

/** Create an element with a class and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  element.append(...children)
  return element
}

/** Marks what the arrow keys can move to. */
const NAV = '[data-nav]'

/** Highlight an entry for the keyboard. Touch has no use for that, and focusing a text field would open the phone's keyboard. */
export function focusEntry(entry: HTMLElement | null | undefined) {
  if (!isTouch) entry?.focus({ preventScroll: true })
}

/** Closes a screen on a phone, in its upper right corner. */
export function closeButton(onClick: () => void): HTMLButtonElement {
  const button = el('button', 'close-button', 'Close')
  button.type = 'button'
  button.addEventListener('click', onClick)
  return button
}

/** A large menu entry, with what is behind it if the name doesn't say enough. */
export function menuItem(label: string, onClick: () => void, hint = ''): HTMLButtonElement {
  const button = el('button', 'menu-item', el('span', '', label))
  if (hint) button.append(el('small', '', hint))
  button.type = 'button'
  button.dataset.nav = ''
  button.addEventListener('click', onClick)
  return button
}

/**
 * A row that steps through values with the arrow buttons or the left and right
 * keys, like a console game's options.
 */
export function stepper(label: string, options: {
  get: () => string
  step: (direction: -1 | 1) => void
}): HTMLElement {
  const value = el('span', 'stepper-value')
  const row = el('div', 'option-row', el('span', 'option-label', label))
  const step = (direction: -1 | 1) => {
    options.step(direction)
    refresh()
  }
  const refresh = () => {
    value.textContent = options.get()
    row.setAttribute('aria-valuetext', options.get())
  }
  const arrow = (direction: -1 | 1) => {
    const button = el('button', `stepper-arrow ${direction < 0 ? 'is-left' : 'is-right'}`)
    button.type = 'button'
    button.tabIndex = -1
    button.setAttribute('aria-label', `${label}: ${direction < 0 ? 'previous' : 'next'}`)
    button.addEventListener('click', () => step(direction))
    return button
  }
  row.append(el('div', 'stepper', arrow(-1), value, arrow(1)))
  row.dataset.nav = ''
  row.tabIndex = 0
  row.setAttribute('role', 'spinbutton')
  row.setAttribute('aria-label', label)
  // For values that also change elsewhere.
  row.addEventListener('refresh', refresh)
  row.addEventListener('keydown', (event) => {
    if (event.code !== 'ArrowLeft' && event.code !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    step(event.code === 'ArrowLeft' ? -1 : 1)
  })
  refresh()
  return row
}

/** A slider row. */
export function slider(label: string, options: {
  min: number
  max: number
  step: number
  value: number
  format: (value: number) => string
  onInput: (value: number) => void
  /** For values that also change elsewhere: read again on a `refresh` event. */
  get?: () => number
}): HTMLElement {
  const input = el('input', 'slider')
  input.type = 'range'
  input.min = String(options.min)
  input.max = String(options.max)
  input.step = String(options.step)
  input.value = String(options.value)
  input.dataset.nav = ''
  const readout = el('output', 'option-value')
  const refresh = () => {
    readout.textContent = options.format(input.valueAsNumber)
    const filled = (input.valueAsNumber - options.min) / (options.max - options.min)
    input.style.setProperty('--filled', `${filled * 100}%`)
  }
  input.addEventListener('input', () => {
    options.onInput(input.valueAsNumber)
    refresh()
  })
  refresh()
  const row = el('label', 'option-row', el('span', 'option-label', label), input, readout)
  row.addEventListener('refresh', () => {
    if (options.get) input.valueAsNumber = options.get()
    refresh()
  })
  return row
}

/**
 * Drive a menu with the keyboard: arrows move, Enter activates, and Escape calls
 * `onBack`. Pointing at an entry focuses it, so there is only ever one highlight.
 */
export function enableMenuKeys(root: HTMLElement, audio: AudioManager, onBack?: () => void) {
  root.addEventListener('pointerover', (event) => {
    // A finger that scrolls the page also passes over entries.
    if (event.pointerType !== 'mouse') return
    const target = (event.target as Element).closest<HTMLElement>(NAV)
    if (target && target !== document.activeElement) target.focus({ preventScroll: true })
  })
  root.addEventListener('focusin', () => { if (!isTouch) audio.play('uiMove') })
  root.addEventListener('click', (event) => {
    if ((event.target as Element).closest('button')) audio.play('uiSelect')
    // Nothing stays highlighted after a tap.
    const focused = document.activeElement
    if (isTouch && focused instanceof HTMLElement && !(focused instanceof HTMLInputElement)) focused.blur()
  })

  document.addEventListener('keydown', (event) => {
    if (root.classList.contains('hidden')) return
    const isTyping = event.target instanceof HTMLInputElement && event.target.type === 'text'
    if (onBack && (event.code === 'Escape' || (event.code === 'Backspace' && !isTyping))) {
      event.preventDefault()
      audio.play('uiBack')
      onBack()
      return
    }
    const direction = ARROWS[event.code]
    if (!direction) return
    // Left and right change a slider's value.
    if (direction[0] !== 0 && document.activeElement instanceof HTMLInputElement) return
    event.preventDefault()
    moveFocus(root, direction)
  })
}

const ARROWS: Record<string, [number, number] | undefined> = {
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
}

/** Focus the closest entry in a direction on screen. */
function moveFocus(root: HTMLElement, [dx, dy]: [number, number]) {
  const entries = [...root.querySelectorAll<HTMLElement>(NAV)].filter((entry) => entry.offsetParent !== null && !entry.closest('[inert]'))
  const current = entries.find((entry) => entry === document.activeElement)
  if (!current) {
    entries[0]?.focus()
    return
  }
  const from = current.getBoundingClientRect()
  let best: HTMLElement | null = null
  let bestCost = Infinity
  for (const entry of entries) {
    if (entry === current) continue
    const to = entry.getBoundingClientRect()
    // Entries line up on their left edges, whatever their width.
    const x = to.left - from.left
    const y = to.top + to.height / 2 - (from.top + from.height / 2)
    const along = x * dx + y * dy
    if (along < 4) continue
    const cost = along + 2 * Math.abs(x * dy + y * dx)
    if (cost < bestCost) {
      best = entry
      bestCost = cost
    }
  }
  best?.focus()
  best?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}
