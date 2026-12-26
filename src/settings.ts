import { clamp } from './common/math'

/** Player preferences, kept in the browser between visits. */
export interface Settings {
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
const DEFAULTS: Settings = { volume: 0.8, ambience: 0.6, sensitivity: 1, showFps: false, sliding: true }

export const MIN_SENSITIVITY = 0.2
export const MAX_SENSITIVITY = 3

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
    }
  } catch {
    return { ...DEFAULTS }
  }
}

/** The current values. Change them with `updateSettings`. */
export const settings: Readonly<Settings> = load()

export function updateSettings(change: Partial<Settings>) {
  Object.assign(settings, change)
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private browsing: the change still applies until the page closes.
  }
  for (const listener of listeners) listener(settings)
}

/** Run `listener` now and after every change. */
export function watchSettings(listener: (settings: Settings) => void) {
  listeners.add(listener)
  listener(settings)
}
