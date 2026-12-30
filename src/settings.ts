import { isTouch } from './common/device'
import { PRESS_MODES, type PressMode } from './common/HeldButton'
import { clamp } from './common/math'

export const SHADOWS = ['off', 'low', 'high'] as const
export const RESOLUTIONS = [0.5, 0.65, 0.8, 1] as const
export const VIEW_DISTANCES = ['near', 'far'] as const
/** When tilting a phone turns the view. */
export const GYRO_MODES = ['off', 'aiming', 'always'] as const

/** What the picture looks like, and how much work it is. */
export interface Graphics {
  /** Light that surfaces throw onto each other. */
  bouncedLight: boolean
  shadows: (typeof SHADOWS)[number]
  /** Share of the screen's pixels that is drawn, along each side. */
  resolution: (typeof RESOLUTIONS)[number]
  viewDistance: (typeof VIEW_DISTANCES)[number]
  /** Whether nothing is drawn beyond the haze. Otherwise lights and the lines around enemies shine through it from farther away. */
  endAtHaze: boolean
  /** Whether flags, nets, ropes, sandbags and tyres move. */
  softThings: boolean
}

/** From the lightest to the best looking. */
export const GRAPHICS_LEVELS = {
  low: { bouncedLight: false, shadows: 'off', resolution: 0.65, viewDistance: 'near', endAtHaze: true, softThings: false },
  medium: { bouncedLight: false, shadows: 'low', resolution: 0.8, viewDistance: 'far', endAtHaze: true, softThings: true },
  high: { bouncedLight: true, shadows: 'high', resolution: 1, viewDistance: 'far', endAtHaze: true, softThings: true },
} as const satisfies Record<string, Graphics>
export type GraphicsLevel = keyof typeof GRAPHICS_LEVELS

/** Player preferences, kept in the browser between visits. */
export interface Settings extends Graphics {
  /** Overall loudness, 0..1. */
  volume: number
  /** Loudness of the wind in the background, 0..1. */
  ambience: number
  /** Multiplier on the default mouse-look speed. */
  sensitivity: number
  /** Multipliers on top of it: up and down, while aiming, and through a scope. */
  verticalSensitivity: number
  aimSensitivity: number
  scopeSensitivity: number
  gyro: (typeof GYRO_MODES)[number]
  gyroSensitivity: number
  /** Multiplier on top of it, through a scope. */
  gyroScopeSensitivity: number
  /** Left and right change places, for phones whose speakers don't turn along with the picture. */
  swapEars: boolean
  showFps: boolean
  /** Whether the crouch key makes a sprinting player slide. */
  sliding: boolean
  aimButton: PressMode
  leanButton: PressMode
  /** Aiming in third person goes straight to the scope, not over the shoulder first. */
  directScope: boolean
  /** Leaning out also aims. */
  aimWhileLeaning: boolean
  /** Vertical field of view (degrees) in first and in third person. */
  firstPersonView: number
  thirdPersonView: number
  /** How far (m) the camera is behind the shoulder. */
  cameraDistance: number
}

const STORAGE_KEY = 'fppandtpp:settings'
const DEFAULTS: Settings = {
  volume: 0.8, ambience: 0.6, swapEars: false, showFps: false, sliding: true,
  sensitivity: 1, verticalSensitivity: 1, aimSensitivity: 1, scopeSensitivity: 1, gyro: 'off', gyroSensitivity: 1, gyroScopeSensitivity: 1,
  aimButton: isTouch ? 'mixed' : 'hold', leanButton: isTouch ? 'mixed' : 'hold', directScope: isTouch, aimWhileLeaning: false,
  firstPersonView: 75, thirdPersonView: 75, cameraDistance: 2.6,
  ...(isTouch ? GRAPHICS_LEVELS.low : GRAPHICS_LEVELS.high),
}

export const MIN_SENSITIVITY = 0.2
export const MAX_SENSITIVITY = 3
export const VIEW_ANGLES = { min: 60, max: 95 }
export const CAMERA_DISTANCES = { min: 1.8, max: 4.5 }

