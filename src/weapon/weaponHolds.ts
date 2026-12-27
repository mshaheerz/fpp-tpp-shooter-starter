import type { WeaponId } from './WeaponData'

type Vec3 = readonly [number, number, number]

/**
 * Where a hand closes around a weapon. Places are in metres from the middle of
 * the model, along its own axes: +X to the muzzle, +Y up, +Z to its right.
 */
export interface HandHold {
  /** Around a grip that stands up, or from below around a part that lies along the barrel. */
  kind: 'grip' | 'below'
  /** Middle of the part that is held. */
  at: Vec3
  /** Half of its width (Z), and half of its depth: along the barrel for a grip, up for the other. */
  half: readonly [width: number, depth: number]
  /** For a grip, how far (radians) its lower end leans back. */
  lean?: number
  /** How far (radians) the hand is turned around the part: a grip hand to the back, a hand below to the left side. */
  around?: number
  /** How far (radians) the fingers of a hand below point ahead instead of across. */
  ahead?: number
  /** What the thumb points at. */
  thumb: Vec3
  /** Where the tip of the index finger lies, straight along the gun above the trigger. */
  index?: Vec3
}

export interface WeaponHold {
  /**
   * Which side of the stock the right forearm passes, and how far (sine of the angle) it leans that way at least.
   * More than the forearm does while aiming would move the sights.
   */
  forearm?: { side: Vec3; lean: number }
  right: HandHold
  left: HandHold
}


/** How both hands hold each gun. A knife keeps the hands of its own clips. */
export const WEAPON_HOLDS: Partial<Record<WeaponId, WeaponHold>> = {
  ak47: {
    forearm: { side: [0, -0.866, 0.5], lean: 0.73 },
    right: { kind: 'grip', at: [-0.158, 0.035, -0.01], half: [0.015, 0.021], lean: 0.34, thumb: [-0.132, 0.05, -0.037], index: [-0.072, 0.063, 0.012] },
    left: { kind: 'below', at: [0.15, 0.087, -0.01], half: [0.0215, 0.023], thumb: [0.215, 0.104, -0.04] },
  },
  vx9: {
    forearm: { side: [0, -0.707, 0.707], lean: 0.74 },
    right: { kind: 'grip', at: [-0.068, 0.003, 0.008], half: [0.016, 0.0225], lean: 0.28, thumb: [-0.036, 0.022, -0.02], index: [0.02, 0.036, 0.034] },
    left: { kind: 'below', at: [0.215, 0.07, 0.008], half: [0.0195, 0.022], thumb: [0.287, 0.084, -0.02] },
  },
  pistol: {
    right: { kind: 'grip', at: [-0.05, -0.006, 0], half: [0.0145, 0.0245], lean: 0, around: 0.35, thumb: [-0.015, 0.03, -0.026], index: [0.038, 0.028, 0.02] },
    left: { kind: 'grip', at: [-0.026, -0.028, 0], half: [0.015, 0.024], lean: -0.3, around: -0.12, thumb: [0.005, 0.022, -0.03] },
  },
  launcher: {
    // The tube lies on the shoulder.
    forearm: { side: [0, -1, 0], lean: 0.4 },
    right: { kind: 'grip', at: [-0.015, -0.077, 0], half: [0.0163, 0.0225], lean: 0.28, thumb: [0.018, -0.052, -0.028], index: [0.073, -0.044, 0.028] },
    left: { kind: 'grip', at: [0.2265, -0.075, 0], half: [0.0145, 0.017], lean: 0.04, thumb: [0.245, -0.045, 0.028] },
  },
  sniper: {
    forearm: { side: [0, -0.707, 0.707], lean: 0.76 },
    right: { kind: 'grip', at: [-0.312, 0.01, -0.0085], half: [0.014, 0.02], lean: 0.5, around: 0.35, thumb: [-0.27, 0.03, -0.034], index: [-0.225, 0.038, 0.014] },
    left: { kind: 'below', at: [0.06, 0.056, -0.0085], half: [0.013, 0.02], thumb: [0.132, 0.058, -0.03] },
  },
}
