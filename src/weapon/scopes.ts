import type { WeaponId } from './WeaponData'

export type ScopeId = 'x2' | 'x3' | 'x4' | 'x8'

/** Also the one that is part of the rocket launcher. */
export type SightId = ScopeId | 'rocket'

export interface ScopeStats {
  id: SightId
  name: string
  /** Short label for next to a gun's name. */
  label: string
  /** How much larger things look than without aiming. */
  zoom: number
  /** What is left of the spread while aiming, compared with the iron sights. */
  spread: number
  /** Real size (m): the tube's length, and the radius of the glass in front. */
  length: number
  radius: number
}

export const SCOPES: Record<SightId, ScopeStats> = {
  x2: { id: 'x2', name: '2x scope', label: '2x', zoom: 2, spread: 0.8, length: 0.08, radius: 0.019 },
  x3: { id: 'x3', name: '3x scope', label: '3x', zoom: 3, spread: 0.65, length: 0.11, radius: 0.02 },
  x4: { id: 'x4', name: '4x scope', label: '4x', zoom: 4, spread: 0.5, length: 0.14, radius: 0.021 },
  x8: { id: 'x8', name: 'Sniper scope 8x', label: '8x', zoom: 8, spread: 0.2, length: 0.24, radius: 0.025 },
  rocket: { id: 'rocket', name: 'Rocket sight', label: '2x', zoom: 2, spread: 0.6, length: 0.12, radius: 0.012 },
}

/** On the way to looking through a scope, or there. */
export interface ScopeView {
  id: SightId
  /** 0 with the gun at rest, 1 with the eye at the glass. */
  progress: number
}

/** The ones to find and put on guns. */
export const ALL_SCOPES: readonly ScopeId[] = ['x2', 'x3', 'x4', 'x8']
/** Sights that belong to a gun. */
const BUILT_IN: Partial<Record<WeaponId, SightId>> = { launcher: 'rocket' }

/** What each gun has room for. */
const FITS: Record<WeaponId, readonly ScopeId[]> = {
  ak47: ALL_SCOPES,
  vx9: ALL_SCOPES,
  pistol: ['x2'],
  knife: [],
  launcher: [],
  sniper: ALL_SCOPES,
}

/** The scope a gun is made for. It goes on by itself when both are there. */
const MADE_FOR: Partial<Record<WeaponId, ScopeId>> = { sniper: 'x8' }

export const scopeFits = (scope: ScopeId, weapon: WeaponId) => FITS[weapon].includes(scope)
export const takesScopes = (weapon: WeaponId) => FITS[weapon].length > 0

/** Enough for all three rifles to have the same one. */
const FULL_SET = 3

/** The scopes the player carries: on the guns, and loose in the bag. */
export class ScopeKit {
  private readonly loose: Record<ScopeId, number> = { x2: 0, x3: 0, x4: 0, x8: 0 }
  private readonly fitted = new Map<WeaponId, ScopeId>()

  /** A gun got another scope, or lost it. */
  onChange?: (weapon: WeaponId) => void

  on(weapon: WeaponId): ScopeId | null {
    return this.fitted.get(weapon) ?? null
  }

  /** What the eye looks through on this weapon, or null for its iron sights. */
  sightOn(weapon: WeaponId): SightId | null {
    return this.on(weapon) ?? BUILT_IN[weapon] ?? null
  }

  count(scope: ScopeId): number {
    return this.loose[scope]
  }

  add(scope: ScopeId) {
    this.loose[scope]++
  }

  /** Take a loose one out of the bag; false if there is none. */
  remove(scope: ScopeId): boolean {
    if (this.loose[scope] <= 0) return false
    this.loose[scope]--
    return true
  }

  /** Put a loose scope on a gun. The one it had goes back into the bag. */
  fit(scope: ScopeId, weapon: WeaponId): boolean {
    if (!scopeFits(scope, weapon) || this.on(weapon) === scope || !this.remove(scope)) return false
    const old = this.on(weapon)
    if (old) this.add(old)
    this.fitted.set(weapon, scope)
    this.onChange?.(weapon)
    return true
  }

  /** Put the scope a gun is made for on it, if there is one to spare and nothing on it yet. */
  fitOwn(weapon: WeaponId) {
    const own = MADE_FOR[weapon]
    if (own && !this.on(weapon)) this.fit(own, weapon)
  }

  /** Put a gun's scope into the bag. */
  unfit(weapon: WeaponId) {
    const scope = this.on(weapon)
    if (!scope) return
    this.fitted.delete(weapon)
    this.add(scope)
    this.onChange?.(weapon)
  }

  /** Every kind for every gun; what is on the guns stays there, and the bare sniper rifle gets its own. */
  fill() {
    const used = [...this.fitted.values()]
    for (const scope of ALL_SCOPES) this.loose[scope] = Math.max(0, FULL_SET - used.filter((other) => other === scope).length)
    this.fitOwn('sniper')
  }

  /** One of each kind that isn't there at all. */
  addMissing() {
    const used = [...this.fitted.values()]
    for (const scope of ALL_SCOPES) if (!this.loose[scope] && !used.includes(scope)) this.add(scope)
    this.fitOwn('sniper')
  }

  clear() {
    const weapons = [...this.fitted.keys()]
    this.fitted.clear()
    for (const scope of ALL_SCOPES) this.loose[scope] = 0
    for (const weapon of weapons) this.onChange?.(weapon)
  }
}
