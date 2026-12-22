import { clamp, lerp } from '../common/math'

/**
 * Every sound except the gunshots is generated here, so the game needs no
 * further sound files. Each function returns samples with a peak of about 1;
 * `soundBank.ts` sets how loud they play.
 */
export type Samples = Float32Array<ArrayBuffer>

const TAU = Math.PI * 2

/** Repeatable noise source, so a sound is the same on every visit. */
function createRandom(seed: number) {
  let state = (seed * 2654435761) >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 2147483648 - 1
  }
}

/** Fades from 1 toward 0; at `length` seconds about 5% is left. */
const decay = (t: number, length: number) => (t < 0 ? 0 : Math.exp((-3 * t) / length))

class Sound {
  readonly data: Samples
  private readonly random: () => number

  constructor(
    readonly rate: number,
    seconds: number,
    seed = 1,
  ) {
    this.data = new Float32Array(Math.ceil(rate * seconds))
    this.random = createRandom(seed)
  }

  /** A tone that slides from `from` to `to` hertz while fading out. */
  tone(at: number, length: number, from: number, to: number, gain: number, attack = 0.002) {
    let phase = 0
    this.each(at, length * 1.6, (t) => {
      phase += (TAU * lerp(from, to, Math.min(1, t / length))) / this.rate
      return Math.sin(phase) * gain * decay(t, length) * Math.min(1, t / attack)
    })
    return this
  }

  /** Noise between `low` and `high` hertz; `shape` sets loudness over time. */
  noise(at: number, seconds: number, low: number, high: number, gain: number, shape: (t: number) => number) {
    const a = 1 - Math.exp((-TAU * high) / this.rate)
    const b = 1 - Math.exp((-TAU * low) / this.rate)
    let l1 = 0
    let l2 = 0
    let h1 = 0
    this.each(at, seconds, (t) => {
      l1 += (this.random() - l1) * a
      l2 += (l1 - l2) * a
      h1 += (l2 - h1) * b
      // Narrower bands hold less energy, so make up for it.
      return (l2 - h1) * gain * (1 + (0.35 * this.rate) / high / 6) * shape(t)
    })
    return this
  }

  /** Short struck-metal sound, for magazines, bolts and spent shells. */
  metal(at: number, pitch: number, length: number, gain: number) {
    for (const [ratio, level] of [[1, 1], [1.52, 0.7], [2.31, 0.5], [3.17, 0.3]] as const) {
      this.tone(at, length / Math.sqrt(ratio), pitch * ratio, pitch * ratio * 0.995, gain * level, 0.0005)
    }
    return this.noise(at, length, 1500, 9000, gain * 0.9, (t) => decay(t, length * 0.35))
  }

  /** Scale to full level and fade the last few milliseconds to avoid a click. */
  finish(): Samples {
    let peak = 0
    for (const sample of this.data) peak = Math.max(peak, Math.abs(sample))
    const gain = peak > 0 ? 0.95 / peak : 0
    const fade = Math.floor(this.rate * 0.004)
    const { length } = this.data
    for (let i = 0; i < length; i++) this.data[i] *= gain * Math.min(1, (length - 1 - i) / fade)
    return this.data
  }

  private each(at: number, seconds: number, sample: (t: number) => number) {
    const start = Math.floor(at * this.rate)
    const end = Math.min(this.data.length, start + Math.ceil(seconds * this.rate))
    for (let i = start; i < end; i++) this.data[i] += sample((i - start) / this.rate)
  }
}

export function footstep(rate: number, variant: number): Samples {
  const pitch = 1 + (variant - 1.5) * 0.07
  return new Sound(rate, 0.2, 10 + variant)
    .tone(0, 0.06, 115 * pitch, 60, 0.8)
    .noise(0, 0.09, 180, 1100 * pitch, 0.9, (t) => decay(t, 0.045))
    .noise(0.035, 0.12, 1400, 4200, 0.16, (t) => Math.min(1, t / 0.01) * decay(t, 0.07))
    .finish()
}

export function landing(rate: number): Samples {
  return new Sound(rate, 0.4, 20)
    .tone(0, 0.16, 105, 42, 1)
    .noise(0, 0.2, 120, 900, 0.8, (t) => decay(t, 0.09))
    .noise(0.05, 0.22, 1200, 4000, 0.15, (t) => decay(t, 0.12))
    .finish()
}

