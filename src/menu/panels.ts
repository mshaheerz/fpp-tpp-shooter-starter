import { MAX_SENSITIVITY, MIN_SENSITIVITY, settings, updateSettings } from '../settings'
import { el, slider, stepper } from './dom'

const percent = (value: number) => `${Math.round(value * 100)}%`

/** The options shared by the main menu and the pause menu. */
export function createSettingsPanel(): HTMLElement {
  return el(
    'div',
    'options',
    slider('Volume', {
      min: 0, max: 1, step: 0.05, value: settings.volume, format: percent,
      onInput: (volume) => updateSettings({ volume }),
    }),
    slider('Wind', {
      min: 0, max: 1, step: 0.05, value: settings.ambience, format: percent,
      onInput: (ambience) => updateSettings({ ambience }),
    }),
    slider('Mouse sensitivity', {
      min: MIN_SENSITIVITY, max: MAX_SENSITIVITY, step: 0.1, value: settings.sensitivity,
      format: (value) => value.toFixed(1),
      onInput: (sensitivity) => updateSettings({ sensitivity }),
    }),
    stepper('Sliding', {
      get: () => (settings.sliding ? 'On' : 'Off'),
      step: () => updateSettings({ sliding: !settings.sliding }),
    }),
    stepper('Show frame rate', {
      get: () => (settings.showFps ? 'On' : 'Off'),
      step: () => updateSettings({ showFps: !settings.showFps }),
    }),
  )
}

const CONTROLS: Array<[action: string, ...keys: string[]]> = [
  ['Move', 'W', 'A', 'S', 'D'],
  ['Sprint', 'Shift'],
  ['Jump, climb', 'Space'],
  ['Crouch', 'C'],
  ['Slide', 'C while sprinting'],
  ['Lean (hold)', 'Q', 'E'],
  ['Shoot', 'Left mouse'],
  ['Aim', 'Hold right mouse'],
  ['Scope in third person', 'Quick right click'],
  ['Reload', 'R'],
  ['Weapons', '1', '2', '3', '4', '5', '6'],
  ['Bag and scopes', 'B'],
  ['Pick up, drive or get out', 'F'],
  ['Use med kit', 'H'],
  ['Whole map, players online', 'Hold Tab'],
  ['Torch (at night)', 'T'],
  ['Change view', 'V'],
  ['Pause', 'Esc'],
]

export function createControlsList(): HTMLElement {
  const list = el('dl', 'controls')
  for (const [action, ...keys] of CONTROLS) {
    const names = el('dd', '', ...keys.map((key) => el('kbd', '', key)))
    list.append(el('div', '', el('dt', '', action), names))
  }
  return list
}
