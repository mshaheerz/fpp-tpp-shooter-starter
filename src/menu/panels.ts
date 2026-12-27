import { PRESS_MODES, type PressMode } from '../common/HeldButton'
import {
  CAMERA_DISTANCES, GRAPHICS_LEVELS, GRENADE_COUNTDOWNS, graphicsLevel, GYRO_MODES, MAX_SENSITIVITY, MIN_SENSITIVITY, RESOLUTIONS, settings, SHADOWS, updateSettings, VIEW_ANGLES, VIEW_DISTANCES, watchSettings,
  type GraphicsLevel,
} from '../settings'
import { isTouch } from '../common/device'
import { askForGyro, watchGyro } from '../touch/gyro'
import { openLayoutEditor, openLayoutFile, saveLayoutFile } from '../touch/LayoutEditor'
import { el, slider, stepper } from './dom'

const percent = (value: number) => `${Math.round(value * 100)}%`

function createSoundPanel(): HTMLElement {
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
    ...(isTouch ? [stepper('Swap left and right', {
      get: () => (settings.swapEars ? 'On' : 'Off'),
      step: () => updateSettings({ swapEars: !settings.swapEars }),
    })] : []),
  )
}

const PRESS_NAMES: Record<PressMode, string> = { hold: 'Hold', tap: 'Tap', mixed: 'Mixed' }

function pressRow(label: string, key: 'aimButton' | 'leanButton'): HTMLElement {
  return stepper(label, {
    get: () => PRESS_NAMES[settings[key]],
    step: (direction) => updateSettings({ [key]: stepped(PRESS_MODES, settings[key], direction) }),
  })
}

const switchRow = (label: string, key: 'directScope' | 'aimWhileLeaning' | 'sliding' | 'showFps') => stepper(label, {
  get: () => (settings[key] ? 'On' : 'Off'),
  step: () => updateSettings({ [key]: !settings[key] }),
})

/** How aiming and leaning work, and how much the player sees. */
function createAimPanel(): HTMLElement {
  const view = (label: string, key: 'firstPersonView' | 'thirdPersonView') => slider(label, {
    ...VIEW_ANGLES, step: 1, value: settings[key], format: (value) => `${Math.round(value)}°`,
    onInput: (value) => updateSettings({ [key]: value }),
    get: () => settings[key],
  })
  const panel = el(
    'div',
    'options',
    pressRow('Aim button', 'aimButton'),
    switchRow('Straight to the sights in third person', 'directScope'),
    pressRow(isTouch ? 'Peek buttons' : 'Leaning keys', 'leanButton'),
    switchRow(isTouch ? 'Aim while peeking' : 'Aim while leaning', 'aimWhileLeaning'),
    stepper('Grenade countdown starts', {
      get: () => (settings.grenadeCountdown === 'holding' ? 'In the hand' : 'When thrown'),
      step: (direction) => updateSettings({ grenadeCountdown: stepped(GRENADE_COUNTDOWNS, settings.grenadeCountdown, direction) }),
    }),
    el('p', 'option-note', 'Hold works for as long as you press. Tap starts with one press and stops with the next. Mixed does both: a quick tap keeps it on, holding stops when you let go.'),
    view('View in first person', 'firstPersonView'),
    view('View in third person', 'thirdPersonView'),
    slider('Camera distance in third person', {
      ...CAMERA_DISTANCES, step: 0.1, value: settings.cameraDistance, format: (value) => `${value.toFixed(1)} m`,
      onInput: (cameraDistance) => updateSettings({ cameraDistance }),
      get: () => settings.cameraDistance,
    }),
  )
  // There is a panel in both menus.
  watchSettings(() => { for (const row of panel.children) row.dispatchEvent(new Event('refresh')) })
  return panel
}

function createGamePanel(): HTMLElement {
  return el(
    'div',
    'options',
    ...(isTouch ? [] : [slider('Mouse sensitivity', {
      min: MIN_SENSITIVITY, max: MAX_SENSITIVITY, step: 0.1, value: settings.sensitivity,
      format: (value) => value.toFixed(1),
      onInput: (sensitivity) => updateSettings({ sensitivity }),
    })]),
    switchRow('Sliding', 'sliding'),
    switchRow('Show frame rate', 'showFps'),
  )
}

const GYRO_NAMES = { off: 'Off', aiming: 'While aiming', always: 'Always' }
const GYRO_NOTES = {
  off: 'Gyro turns the view when you tilt the phone.',
  waiting: 'Waiting for the phone\'s gyro.',
  works: 'The gyro works.',
  missing: 'This phone or browser gives no gyro.',
}

/** How far a finger, or tilting the phone, turns the view. */
function createSensitivityPanel(): HTMLElement {
  const speed = (label: string, key: 'sensitivity' | 'verticalSensitivity' | 'aimSensitivity' | 'scopeSensitivity' | 'gyroSensitivity' | 'gyroScopeSensitivity') =>
    slider(label, {
      min: MIN_SENSITIVITY, max: MAX_SENSITIVITY, step: 0.05, value: settings[key],
      format: (value) => value.toFixed(2),
      onInput: (value) => updateSettings({ [key]: value }),
      get: () => settings[key],
    })
  const note = el('p', 'option-note')
  note.setAttribute('role', 'status')
  watchGyro((state) => { note.textContent = GYRO_NOTES[state] })
  const panel = el(
    'div',
    'options',
    speed('Looking around', 'sensitivity'),
    speed('Up and down', 'verticalSensitivity'),
    speed('Aiming', 'aimSensitivity'),
    speed('Through a scope', 'scopeSensitivity'),
    stepper('Gyro', {
      get: () => GYRO_NAMES[settings.gyro],
      step: (direction) => {
        void askForGyro()
        updateSettings({ gyro: stepped(GYRO_MODES, settings.gyro, direction) })
      },
    }),
    speed('Gyro speed', 'gyroSensitivity'),
    speed('Gyro through a scope', 'gyroScopeSensitivity'),
    note,
  )
  // There is a panel in both menus.
  watchSettings(() => { for (const row of panel.children) row.dispatchEvent(new Event('refresh')) })
  return panel
}

