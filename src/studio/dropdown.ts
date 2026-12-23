import { el } from '../menu/dom'

export type Choice = [value: string, label: string]

export interface Dropdown {
  button: HTMLButtonElement
  /** Goes anywhere in the page; it opens on top of everything. */
  list: HTMLElement
  setValue: (value: string) => void
}

let nextId = 1

/**
 * A list to pick from. Drawn by the page instead of the browser, because the
 * browser's own `<select>` list did not open for everyone.
 */
export function createDropdown(label: string, choices: Choice[], value: string, onPick: (value: string) => void): Dropdown {
  const button = el('button', 'dropdown')
  button.type = 'button'
  const list = el('div', 'dropdown-list')
  list.id = `dropdown-${nextId++}`
  list.popover = 'auto'
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', label)
  button.popoverTargetElement = list
  button.setAttribute('aria-haspopup', 'listbox')

  const items = choices.map(([id, text]) => {
    const item = el('button', 'dropdown-item', text)
    item.type = 'button'
    item.dataset.value = id
    item.setAttribute('role', 'option')
    item.addEventListener('click', () => {
      list.hidePopover()
      setValue(id)
      onPick(id)
    })
    return item
  })
  list.append(...items)

  const setValue = (id: string) => {
    const text = choices.find(([choice]) => choice === id)?.[1] ?? id
    button.textContent = text
    button.setAttribute('aria-label', `${label}: ${text}`)
    for (const item of items) item.setAttribute('aria-selected', String(item.dataset.value === id))
  }
  setValue(value)

  list.addEventListener('toggle', (event) => {
    if ((event as ToggleEvent).newState !== 'open') return
    placeBelow(list, button)
    const selected = items.find((item) => item.getAttribute('aria-selected') === 'true') ?? items[0]
    selected?.focus()
  })
  list.addEventListener('keydown', (event) => {
    const index = items.indexOf(document.activeElement as HTMLButtonElement)
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      items[index]?.click()
      return
    }
    const target = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    items[Math.min(items.length - 1, Math.max(0, target))]?.focus()
  })
  return { button, list, setValue }
}

/** Under the button, or above it when there is no room. */
function placeBelow(list: HTMLElement, button: HTMLElement) {
  const { left, top, bottom, width } = button.getBoundingClientRect()
  list.style.minWidth = `${width}px`
  const { offsetWidth, offsetHeight } = list
  const fitsBelow = bottom + 4 + offsetHeight <= innerHeight
  list.style.left = `${Math.max(4, Math.min(left, innerWidth - offsetWidth - 4))}px`
  list.style.top = `${fitsBelow ? bottom + 4 : Math.max(4, top - 4 - offsetHeight)}px`
}
