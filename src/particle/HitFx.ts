import { Color, Group, Vector3 } from 'three'
import type { Surface } from '../audio/surfaces'
import { lerp } from '../common/math'
import { Puffs, type Puff } from './Puffs'
import { Streaks, type Streak } from './Streaks'

type Range = [min: number, max: number]

interface Dust extends Pick<Puff, 'color' | 'opacity'> {
  count: number
  time: Range
  /** Size (m) at the start and at the end. */
  size: Range
  speed: Range
  rise?: number
}
interface Bits extends Pick<Streak, 'color' | 'glows' | 'width' | 'stretch'> {
  count: number
  time: Range
  speed: Range
  /** 0 straight off the surface, 1 in all directions. */
  spread: number
}

const rgb = (r: number, g: number, b: number) => new Color().setRGB(r, g, b)
const SPARK = { color: rgb(1, 0.62, 0.22), glows: true }

/** What a bullet knocks out of each kind of surface, and of a body. */
const EFFECTS: Record<Surface | 'body', { dust: Dust[]; bits: Bits[] }> = {
  metal: {
    dust: [{ count: 2, time: [0.2, 0.4], size: [0.06, 0.3], speed: [0.3, 1], color: rgb(0.6, 0.6, 0.6), opacity: 0.35 }],
    bits: [
      { count: 16, time: [0.12, 0.42], speed: [3, 12], width: 0.007, stretch: 0.028, spread: 0.75, ...SPARK },
      { count: 1, time: [0.05, 0.07], speed: [0, 0.1], width: 0.16, stretch: 0, spread: 1, color: rgb(1, 0.8, 0.5), glows: true },
    ],
  },
  concrete: {
    dust: [
      { count: 4, time: [0.5, 1.1], size: [0.1, 0.62], speed: [0.8, 3], color: rgb(0.6, 0.58, 0.54), opacity: 0.6 },
      { count: 1, time: [0.9, 1.5], size: [0.15, 0.8], speed: [0.2, 0.6], color: rgb(0.62, 0.6, 0.56), opacity: 0.35, rise: 0.12 },
    ],
    bits: [
      { count: 9, time: [0.4, 0.8], speed: [1.5, 6], width: 0.016, stretch: 0.005, spread: 0.7, color: rgb(0.42, 0.4, 0.37) },
      { count: 3, time: [0.08, 0.2], speed: [4, 10], width: 0.005, stretch: 0.02, spread: 0.6, ...SPARK },
    ],
  },
  wood: {
    dust: [{ count: 3, time: [0.4, 0.8], size: [0.08, 0.42], speed: [0.5, 1.8], color: rgb(0.48, 0.38, 0.26), opacity: 0.5 }],
    bits: [{ count: 12, time: [0.4, 0.9], speed: [1.5, 6.5], width: 0.011, stretch: 0.016, spread: 0.7, color: rgb(0.62, 0.44, 0.24) }],
  },
  sand: {
    dust: [{ count: 5, time: [0.5, 1.1], size: [0.12, 0.75], speed: [1, 3.4], color: rgb(0.56, 0.46, 0.32), opacity: 0.6 }],
    bits: [{ count: 10, time: [0.4, 0.8], speed: [1.5, 5], width: 0.014, stretch: 0.006, spread: 0.6, color: rgb(0.4, 0.31, 0.2) }],
  },
  grass: {
    dust: [{ count: 3, time: [0.4, 0.9], size: [0.1, 0.55], speed: [0.8, 2.8], color: rgb(0.36, 0.3, 0.2), opacity: 0.55 }],
    bits: [
      { count: 9, time: [0.4, 0.8], speed: [1.5, 5], width: 0.016, stretch: 0.006, spread: 0.6, color: rgb(0.2, 0.14, 0.08) },
      { count: 5, time: [0.4, 0.9], speed: [1, 4], width: 0.012, stretch: 0.012, spread: 0.8, color: rgb(0.24, 0.36, 0.1) },
    ],
  },
  body: {
    dust: [
      { count: 5, time: [0.25, 0.5], size: [0.1, 0.55], speed: [0.6, 2.4], color: rgb(0.4, 0.012, 0.012), opacity: 0.85 },
      { count: 2, time: [0.5, 0.9], size: [0.12, 0.8], speed: [0.3, 1], color: rgb(0.34, 0.02, 0.02), opacity: 0.45 },
    ],
    bits: [
      { count: 16, time: [0.35, 0.75], speed: [1.2, 5.5], width: 0.018, stretch: 0.014, spread: 0.85, color: rgb(0.4, 0.004, 0.004) },
      { count: 7, time: [0.12, 0.25], speed: [4, 9], width: 0.01, stretch: 0.03, spread: 0.5, color: rgb(0.45, 0.008, 0.008) },
    ],
  },
}

const _direction = new Vector3()
const _at = new Vector3()
const between = ([min, max]: Range) => lerp(min, max, Math.random())

/** Off the surface, somewhat to the side. */
function scatter(normal: Vector3, spread: number): Vector3 {
  _direction.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(spread)
  return _direction.add(normal).normalize()
}

/** Blood is drawn larger from farther away than this (m), up to so many times, or nobody would see it. */
const BLOOD_NEAR = 10
const BLOOD_LARGEST = 3

/** What is seen where a bullet hits. */
export class HitFx {
  readonly object = new Group()
  /** Where the player looks from. */
  readonly eye = new Vector3()
  private readonly puffs = new Puffs(160)
  private readonly streaks = new Streaks(420)

  constructor() {
    this.object.add(this.puffs.object, this.streaks.object)
  }

  spawn(point: Vector3, normal: Vector3, surface: Surface | 'body') {
    const { dust, bits } = EFFECTS[surface]
    const scale = surface === 'body' ? Math.min(BLOOD_LARGEST, Math.max(1, this.eye.distanceTo(point) / BLOOD_NEAR)) : 1
    _at.copy(point).addScaledVector(normal, 0.015)
    for (const { count, time, size, speed, color, opacity, rise } of dust) {
      for (let i = 0; i < count; i++) {
        const seconds = between(time)
        this.puffs.add(_at, scatter(normal, 0.45).multiplyScalar(between(speed)), {
          time: seconds, size: [size[0] * scale, size[1] * scale * (0.7 + 0.6 * Math.random())], color, opacity, drag: 4.5, rise, fade: [0.02, seconds * 0.8],
        })
      }
    }
    for (const { count, time, speed, spread, width, ...look } of bits) {
      for (let i = 0; i < count; i++) this.streaks.add(_at, scatter(normal, spread).multiplyScalar(between(speed)), { ...look, width: width * scale, time: between(time) })
    }
  }

  /** How bright it is outside, 0 to 1. */
  set light(light: number) {
    this.puffs.light = this.streaks.light = light
  }

  update(dt: number) {
    this.puffs.update(dt)
    this.streaks.update(dt)
  }
}
