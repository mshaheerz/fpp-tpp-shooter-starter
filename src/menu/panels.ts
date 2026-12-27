import {
  GRAPHICS_LEVELS, graphicsLevel, MAX_SENSITIVITY, MIN_SENSITIVITY, RESOLUTIONS, settings, SHADOWS, updateSettings, VIEW_DISTANCES, watchSettings,
  type GraphicsLevel,
} from '../settings'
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

const LEVELS = Object.keys(GRAPHICS_LEVELS) as GraphicsLevel[]
const NAMES = { off: 'Off', low: 'Low', medium: 'Medium', high: 'High', near: 'Near', far: 'Far' }

/** The next or previous of `choices`, stopping at both ends. */
function stepped<T>(choices: readonly T[], current: T, direction: -1 | 1): T {
  return choices[Math.max(0, Math.min(choices.length - 1, choices.indexOf(current) + direction))]
}

/** How good the picture looks, for slow and fast computers. */
export function createGraphicsPanel(): HTMLElement {
  const panel = el(
    'div',
    'options',
    stepper('Graphics', {
      get: () => {
        const level = graphicsLevel()
        return level ? NAMES[level] : 'Custom'
      },
      step: (direction) => updateSettings(GRAPHICS_LEVELS[stepped(LEVELS, graphicsLevel() ?? 'medium', direction)]),
    }),
    stepper('Bounced light', {
      get: () => (settings.bouncedLight ? 'On' : 'Off'),
      step: () => updateSettings({ bouncedLight: !settings.bouncedLight }),
    }),
    stepper('Shadows', {
      get: () => NAMES[settings.shadows],
      step: (direction) => updateSettings({ shadows: stepped(SHADOWS, settings.shadows, direction) }),
    }),
    stepper('Moving cloth and ropes', {
      get: () => (settings.softThings ? 'On' : 'Off'),
      step: () => updateSettings({ softThings: !settings.softThings }),
    }),
    stepper('Resolution', {
      get: () => percent(settings.resolution),
      step: (direction) => updateSettings({ resolution: stepped(RESOLUTIONS, settings.resolution, direction) }),
    }),
    stepper('View distance', {
      get: () => NAMES[settings.viewDistance],
      step: (direction) => updateSettings({ viewDistance: stepped(VIEW_DISTANCES, settings.viewDistance, direction) }),
    }),
  )
  // One row changes the others, and there is a panel in both menus.
  watchSettings(() => { for (const row of panel.children) row.dispatchEvent(new Event('refresh')) })
  return panel
}

const CONTROLS: Array<[action: string, ...keys: string[]]> = [
  ['Move', 'W', 'A', 'S', 'D'],
  ['Sprint', 'Shift'],
  ['Jump, climb', 'Space'],
  ['Crouch', 'C'],
  ['Lie down and crawl, get up', 'Z'],
  ['Slide', 'C while sprinting'],
  ['Lean (hold)', 'Q', 'E'],
  ['Shoot', 'Left mouse'],
  ['Aim', 'Hold right mouse'],
  ['Scope in third person', 'Quick right click'],
  ['Reload', 'R'],
  ['Your two guns', '1', '2'],
  ['Pistol, knife', '3', '4'],
  ['Bag and scopes', 'B'],
  ['Change guns', 'B after dying'],
  ['Pick up, drive or get out', 'F'],
  ['Use med kit', 'H'],
  ['Whole map, players online', 'Hold Tab'],
  ['Torch (at night)', 'T'],
  ['Change view', 'V'],
  ['Watch others after dying', 'Left click', 'Right click'],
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