type Sensitivity = 'sensitivity' | 'verticalSensitivity' | 'aimSensitivity' | 'scopeSensitivity' | 'gyroSensitivity' | 'gyroScopeSensitivity'

const oneOf = <T>(choices: readonly T[], saved: unknown, usual: T): T => (choices.includes(saved as T) ? (saved as T) : usual)

const listeners = new Set<(settings: Settings) => void>()

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>
    const number = (key: 'volume' | 'ambience' | 'firstPersonView' | 'thirdPersonView' | 'cameraDistance' | Sensitivity, min: number, max: number) =>
      typeof saved[key] === 'number' ? clamp(saved[key], min, max) : DEFAULTS[key]
    const speed = (key: Sensitivity) => number(key, MIN_SENSITIVITY, MAX_SENSITIVITY)
    return {
      volume: number('volume', 0, 1),
      ambience: number('ambience', 0, 1),
      swapEars: saved.swapEars === true,
      sensitivity: speed('sensitivity'),
      verticalSensitivity: speed('verticalSensitivity'),
      aimSensitivity: speed('aimSensitivity'),
      scopeSensitivity: speed('scopeSensitivity'),
      gyro: oneOf(GYRO_MODES, saved.gyro, DEFAULTS.gyro),
      gyroSensitivity: speed('gyroSensitivity'),
      gyroScopeSensitivity: speed('gyroScopeSensitivity'),
      showFps: saved.showFps === true,
      sliding: saved.sliding !== false,
      aimButton: oneOf(PRESS_MODES, saved.aimButton, DEFAULTS.aimButton),
      leanButton: oneOf(PRESS_MODES, saved.leanButton, DEFAULTS.leanButton),
      directScope: typeof saved.directScope === 'boolean' ? saved.directScope : DEFAULTS.directScope,
      aimWhileLeaning: saved.aimWhileLeaning === true,
      firstPersonView: number('firstPersonView', VIEW_ANGLES.min, VIEW_ANGLES.max),
      thirdPersonView: number('thirdPersonView', VIEW_ANGLES.min, VIEW_ANGLES.max),
      cameraDistance: number('cameraDistance', CAMERA_DISTANCES.min, CAMERA_DISTANCES.max),
      bouncedLight: typeof saved.bouncedLight === 'boolean' ? saved.bouncedLight : DEFAULTS.bouncedLight,
      softThings: typeof saved.softThings === 'boolean' ? saved.softThings : DEFAULTS.softThings,
      shadows: oneOf(SHADOWS, saved.shadows, DEFAULTS.shadows),
      resolution: oneOf(RESOLUTIONS, saved.resolution, DEFAULTS.resolution),
      viewDistance: oneOf(VIEW_DISTANCES, saved.viewDistance, DEFAULTS.viewDistance),
      endAtHaze: typeof saved.endAtHaze === 'boolean' ? saved.endAtHaze : DEFAULTS.endAtHaze,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

/** What the player chose. */
const saved = load()

/** The current values. Change them with `updateSettings`. */
export const settings: Readonly<Settings> = { ...saved }

export function updateSettings(change: Partial<Settings>) {
  Object.assign(saved, change)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // Private browsing: the change still applies until the page closes.
  }
  trySettings(change)
}

/** Use other values without remembering them, for the debug menu. */
export function trySettings(change: Partial<Settings>) {
  Object.assign(settings, change)
  for (const listener of listeners) listener(settings)
}

/** What the player chose, also while something else is tried out. */
export const savedSettings: Readonly<Settings> = saved

/** The level that the current graphics are, or null for a mix of the player's own. */
export function graphicsLevel(): GraphicsLevel | null {
  const levels = Object.entries(GRAPHICS_LEVELS) as [GraphicsLevel, Graphics][]
  const same = ([, level]: [GraphicsLevel, Graphics]) => (Object.keys(level) as (keyof Graphics)[]).every((key) => level[key] === settings[key])
  return levels.find(same)?.[0] ?? null
}

/** Run `listener` now and after every change. */
export function watchSettings(listener: (settings: Settings) => void) {
  listeners.add(listener)
  listener(settings)
}
