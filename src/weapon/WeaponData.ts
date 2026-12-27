export type WeaponId = 'ak47' | 'pistol' | 'knife' | 'vx9' | 'launcher' | 'sniper'
/** Guns that take the same rounds share them. */
export type AmmoKind = 'rifle' | 'pistol' | 'rocket'

import type { WeaponStance } from '../character/locomotionBindings'

type Vec3 = readonly [number, number, number]

/**
 * How a weapon is sized and held. See `weaponModel.ts` for the model's axes.
 * `scripts/models/guns.py` prints these places for the guns it makes.
 */
export interface WeaponMount {
  /** Real length in metres, whatever the character's scale. */
  length: number
  /** Point on the model that sits in the palm (model units: 1 = full length). */
  grip: Vec3
  /** Where muzzle flashes and bullets start (model units). */
  muzzle: Vec3
  /** Where spent shells leave the weapon (model units). */
  eject: Vec3
  /** How far along the weapon a scope sits (model units); its height is measured. */
  rail?: number
  /** The glass at the eye of a sight that is part of the gun: its place (model units) and radius (m). */
  eyepiece?: { at: Vec3; radius: number }
  /** Palm centre relative to the wrist, in metres. +Y points to the fingers. */
  palm: Vec3
  /** Rotation in the hand (XYZ Euler, radians). */
  rotation: Vec3
}

export interface WeaponStats {
  id: WeaponId
  name: string
  /** Which movement and arm clips go with it. */
  stance: WeaponStance
  /** What it is loaded with, or null for a blade. */
  ammo: AmmoKind | null
  /** What a shot sounds like. */
  sound: 'ak47' | 'pistol' | 'sniper' | 'rocketLaunch'
  /** Fires rockets, which hurt by blowing up, instead of bullets. */
  isLauncher?: boolean
  /** The bolt is worked by hand after each shot: seconds until that begins, and how long it takes. */
  bolt?: { delay: number; time: number }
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
  /** The cone through a scope, for a gun that is far steadier with one. */
  scopedSpread?: number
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
    stance: 'rifle',
    ammo: 'rifle',
    sound: 'ak47',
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
      length: 0.875,
      grip: [-0.182, 0.04, -0.012],
      muzzle: [0.508, 0.111, -0.012],
      eject: [-0.035, 0.123, 0.0065],
      rail: -0.086,
      palm: [0, 0.08, 0.03],
      rotation: [3.11, 0.1, -1.67],
    },
  },
  pistol: {
    id: 'pistol',
    name: 'Pistol',
    stance: 'pistol',
    ammo: 'pistol',
    sound: 'pistol',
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
      length: 0.2,
      grip: [-0.252, 0.026, 0],
      muzzle: [0.5, 0.276, 0],
      eject: [0.102, 0.339, 0.0625],
      rail: -0.039,
      palm: [0, 0.08, 0.03],
      rotation: [-2.94, 0.01, -1.65],
    },
  },
  knife: {
    id: 'knife',
    name: 'Knife',
    stance: 'knife',
    ammo: null,
    sound: 'pistol',
    modelUrl: './assets/weapons/knife.glb',
    magSize: 0,
    reserve: 0,
    // Attacks per minute: the next one starts as the last one's arm returns.
    rpm: 130,
    damage: 60,
    spread: 0,
    recoil: { yaw: 0, pitch: 0 },
    cameraShake: 0.02,
    reloadTime: 0,
    switchTime: 0.3,
    mount: {
      length: 0.3,
      grip: [-0.28, 0.0115, 0],
      muzzle: [0.5, 0.0115, 0],
      eject: [0, 0, 0],
      // Across the palm and out past the thumb; see FIST_AXIS in knifeClips.ts.
      palm: [0, 0.085, 0.035],
      rotation: [0, 0, 0.4],
    },
  },
  vx9: {
    id: 'vx9',
    name: 'VX-9',
    stance: 'rifle',
    ammo: 'rifle',
    sound: 'ak47',
    modelUrl: './assets/weapons/vx9.glb',
    magSize: 30,
    reserve: 90,
    // Faster and steadier than the AK-47, but each bullet hurts less.
    rpm: 780,
    damage: 26,
    spread: 0.009,
    recoil: { yaw: 0.0015, pitch: 0.009 },
    cameraShake: 0.04,
    reloadTime: 2.2,
    switchTime: 0.4,
    mount: {
      length: 0.748,
      grip: [-0.0884, 0.0141, 0.0104],
      muzzle: [0.5, 0.0944, 0.0104],
      eject: [-0.2676, 0.1051, 0.0398],
      rail: -0.03,
      palm: [0, 0.08, 0.03],
      rotation: [3.11, 0.1, -1.67],
    },
  },
  launcher: {
    id: 'launcher',
    name: 'M7 rocket',
    stance: 'rifle',
    ammo: 'rocket',
    sound: 'rocketLaunch',
    isLauncher: true,
    modelUrl: './assets/weapons/launcher.glb',
    magSize: 1,
    // Two in all: with one life per round, more would decide it.
    reserve: 1,
    rpm: 60,
    // Only for what it says on paper: the explosion does the harm.
    damage: 0,
    spread: 0.004,
    recoil: { yaw: 0.004, pitch: 0.05 },
    cameraShake: 0.16,
    reloadTime: 3,
    switchTime: 0.6,
    mount: {
      length: 1,
      // High enough to lie on the shoulder, beside the head.
      grip: [-0.011, -0.147, -0.03],
      muzzle: [0.5, 0.0234, 0],
      eject: [-0.5, 0.0234, 0],
      eyepiece: { at: [-0.0095, 0.1014, -0.022], radius: 0.0122 },
      palm: [0, 0.08, 0.03],
      rotation: [3.11, 0.1, -1.67],
    },
  },
  sniper: {
    id: 'sniper',
    name: 'Sniper',
    stance: 'rifle',
    ammo: 'rifle',
    sound: 'sniper',
    bolt: { delay: 0.45, time: 0.7 },
    modelUrl: './assets/weapons/sniper.glb',
    magSize: 5,
    reserve: 20,
    // One bullet at a time, but two of them stop anyone, and one to the head does.
    rpm: 45,
    damage: 90,
    // Hard to hit with from the hip, dead straight through a scope.
    spread: 0.035,
    scopedSpread: 0.0001,
    recoil: { yaw: 0.004, pitch: 0.045 },
    cameraShake: 0.12,
    reloadTime: 3.2,
    switchTime: 0.6,
    mount: {
      length: 1.05,
      grip: [-0.28, -0.01, 0],
      muzzle: [0.5, 0.055, 0],
      eject: [-0.15, 0.075, 0.02],
      rail: -0.147,
      palm: [0, 0.08, 0.03],
      rotation: [3.11, 0.1, -1.67],
    },
  },
}

/** The machine gun of a tank, which never runs out. */
export const TANK_GUN: WeaponStats = { ...WEAPONS.ak47, name: 'Machine gun', damage: 28 }
