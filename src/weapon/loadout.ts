import type { WeaponId } from './WeaponData'

/** The guns to choose from before a match. The pistol and the knife always come along. */
export const MAIN_GUNS = ['ak47', 'vx9', 'sniper', 'launcher'] as const satisfies readonly WeaponId[]
export type MainGun = (typeof MAIN_GUNS)[number]
/** The first is drawn with 1, the second with 2. */
export type PickedGuns = readonly [MainGun, MainGun]

export const isMainGun = (id: unknown): id is MainGun => (MAIN_GUNS as readonly unknown[]).includes(id)

const STORAGE_KEY = 'fppandtpp:guns'
const DEFAULT: PickedGuns = ['ak47', 'sniper']

function load(): PickedGuns {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (!Array.isArray(saved) || !isMainGun(saved[0]) || !isMainGun(saved[1]) || saved[0] === saved[1]) return DEFAULT
    return [saved[0], saved[1]]
  } catch {
    return DEFAULT
  }
}

let picked = load()
const listeners = new Set<(guns: PickedGuns) => void>()

export const pickedGuns = (): PickedGuns => picked

/** Take `gun` in one of the two places. If it is in the other one, they swap. */
export function pickGun(place: 0 | 1, gun: MainGun) {
  if (picked[place] === gun) return
  const other = picked[1 - place] === gun ? picked[place] : picked[1 - place]
  picked = place === 0 ? [gun, other] : [other, gun]
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(picked))
  } catch {
    // Private browsing: the choice still applies until the page closes.
  }
  for (const listener of listeners) listener(picked)
}

/** Run `listener` now and after every change. */
export function watchPickedGuns(listener: (guns: PickedGuns) => void) {
  listeners.add(listener)
  listener(picked)
}
