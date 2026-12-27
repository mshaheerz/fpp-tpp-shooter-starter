import { isTouch } from './common/device'
import { clamp } from './common/math'

export const SHADOWS = ['off', 'low', 'high'] as const
export const RESOLUTIONS = [0.5, 0.65, 0.8, 1] as const
export const VIEW_DISTANCES = ['near', 'far'] as const

/** What the picture looks like, and how much work it is. */
export interface Graphics {
  /** Light that surfaces throw onto each other. */
  bouncedLight: boolean
  shadows: (typeof SHADOWS)[number]
  /** Share of the screen's pixels that is drawn, along each side. */
  resolution: (typeof RESOLUTIONS)[number]
  viewDistance: (typeof VIEW_DISTANCES)[number]
  /** Whether flags, nets, ropes, sandbags and tyres move. */
  softThings: boolean
}

/** From the lightest to the best looking. */
export const GRAPHICS_LEVELS = {
  low: { bouncedLight: false, shadows: 'off', resolution: 0.65, viewDistance: 'near', softThings: false },
  medium: { bouncedLight: false, shadows: 'low', resolution: 0.8, viewDistance: 'far', softThings: true },
  high: { bouncedLight: true, shadows: 'high', resolution: 1, viewDistance: 'far', softThings: true },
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
  showFps: boolean
  /** Whether the crouch key makes a sprinting player slide. */
  sliding: boolean
}

const STORAGE_KEY = 'fppandtpp:settings'
const DEFAULTS: Settings = { volume: 0.8, ambience: 0.6, sensitivity: 1, showFps: false, sliding: true, ...(isTouch ? GRAPHICS_LEVELS.low : GRAPHICS_LEVELS.high) }

export const MIN_SENSITIVITY = 0.2
export const MAX_SENSITIVITY = 3

const oneOf = <T>(choices: readonly T[], saved: unknown, usual: T): T => (choices.includes(saved as T) ? (saved as T) : usual)

const listeners = new Set<(settings: Settings) => void>()

function load(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Partial<Settings>
    const number = (key: 'volume' | 'ambience' | 'sensitivity', min: number, max: number) =>
      typeof saved[key] === 'number' ? clamp(saved[key], min, max) : DEFAULTS[key]
    return {
      volume: number('volume', 0, 1),
      ambience: number('ambience', 0, 1),
      sensitivity: number('sensitivity', MIN_SENSITIVITY, MAX_SENSITIVITY),
      showFps: saved.showFps === true,
      sliding: saved.sliding !== false,
      bouncedLight: typeof saved.bouncedLight === 'boolean' ? saved.bouncedLight : DEFAULTS.bouncedLight,
      softThings: typeof saved.softThings === 'boolean' ? saved.softThings : DEFAULTS.softThings,
      shadows: oneOf(SHADOWS, saved.shadows, DEFAULTS.shadows),
      resolution: oneOf(RESOLUTIONS, saved.resolution, DEFAULTS.resolution),
      viewDistance: oneOf(VIEW_DISTANCES, saved.viewDistance, DEFAULTS.viewDistance),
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