const LEVELS = Object.keys(GRAPHICS_LEVELS) as GraphicsLevel[]
const NAMES = { off: 'Off', low: 'Low', medium: 'Medium', high: 'High', near: 'Near', far: 'Far' }

/** The next or previous of `choices`, stopping at both ends. */
function stepped<T>(choices: readonly T[], current: T, direction: -1 | 1): T {
  return choices[Math.max(0, Math.min(choices.length - 1, choices.indexOf(current) + direction))]
}

/** How good the picture looks, for slow and fast computers. */
function createGraphicsPanel(): HTMLElement {
  const panel = el(
    'div',
    'options',
    stepper('Quality', {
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

type Control = [action: string, ...keys: string[]]

const CONTROLS: Array<[group: string, controls: Control[]]> = [
  ['Moving', [
    ['Move', 'W', 'A', 'S', 'D'],
    ['Sprint', 'Shift'],
    ['Jump, climb', 'Space'],
    ['Crouch', 'C'],
    ['Slide', 'C while sprinting'],
    ['Lie down and crawl, get up', 'Z'],
    ['Lean', 'Q', 'E'],
  ]],
  ['Fighting', [
    ['Shoot', 'Left mouse'],
    ['Aim', 'Hold right mouse'],
    ['Scope in third person', 'Quick right click'],
    ['Reload', 'R'],
    ['Throw a grenade (hold, let go)', 'G'],
    ['Throw smoke (hold to aim)', 'X'],
    ['Your two guns', '1', '2'],
    ['Pistol, knife', '3', '4'],
    ['Use med kit', 'H'],
  ]],
  ['Everything else', [
    ['Bag and scopes', 'B'],
    ['Pick up, drive or get out', 'F'],
    ['Change view', 'V'],
    ['Whole map, players online', 'Hold Tab'],
    ['Torch (at night)', 'T'],
    ['Pause', 'Esc'],
  ]],
  ['After dying', [
    ['Change guns', 'B'],
    ['Watch others', 'Left click', 'Right click'],
  ]],
]

const TOUCH_HELP: Array<[action: string, how: string]> = [
  ['Look around', 'Drag on the right side, or drag the fire or aim button'],
  ['Sprint', 'Push the stick far, in any direction'],
  ['Slide', 'Tap crouch while sprinting'],
  ['Aim, scope, peek', 'Tap to start and stop. Hold to do it only that long. Settings, Aim and view has other ways'],
  ['Change guns', 'Tap a gun at the bottom. The arrow shows the others'],
  ['Grenade, smoke', 'Hold the button, drag to aim and let go. Or tap to take it in the hand, then hold and let go of the fire button. The red cross puts it away'],
  ['Choose smoke or the knife', 'Tap the arrow next to the grenade'],
  ['Whole map', 'Tap the small map'],
]

function createControlsList(): HTMLElement {
  return el('div', 'controls', ...CONTROLS.map(([group, controls]) => {
    const list = el('dl')
    for (const [action, ...keys] of controls) {
      list.append(el('div', '', el('dt', '', action), el('dd', '', ...keys.map((key) => el('kbd', '', key)))))
    }
    return el('section', '', el('h3', 'step-title', group), list)
  }))
}

/** On a phone, the buttons can be moved around. */
function createTouchPanel(): HTMLElement {
  const note = el('p', '', 'Move the buttons, make them larger or fainter, or hide those you don\'t use. Export saves your layout as a file, and Import uses one.')
  note.setAttribute('role', 'status')
  const action = (name: string, onClick: () => void) => {
    const button = el('button', 'group-button layout-button', name)
    button.type = 'button'
    button.dataset.nav = ''
    button.addEventListener('click', onClick)
    return button
  }
  const actions = el('div', 'layout-actions',
    action('Arrange the buttons', openLayoutEditor),
    action('Export', () => { saveLayoutFile(); note.textContent = 'Saved as button-layout.json in your downloads.' }),
    action('Import', () => openLayoutFile((isLayout) => { note.textContent = isLayout ? 'This layout is now in use.' : 'This file has no button layout in it.' })))
  return el('div', 'touch-help', actions, note,
    el('dl', '', ...TOUCH_HELP.flatMap(([action, how]) => [el('dt', '', action), el('dd', '', how)])))
}

/** All settings, one group at a time. The main menu and the pause menu each have one. */
export function createSettings(): HTMLElement {
  const groups = ([
    ['Graphics', createGraphicsPanel()],
    ['Sound', createSoundPanel()],
    ['Aim and view', createAimPanel()],
    ['Game', createGamePanel()],
    ...(isTouch ? [['Sensitivity', createSensitivityPanel()] as const] : []),
    ['Controls', isTouch ? createTouchPanel() : createControlsList()],
  ] as const).map(([name, panel]) => {
    const button = el('button', 'group-button', name)
    button.type = 'button'
    button.dataset.nav = ''
    button.addEventListener('click', () => open(panel))
    return { button, panel }
  })
  const open = (chosen: HTMLElement) => {
    for (const { button, panel } of groups) {
      button.setAttribute('aria-pressed', String(panel === chosen))
      panel.classList.toggle('hidden', panel !== chosen)
    }
  }
  open(groups[0].panel)
  return el('div', 'settings', el('nav', 'group-list', ...groups.map(({ button }) => button)), el('div', 'settings-panel', ...groups.map(({ panel }) => panel)))
}
