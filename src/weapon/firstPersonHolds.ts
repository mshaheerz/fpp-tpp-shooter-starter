import type { WeaponId } from './WeaponData'

type Vec3 = readonly [number, number, number]

/** Where a gun is in front of the eye. */
export interface Placement {
  /** Middle of the right hand's grip, in metres to the right of the eye, above it and ahead of it. */
  at: Vec3
  /** Degrees that the gun is turned: muzzle up, muzzle to the left, and leaned over to the right. */
  turn: Vec3
}

export interface FirstPersonHold {
  /** Not aiming. */
  rest: Placement
  /**
   * What the eye lines up when aiming, along the gun's own axes in metres (see `weaponHolds.ts`),
   * and how far the rear one is from the eye.
   */
  sights: { rear: Vec3; front: Vec3; distance: number }
  /** Where the shoulders are, to the outside, up and ahead of the eye in metres; lower ones show more of the hands. */
  shoulders?: { right: Vec3; left: Vec3 }
  /** Where the left wrist goes to change the magazine, along the gun's axes in metres. */
  magazine: Vec3
}

/** How each gun is held in first person. The arms reach for wherever it is. A knife keeps its own clips. */
export const FIRST_PERSON_HOLDS: Partial<Record<WeaponId, FirstPersonHold>> = {
  ak47: {
    rest: { at: [0.115, -0.2, 0.3], turn: [1, 3, 0] },
    sights: { rear: [0.016, 0.1395, -0.0105], front: [0.3825, 0.1443, -0.0105], distance: 0.34 },
    magazine: [0.0, -0.1, -0.05],
  },
  vx9: {
    rest: { at: [0.115, -0.205, 0.31], turn: [1, 3, 0] },
    sights: { rear: [-0.158, 0.1421, 0.0078], front: [0.2365, 0.1455, 0.0078], distance: 0.24 },
    magazine: [-0.2, -0.1, -0.05],
  },
  pistol: {
    rest: { at: [0.085, -0.15, 0.37], turn: [2, 4, 0] },
    sights: { rear: [-0.09, 0.0757, 0], front: [0.08, 0.0757, 0], distance: 0.42 },
    shoulders: { right: [0.26, -0.3, -0.05], left: [0.08, -0.46, 0.05] },
    magazine: [-0.1, -0.13, -0.02],
  },
  launcher: {
    rest: { at: [0.16, -0.24, 0.27], turn: [1, 3, 0] },
    sights: { rear: [-0.01, 0.1015, -0.022], front: [0.1, 0.1015, -0.022], distance: 0.12 },
    // The next rocket goes in at the front.
    magazine: [0.36, -0.08, -0.05],
  },
  sniper: {
    rest: { at: [0.12, -0.185, 0.31], turn: [1, 3, 0] },
    sights: { rear: [-0.15, 0.079, -0.008], front: [0.508, 0.076, -0.008], distance: 0.3 },
    magazine: [-0.12, -0.08, -0.05],
  },
}
