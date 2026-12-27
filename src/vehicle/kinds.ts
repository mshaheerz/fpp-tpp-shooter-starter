/** A box of the body that things run into: half its width, then its height above the ground and its place along the vehicle, from and to. */
export type BodyBox = [half: number, bottom: number, top: number, back: number, front: number]

export interface Cannon {
  /** Seconds between two shots of the cannon, and between two rounds of the machine gun. */
  reload: number
  burst: number
  /** Where the turret turns, and where the barrel tips, seen from the turret. */
  turret: [y: number, z: number]
  hinge: [y: number, z: number]
  /** Ends of the barrel and the machine gun, seen from the hinge. */
  muzzle: number
  gun: [x: number, y: number, z: number]
  /** Radians per second, and how far the barrel tips down and up. */
  turnSpeed: number
  tipSpeed: number
  tip: [down: number, up: number]
}

/** Sizes are in metres, from the ground under the middle of the vehicle. */
export interface VehicleKind {
  name: string
  model: 'suv' | 'pickup' | 'sports' | 'van' | 'sedan' | 'race' | 'truck' | 'armoured' | 'tank'
  /** Neighbours of the same kind differ. */
  colors: number[]
  /** Half the width, height and length of the whole, and the height of its middle. */
  half: [number, number, number]
  middle: number
  boxes: BodyBox[]
  /** Places of the axles, front to back, and how many of them steer. */
  axles: number[]
  steered: number
  /** Distance of the wheels from the middle. */
  track: number
  wheelRadius: number
  mass: number
  /** How fast it gains speed (m/s²), and the fastest it goes (m/s). */
  push: number
  topSpeed: number
  reverseSpeed: number
  /** How well the tyres hold, and how far the wheels turn (radians). */
  grip: number
  steerAngle: number
  stiffness: number
  health: number
  /** Share of the damage by bullets that gets through its skin. */
  armour: number
  /** Share of the damage to the driver that the vehicle takes instead. */
  shelter: number
  /** How high its engine sounds. */
  pitch: number
  /** Where the camera follows it (m). */
  view: { distance: number; height: number }
  /** Turns on the spot with its tracks. */
  tracked?: boolean
  cannon?: Cannon
}

type Given = Omit<VehicleKind, 'half' | 'middle' | 'steered' | 'grip' | 'steerAngle' | 'stiffness' | 'armour' | 'shelter' | 'pitch' | 'view' | 'reverseSpeed' | 'health'>
  & Partial<VehicleKind>

function kind(given: Given): VehicleKind {
  const { boxes } = given
  const bottom = Math.min(...boxes.map(([, y]) => y))
  const top = Math.max(...boxes.map(([, , y]) => y))
  const width = Math.max(...boxes.map(([half]) => half))
  const length = Math.max(...boxes.map(([, , , back, front]) => Math.max(front, -back)))
  return {
    half: [width, (top - bottom) / 2, length], middle: (top + bottom) / 2,
    steered: 1, grip: 1.7, steerAngle: 0.6, stiffness: 32, reverseSpeed: 7, health: 320, armour: 1, shelter: 0.5, pitch: 1, view: { distance: 6.5, height: 1.5 },
    ...given,
  }
}