/** Clothing and gear moving. */
export function rustle(rate: number, variant: number): Samples {
  return new Sound(rate, 0.26, 30 + variant)
    .noise(0, 0.24, 500, 3200, 1, (t) => Math.sin(Math.min(1, t / 0.24) * Math.PI) ** 2)
    .finish()
}

export function bulletHitBody(rate: number, variant: number): Samples {
  return new Sound(rate, 0.25, 40 + variant)
    .tone(0, 0.09, 190, 70, 1)
    .noise(0, 0.14, 250, 2200, 0.9, (t) => decay(t, 0.05))
    .finish()
}

export function bulletHitWall(rate: number, variant: number): Samples {
  return new Sound(rate, 0.3, 50 + variant)
    .noise(0, 0.05, 900, 9000, 1, (t) => decay(t, 0.02))
    .noise(0.01, 0.28, 400, 3000 + variant * 500, 0.35, (t) => decay(t, 0.14))
    .tone(0, 0.05, 420, 160, 0.4)
    .finish()
}

/** A round passing close by. */
export function bulletPass(rate: number, variant: number): Samples {
  return new Sound(rate, 0.24, 60 + variant)
    .noise(0, 0.03, 2500, 12000, 1, (t) => decay(t, 0.012))
    .noise(0, 0.22, 1200, 5000, 0.5, (t) => decay(t, 0.13))
    .finish()
}

export function collapse(rate: number): Samples {
  return new Sound(rate, 1.1, 70)
    .tone(0, 0.12, 150, 60, 0.7)
    .noise(0, 0.25, 300, 2000, 0.35, (t) => decay(t, 0.15))
    .tone(0.42, 0.2, 90, 38, 1)
    .noise(0.42, 0.3, 120, 800, 0.9, (t) => decay(t, 0.12))
    .noise(0.62, 0.3, 200, 1500, 0.4, (t) => decay(t, 0.12))
    .finish()
}

/** Low swell heard when the player dies. */
export function playerDeath(rate: number): Samples {
  return new Sound(rate, 2, 71)
    .tone(0, 1.1, 120, 32, 1, 0.01)
    .tone(0, 0.9, 181, 48, 0.4, 0.01)
    .noise(0, 1.4, 60, 420, 0.7, (t) => decay(t, 0.8))
    .finish()
}

export function heartbeat(rate: number): Samples {
  return new Sound(rate, 0.5, 72).tone(0, 0.12, 66, 44, 1, 0.012).tone(0.2, 0.13, 58, 40, 0.75, 0.012).finish()
}

export function dryFire(rate: number): Samples {
  return new Sound(rate, 0.12, 80).metal(0, 1700, 0.02, 0.6).metal(0.03, 2300, 0.03, 1).finish()
}

export function magazineOut(rate: number): Samples {
  return new Sound(rate, 0.3, 81)
    .metal(0, 1500, 0.03, 0.8)
    .noise(0.03, 0.2, 700, 3500, 0.5, (t) => Math.min(1, t / 0.03) * decay(t, 0.13))
    .finish()
}

export function magazineIn(rate: number): Samples {
  return new Sound(rate, 0.3, 82)
    .noise(0, 0.09, 700, 3000, 0.35, (t) => t / 0.09)
    .metal(0.09, 1050, 0.05, 1)
    .tone(0.09, 0.05, 240, 120, 0.8)
    .finish()
}

export function bolt(rate: number): Samples {
  return new Sound(rate, 0.34, 83)
    .metal(0, 1900, 0.04, 0.7)
    .noise(0.02, 0.1, 1200, 5000, 0.3, () => 1)
    .metal(0.14, 1350, 0.06, 1)
    .finish()
}

export function shellDrop(rate: number, variant: number): Samples {
  const pitch = 3600 + variant * 420
  return new Sound(rate, 0.36, 84 + variant)
    .metal(0, pitch, 0.07, 1)
    .metal(0.11, pitch * 1.06, 0.05, 0.5)
    .metal(0.19, pitch * 1.1, 0.04, 0.25)
    .finish()
}

