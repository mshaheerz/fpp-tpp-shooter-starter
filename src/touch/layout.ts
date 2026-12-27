import { clamp } from '../common/math'

/** The buttons on the screen while walking, while driving, and while dead. */
export type ButtonSet = 'foot' | 'car' | 'dead'
/** The sets that players can arrange. */
export type ArrangedSet = Exclude<ButtonSet, 'dead'>

/** Distance of the middle of a button from an edge, or from the middle of the screen. */
export interface Place {
  from: 'left' | 'middle' | 'right'
  x: number
  /** From the top or the bottom. */
  fromY: 'top' | 'bottom'
  y: number
}

export interface Arranged extends Place {
  scale: number
  opacity: number
  hidden: boolean
}

export const SIZES = { min: 0.6, max: 1.8 }
export const OPACITIES = { min: 0.2, max: 1 }
const STORAGE_KEY = 'fppandtpp:touch-layout'

/** Lengths are for a screen 360 px high, and grow and shrink with the player's. */
export const unit = () => clamp(Math.min(innerHeight / 360, innerWidth / 740), 0.75, 1.7)

type Saved = Partial<Record<ArrangedSet, Record<string, Arranged>>>

function load(): Saved {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return saved && typeof saved === 'object' ? saved : {}
  } catch {
    return {}
  }
}

const saved = load()

function store() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  } catch {
    // Private browsing: the layout still applies until the page closes.
  }
}

/** Where a button is: where the player put it, or its usual place. */
export function arranged(set: ButtonSet, id: string, usual: Place): Arranged {
  const own = set === 'dead' ? undefined : saved[set]?.[id]
  const isWhole = own && [own.x, own.y, own.scale, own.opacity].every(Number.isFinite)
  return isWhole ? own : { ...usual, scale: 1, opacity: 1, hidden: false }
}

export function arrange(set: ArrangedSet, id: string, place: Arranged) {
  (saved[set] ??= {})[id] = place
  store()
}

export function resetLayout(set: ArrangedSet) {
  delete saved[set]
  store()
}

/** The place of a point (px) on the screen, measured from the closest edges so that it suits other screens too. */
export function placeAt(x: number, y: number): Place {
  const size = unit()
  const from = x < innerWidth * 0.36 ? 'left' : x > innerWidth * 0.64 ? 'right' : 'middle'
  const fromY = y < innerHeight / 2 ? 'top' : 'bottom'
  return {
    from, fromY,
    x: (from === 'left' ? x : from === 'right' ? innerWidth - x : x - innerWidth / 2) / size,
    y: (fromY === 'top' ? y : innerHeight - y) / size,
  }
}
