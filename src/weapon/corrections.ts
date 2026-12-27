import { Euler, Quaternion, Vector3 } from 'three'
import file from './corrections.json'
import type { WeaponId } from './WeaponData'

type Vec3 = [number, number, number]

/**
 * What can be corrected by hand on the Studio's Guns page: the gun in first
 * person at rest and while aiming, the gun as others see it, and each hand on it.
 */
export type CorrectedPart = 'rest' | 'aim' | 'third' | 'right' | 'left'

export interface Correction {
  /** Centimetres to the right, up and ahead. */
  move: Vec3
  /** Degrees: front up, front to the left, and leaned over to the right. */
  turn: Vec3
}

export type Corrections = Partial<Record<WeaponId, Partial<Record<CorrectedPart, Correction>>>>

/** Saved by the Studio in `corrections.json`, and changed there while it is open. */
export const corrections = file as unknown as Corrections

// An open game shows what the Studio saves without starting again.
if (import.meta.hot) {
  import.meta.hot.accept('./corrections.json', (changed) => {
    if (!changed) return
    for (const id of Object.keys(corrections) as WeaponId[]) delete corrections[id]
    Object.assign(corrections, changed.default)
  })
}

const DEG = Math.PI / 180
const _euler = new Euler()

/** Add a correction to a place and a rotation in a space where +X is right, +Y up and -Z ahead. */
export function correctView(id: WeaponId, part: CorrectedPart, at: Vector3, turn: Quaternion, share = 1) {
  const change = corrections[id]?.[part]
  if (!change || share <= 0) return
  const { move: [right, up, ahead], turn: [rise, left, over] } = change
  at.x += right * 0.01 * share
  at.y += up * 0.01 * share
  at.z -= ahead * 0.01 * share
  turn.multiply(_turn.setFromEuler(_euler.set(rise * DEG * share, left * DEG * share, -over * DEG * share, 'YXZ')))
}

/** The same along a gun's own axes: +X ahead, +Y up, +Z right. */
export function correctOnGun(id: WeaponId, part: CorrectedPart, at: Vector3, turn: Quaternion, share = 1) {
  const change = corrections[id]?.[part]
  if (!change || share <= 0) return
  const { move: [right, up, ahead], turn: [rise, left, over] } = change
  at.add(_move.set(ahead, up, right).multiplyScalar(0.01 * share))
  turn.premultiply(_turn.setFromEuler(_euler.set(over * DEG * share, left * DEG * share, rise * DEG * share, 'YZX')))
}

const _turn = new Quaternion()
const _move = new Vector3()
