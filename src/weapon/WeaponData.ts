export type WeaponId = 'ak47' | 'pistol' | 'knife'

type Vec3 = readonly [number, number, number]

/** How a weapon is sized and held. See `weaponModel.ts` for the model's axes. */
export interface WeaponMount {
  /** Real length in metres, whatever the character's scale. */
  length: number
  /** Point on the model that sits in the palm (model units: 1 = full length). */
  grip: Vec3
  /** Where muzzle flashes and bullets start (model units). */
  muzzle: Vec3
  /** Where spent shells leave the weapon (model units). */
  eject: Vec3
  /** Palm centre relative to the wrist, in metres. +Y points to the fingers. */
  palm: Vec3
  /** Rotation in the hand (XYZ Euler, radians). */
  rotation: Vec3
}

export interface WeaponStats {
  id: WeaponId
  name: string
  /** Path to the GLB model (under public/assets/weapons/). */
  modelUrl: string
  magSize: number
  reserve: number
  /** Rounds per minute. */
  rpm: number
  /** Damage per body shot. */
  damage: number
  /** Cone half-angle in radians for hipfire spread. */
  spread: number
  /** Recoil applied each shot (yaw + pitch radians). */
  recoil: { yaw: number; pitch: number }
  /** Camera shake amount per shot. */
  cameraShake: number
  reloadTime: number
  switchTime: number
  mount: WeaponMount
}

// The rotations point the barrel along the character's aim in the Mixamo aim,
// fire and strafe poses. Tune them live with the weapon debugger (`?debug`).
export const WEAPONS: Record<WeaponId, WeaponStats> = {
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    modelUrl: './assets/weapons/ak47.glb',
    magSize: 30,
    reserve: 90,
    rpm: 600,
    damage: 35,
    spread: 0.012,
    recoil: { yaw: 0.0015, pitch: 0.013 },
    cameraShake: 0.05,
    reloadTime: 2.4,
    switchTime: 0.4,
    mount: {
      length: 0.7,
      grip: [-0.42, -0.02, 0],
      muzzle: [0.5, 0.11, 0],
      eject: [-0.1, 0.13, 0.03],
      palm: [0, 0.08, 0.03],
      rotation: [3.11, 0.1, -1.67],
    },
  },
  pistol: {
    id: 'pistol',
    name: 'Pistol',
    modelUrl: './assets/weapons/pistol.glb',
    magSize: 15,
    reserve: 60,
    rpm: 360,
    damage: 24,
    spread: 0.008,
    recoil: { yaw: 0.001, pitch: 0.018 },
    cameraShake: 0.04,
    reloadTime: 1.6,
    switchTime: 0.3,
    mount: {
      length: 0.21,
      grip: [-0.32, 0, 0],
      muzzle: [0.5, 0.22, 0],
      eject: [0.1, 0.28, 0.05],
      palm: [0, 0.08, 0.03],
      rotation: [-2.94, 0.01, -1.65],
    },
  },
  knife: {
    id: 'knife',
    name: 'Knife',
    modelUrl: './assets/weapons/knife.glb',
    magSize: 0,
    reserve: 0,
    // Cooldown between successive stabs in melee mode. Paired with the
    // playArmAction() speed=1.8 multiplier in WeaponLogicSystem so the next
    // stab triggers near the end of the previous one's outward motion.
    rpm: 150,
    damage: 60,
    spread: 0,
    recoil: { yaw: 0, pitch: 0 },
    cameraShake: 0.02,
    reloadTime: 0,
    switchTime: 0.3,
    mount: {
      length: 0.3,
      grip: [-0.28, 0, 0],
      muzzle: [0.5, 0, 0],
      eject: [0, 0, 0],
      palm: [0.01, 0.08, 0.03],
      rotation: [-0.105, -0.532, 1.213],
    },
  },
}
