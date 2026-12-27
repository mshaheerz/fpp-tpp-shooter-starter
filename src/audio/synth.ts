import { lerp } from '../common/math'

/**
 * The interface sounds, the heartbeat and explosions are generated here;
 * everything else in the world is a recording. Each function returns samples with a peak of about 1;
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

/** Low swell heard when the player dies. */
export function playerDeath(rate: number): Samples {
  return new Sound(rate, 2, 71)
    .tone(0, 1.1, 120, 32, 1, 0.01)
    .tone(0, 0.9, 181, 48, 0.4, 0.01)
    .noise(0, 1.4, 60, 420, 0.7, (t) => decay(t, 0.8))
    .finish()
}

/** A body scraping over the ground, slower and slower. */
export function slide(rate: number): Samples {
  const shape = (t: number) => Math.min(1, t / 0.05) * Math.max(0, 1 - t / 0.95) ** 1.5 * (0.8 + 0.2 * Math.sin(t * 61) * Math.sin(t * 37))
  return new Sound(rate, 1, 79)
    .noise(0, 1, 250, 2200, 1, shape)
    .noise(0, 1, 60, 400, 0.5, shape)
    .finish()
}

/** A sharp crack, a deep thump, and a rumble that rolls away with falling debris. */
export function explosion(rate: number): Samples {
  const sound = new Sound(rate, 3.2, 73)
    .noise(0, 0.12, 400, 9000, 1.1, (t) => decay(t, 0.05))
    .tone(0, 0.55, 95, 26, 1.5, 0.003)
    .noise(0, 0.9, 40, 900, 1.5, (t) => Math.min(1, t / 0.004) * decay(t, 0.45))
    .noise(0.03, 3, 25, 260, 1.3, (t) => Math.min(1, t / 0.06) * decay(t, 1.9))
  for (const at of [0.55, 0.78, 0.9, 1.15, 1.32, 1.6]) {
    sound.noise(at, 0.12, 900, 5000, 0.12, (t) => decay(t, 0.05))
  }
  return sound.finish()
}

/** A rocket leaves its tube: a hollow pop, the roar of the motor, and a hiss that flies away. */
export function rocketLaunch(rate: number): Samples {
  const flies = (length: number) => (t: number) => Math.min(1, t / 0.07) * decay(t, length) * (0.85 + 0.15 * Math.sin(t * 173) * Math.sin(t * 91))
  return new Sound(rate, 2.2, 81)
    .tone(0, 0.22, 150, 48, 0.6, 0.003)
    .noise(0, 0.12, 120, 1400, 0.5, (t) => decay(t, 0.07))
    .noise(0.03, 1.6, 90, 700, 1.5, flies(1.1))
    .noise(0.04, 1.9, 700, 3200, 1.3, flies(1.4))
    .noise(0.05, 2.15, 2500, 8000, 0.4, flies(2))
    .finish()
}

/** The ring is pulled out of a grenade and the lever springs off. */
export function pin(rate: number): Samples {
  return new Sound(rate, 0.5, 78)
    .noise(0, 0.05, 2200, 9000, 0.35, (t) => decay(t, 0.03))
    .metal(0.05, 3100, 0.12, 0.8)
    .metal(0.17, 2250, 0.16, 0.6)
    .metal(0.24, 4100, 0.2, 0.3)
    .finish()
}

/** An arm that swings and lets go of something heavy. */
export function toss(rate: number): Samples {
  return new Sound(rate, 0.5, 79)
    .noise(0, 0.34, 250, 1500, 1, (t) => Math.sin(Math.PI * Math.min(1, t / 0.34)) ** 2)
    .noise(0.08, 0.2, 1200, 4500, 0.35, (t) => Math.sin(Math.PI * Math.min(1, t / 0.2)) ** 2)
    .noise(0, 0.12, 400, 2600, 0.3, (t) => decay(t, 0.08))
    .finish()
}