/** The order is the same on every computer of an online match. */
export const VEHICLE_KINDS: VehicleKind[] = [
  kind({
    name: 'SUV', model: 'suv', colors: [0x55624a, 0x8c8577, 0x26323f, 0xb8b4a8],
    boxes: [[0.96, 0.32, 1.12, -2.3, 2.3], [0.84, 1.12, 1.92, -2.2, 0.95]],
    axles: [1.43, -1.4], track: 0.8, wheelRadius: 0.4, mass: 1900, push: 7, topSpeed: 21,
  }),
  kind({
    name: 'pickup', model: 'pickup', colors: [0x8e2f24, 0x35516b, 0xd0cdc4, 0x3b3f42],
    boxes: [[0.97, 0.34, 1.1, -2.65, 2.65], [0.84, 1.1, 1.86, -0.75, 1.15]],
    axles: [1.68, -1.6], track: 0.81, wheelRadius: 0.4, mass: 2000, push: 7.2, topSpeed: 22,
  }),
  kind({
    name: 'sports car', model: 'sports', colors: [0xc4501c, 0x1c4f8f, 0xd9b526, 0x8d9296],
    boxes: [[0.95, 0.2, 0.84, -2.2, 2.2], [0.76, 0.84, 1.24, -1.5, 0.85]],
    axles: [1.34, -1.3], track: 0.8, wheelRadius: 0.34, mass: 1350, push: 9.5, topSpeed: 29, grip: 2, pitch: 1.15, steerAngle: 0.55, view: { distance: 6, height: 1.25 },
  }),
  kind({
    name: 'van', model: 'van', colors: [0xd8d6cf, 0x3f6276, 0x7a2f2a, 0x4d5648],
    boxes: [[0.98, 0.28, 2.2, -2.6, 1.3], [0.96, 0.28, 1.2, 1.3, 2.6]],
    axles: [1.72, -1.6], track: 0.82, wheelRadius: 0.35, mass: 2100, push: 5.8, topSpeed: 19, pitch: 0.95, view: { distance: 7, height: 1.7 },
  }),
  kind({
    name: 'sedan', model: 'sedan', colors: [0x27435e, 0x9a9c9c, 0x5c1f22, 0x1f2224],
    boxes: [[0.91, 0.22, 0.95, -2.35, 2.35], [0.72, 0.95, 1.46, -1.75, 1]],
    axles: [1.42, -1.38], track: 0.77, wheelRadius: 0.335, mass: 1500, push: 7.6, topSpeed: 24, grip: 1.8,
  }),
  kind({
    name: 'race car', model: 'race', colors: [0xd9dcde, 0xb3261e, 0x1f56a8, 0x2c8a4b, 0xe0a81c],
    boxes: [[0.99, 0.14, 0.8, -2.3, 2.35], [0.72, 0.8, 1.17, -1.4, 0.75]],
    axles: [1.38, -1.34], track: 0.82, wheelRadius: 0.345, mass: 1200, push: 12, topSpeed: 35, grip: 2.5, steerAngle: 0.5, pitch: 1.3, view: { distance: 6, height: 1.25 },
  }),
  kind({
    name: 'army truck', model: 'truck', colors: [0x4d5238],
    boxes: [[1.2, 0.5, 1.45, -3.45, 3.4], [1.17, 1.45, 2.85, -3.45, 0.55], [1.05, 1.45, 2.5, 0.55, 1.65]],
    axles: [2.35, -1.2, -2.5], track: 0.98, wheelRadius: 0.52, mass: 6500, push: 4.6, topSpeed: 17, reverseSpeed: 5, steerAngle: 0.55, health: 480, armour: 0.8,
    pitch: 0.72, view: { distance: 9, height: 2.3 },
  }),
  kind({
    name: 'armoured car', model: 'armoured', colors: [0x6a6448, 0x55594a],
    boxes: [[1.16, 0.5, 1.4, -2.65, 2.65], [1, 1.4, 2.3, -2.55, 1.2]],
    axles: [1.72, -1.6], track: 0.98, wheelRadius: 0.53, mass: 5200, push: 5.6, topSpeed: 20, steerAngle: 0.58, health: 700, armour: 0.3, shelter: 0.9,
    pitch: 0.8, view: { distance: 7.8, height: 1.9 },
  }),
  kind({
    name: 'tank', model: 'tank', colors: [0xffffff],
    boxes: [[1.62, 0.42, 1.42, -2.95, 2.9], [1.1, 1.42, 2.2, -1.5, 1.35]],
    axles: [1.85, 1.1, 0.35, -0.4, -1.15, -1.9], steered: 0, track: 1.3, wheelRadius: 0.34, mass: 24000, push: 4.5, topSpeed: 11, reverseSpeed: 6, stiffness: 26, grip: 1.6,
    health: 1100, armour: 0.03, shelter: 1, pitch: 0.55, view: { distance: 9.5, height: 2.7 }, tracked: true,
    cannon: {
      reload: 3.2, burst: 0.1, turret: [1.45, 0], hinge: [0.36, 1.12], muzzle: 3.75, gun: [-0.3, 0.02, 0.55],
      turnSpeed: 0.95, tipSpeed: 0.55, tip: [-0.14, 0.36],
    },
  }),
]