export function bladeSwing(rate: number): Samples {
  return new Sound(rate, 0.26, 90)
    .noise(0, 0.24, 700, 3800, 1, (t) => Math.sin(Math.min(1, t / 0.24) * Math.PI) ** 3)
    .finish()
}

export function hitMarker(rate: number): Samples {
  return new Sound(rate, 0.08, 91)
    .tone(0, 0.03, 2100, 1700, 1, 0.0005)
    .noise(0, 0.02, 2500, 9000, 0.5, (t) => decay(t, 0.01))
    .finish()
}

export function killConfirm(rate: number): Samples {
  return new Sound(rate, 0.3, 92)
    .tone(0, 0.05, 1500, 1300, 0.8, 0.0005)
    .tone(0.07, 0.16, 880, 860, 1, 0.001)
    .tone(0.07, 0.12, 1320, 1290, 0.5, 0.001)
    .finish()
}

export function uiMove(rate: number): Samples {
  return new Sound(rate, 0.06, 93).tone(0, 0.025, 720, 560, 1, 0.001).finish()
}

export function uiSelect(rate: number): Samples {
  return new Sound(rate, 0.22, 94)
    .metal(0, 620, 0.03, 0.4)
    .tone(0, 0.05, 440, 440, 0.8)
    .tone(0.05, 0.12, 660, 660, 1)
    .finish()
}

export function uiBack(rate: number): Samples {
  return new Sound(rate, 0.18, 95).tone(0, 0.05, 520, 520, 0.8).tone(0.045, 0.09, 390, 380, 1).finish()
}

/** A short brass-like phrase; `notes` are [start, hertz, length]. */
function phrase(rate: number, seconds: number, notes: Array<[number, number, number]>): Samples {
  const sound = new Sound(rate, seconds, 96)
  for (const [at, pitch, length] of notes) {
    for (const [harmonic, level] of [[1, 1], [2, 0.5], [3, 0.3], [4, 0.14]] as const) {
      sound.tone(at, length, pitch * harmonic, pitch * harmonic, level * 0.5, 0.012)
      sound.tone(at, length, pitch * harmonic * 1.004, pitch * harmonic * 1.004, level * 0.35, 0.02)
    }
  }
  return sound.finish()
}

export const roundStart = (rate: number) => phrase(rate, 1, [[0, 196, 0.16], [0.16, 294, 0.6]])
export const countdownTick = (rate: number) => phrase(rate, 0.25, [[0, 220, 0.12]])
export const roundWon = (rate: number) =>
  phrase(rate, 1.7, [[0, 262, 0.18], [0.15, 330, 0.18], [0.3, 392, 0.2], [0.47, 523, 1]])
export const roundLost = (rate: number) =>
  phrase(rate, 1.7, [[0, 262, 0.25], [0.24, 233, 0.25], [0.48, 175, 1.1]])

/** Seamless wind loop. */
export function wind(rate: number): Samples {
  const seconds = 9
  const overlap = 1.5
  const sound = new Sound(rate, seconds + overlap, 97)
    .noise(0, seconds + overlap, 60, 380, 1, (t) => 0.6 + 0.3 * Math.sin((TAU * t) / 4.5) + 0.1 * Math.sin((TAU * t) / 1.8))
    .noise(0, seconds + overlap, 500, 1600, 0.16, (t) => 0.4 + 0.4 * Math.sin((TAU * t) / 3 + 1))
    .finish()
  // Blend the extra tail into the start so the end runs into the beginning.
  const length = Math.floor(rate * seconds)
  const blend = Math.floor(rate * overlap)
  const loop = sound.slice(0, length)
  for (let i = 0; i < blend; i++) {
    const t = clamp(i / blend, 0, 1)
    loop[i] = sound[i] * Math.sqrt(t) + sound[length + i] * Math.sqrt(1 - t)
  }
  return loop
}

/** Echo of a wide outdoor space, used to give gunshots a tail. */
export function outdoorEcho(rate: number): Samples {
  return new Sound(rate, 1.3, 98).noise(0.03, 1.25, 150, 2600, 1, (t) => decay(t, 0.75)).finish()
}