/** A bullet that hits a body: a dull thud, and something wet. */
export function fleshHit(rate: number): Samples {
  return new Sound(rate, 0.3, 80)
    .tone(0, 0.09, 190, 65, 1, 0.001)
    .noise(0, 0.05, 500, 3200, 0.9, (t) => decay(t, 0.025))
    .noise(0.03, 0.18, 700, 2600, 0.45, (t) => decay(t, 0.09) * (0.55 + 0.45 * Math.sin(t * 260)))
    .finish()
}

/** Smoke that rushes out of a can. */
export function smoke(rate: number): Samples {
  return new Sound(rate, 3.4, 77)
    .noise(0, 0.05, 300, 3000, 0.9, (t) => decay(t, 0.02))
    .noise(0.02, 3.3, 1800, 9000, 0.5, (t) => Math.min(1, t / 0.08) * decay(t, 1.7))
    .noise(0.02, 3.3, 300, 1400, 0.35, (t) => Math.min(1, t / 0.1) * decay(t, 1.5))
    .finish()
}

/** One second of a running engine. Whole numbers of cycles make it loop without a click. */
export function engineLoop(rate: number): Samples {
  const data: Samples = new Float32Array(rate)
  const random = createRandom(75)
  const parts = [[24, 0.5], [48, 1], [72, 0.55], [96, 0.6], [144, 0.35], [192, 0.22], [288, 0.12], [384, 0.07]]
    .map(([pitch, level]) => ({ pitch, level, phase: random() * Math.PI }))
  for (let i = 0; i < rate; i++) {
    const t = i / rate
    let sum = 0
    for (const { pitch, level, phase } of parts) sum += level * Math.sin(TAU * pitch * t + phase)
    // Uneven firing of the cylinders.
    data[i] = Math.tanh(sum * (0.8 + 0.25 * Math.sin(TAU * 12 * t))) * 0.8
  }
  return data
}

/** A few seconds of steady rain, whose end runs into its start. */
export function rainLoop(rate: number): Samples {
  const seconds = 5
  const overlap = 1
  const rain = new Sound(rate, seconds + overlap, 76)
    .noise(0, seconds + overlap, 900, 7000, 0.7, () => 1)
    .noise(0, seconds + overlap, 200, 1200, 0.5, () => 1)
  const random = createRandom(77)
  for (let i = 0; i < 260; i++) {
    const at = ((random() + 1) / 2) * (seconds + overlap - 0.05)
    rain.noise(at, 0.03, 1500 + 1500 * random() ** 2, 8000, 0.5 + 0.5 * random(), (t) => decay(t, 0.012))
  }
  const all = rain.finish()
  const data: Samples = all.slice(0, seconds * rate)
  for (let i = 0; i < overlap * rate; i++) {
    const share = i / (overlap * rate)
    data[i] = data[i] * Math.sqrt(share) + all[seconds * rate + i] * Math.sqrt(1 - share)
  }
  return data
}

export function heartbeat(rate: number): Samples {
  return new Sound(rate, 0.5, 72).tone(0, 0.12, 66, 44, 1, 0.012).tone(0.2, 0.13, 58, 40, 0.75, 0.012).finish()
}

export function hitMarker(rate: number): Samples {
  return new Sound(rate, 0.08, 91)
    .tone(0, 0.03, 2100, 1700, 1, 0.0005)
    .noise(0, 0.02, 2500, 9000, 0.5, (t) => decay(t, 0.01))
    .finish()
}

/** A hard crack with a bright ring, clearly different from a normal hit. */
export function headshot(rate: number): Samples {
  return new Sound(rate, 0.45, 97)
    .noise(0, 0.03, 1500, 9000, 1, (t) => decay(t, 0.012))
    .tone(0, 0.05, 420, 160, 0.9, 0.0005)
    .metal(0.004, 2350, 0.09, 0.8)
    .tone(0.004, 0.25, 2960, 2940, 0.35, 0.001)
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
