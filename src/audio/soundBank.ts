import * as synth from './synth'

export interface SoundSettings {
  /** Loudness at full volume, 0..1. */
  level: number
  /** Random pitch change, as a fraction. */
  jitter?: number
  /** Distance (m) up to which it plays at full level; louder sounds carry further. */
  reach?: number
  /** Distance (m) beyond which it is not played at all. */
  maxDistance?: number
  /** Recording that takes over with distance. */
  far?: SoundName
}

interface GeneratedSound extends SoundSettings {
  make: (rate: number) => synth.Samples
}

interface RecordedSound extends SoundSettings {
  /** One file per variation; a random one plays each time. */
  files: string[]
}

/** Interface cues, the player's own heartbeat and explosions, made in code. */
const GENERATED = {
  slide: { make: synth.slide, level: 0.3, jitter: 0.08 },
  playerDeath: { make: synth.playerDeath, level: 0.8 },
  heartbeat: { make: synth.heartbeat, level: 0.55 },
  hitMarker: { make: synth.hitMarker, level: 0.35 },
  headshot: { make: synth.headshot, level: 0.5 },
  kill: { make: synth.killConfirm, level: 0.45 },
  explosion: { make: synth.explosion, level: 1, jitter: 0.12, reach: 20, maxDistance: 400 },
  rocketLaunch: { make: synth.rocketLaunch, level: 0.9, jitter: 0.05, reach: 16, maxDistance: 400 },
  smoke: { make: synth.smoke, level: 0.5, jitter: 0.08, reach: 6 },
  fleshHit: { make: synth.fleshHit, level: 0.55, jitter: 0.14 },
  uiMove: { make: synth.uiMove, level: 0.14 },
  uiSelect: { make: synth.uiSelect, level: 0.3 },
  uiBack: { make: synth.uiBack, level: 0.25 },
  countdown: { make: synth.countdownTick, level: 0.3 },
  roundStart: { make: synth.roundStart, level: 0.4 },
  roundWon: { make: synth.roundWon, level: 0.45 },
  roundLost: { make: synth.roundLost, level: 0.45 },
} satisfies Record<string, GeneratedSound>

const files = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name}${i + 1}`)

/** Real recordings in `public/assets/sfx/`. Sources are listed in CREDITS.md. */
const RECORDED = {
  ak47: { files: files('weapons/rifle', 4), level: 0.85, jitter: 0.04, reach: 14, maxDistance: 400, far: 'ak47Far' },
  ak47Far: { files: files('weapons/rifle-far', 3), level: 0.85, jitter: 0.05, reach: 40, maxDistance: 400 },
  pistol: { files: files('weapons/pistol', 4), level: 0.75, jitter: 0.04, reach: 12, maxDistance: 300, far: 'pistolFar' },
  pistolFar: { files: files('weapons/pistol-far', 3), level: 0.7, jitter: 0.05, reach: 35, maxDistance: 300 },
  sniper: { files: files('weapons/sniper', 3), level: 1, jitter: 0.03, reach: 18, maxDistance: 500, far: 'sniperFar' },
  sniperFar: { files: files('weapons/sniper-far', 3), level: 1, jitter: 0.04, reach: 50, maxDistance: 500 },
  bulletPass: { files: files('weapons/bullet-pass', 3), level: 0.5, jitter: 0.15 },
  rifleMagOut: { files: ['weapons/rifle-mag-out'], level: 0.4, jitter: 0.04 },
  rifleMagIn: { files: ['weapons/rifle-mag-in'], level: 0.45, jitter: 0.04 },
  rifleBolt: { files: ['weapons/rifle-bolt'], level: 0.4, jitter: 0.04 },
  pistolMagOut: { files: ['weapons/pistol-mag-out'], level: 0.35, jitter: 0.04 },
  pistolMagIn: { files: ['weapons/pistol-mag-in'], level: 0.4, jitter: 0.04 },
  pistolSlide: { files: ['weapons/pistol-slide'], level: 0.35, jitter: 0.04 },
  dryFire: { files: ['weapons/dry-fire'], level: 0.35, jitter: 0.05 },
  shell: { files: files('weapons/shell', 3), level: 0.09, jitter: 0.12 },
  pin: { files: ['weapons/grenade-pin'], level: 0.5, jitter: 0.04, reach: 4 },
  toss: { files: files('weapons/grenade-throw', 2), level: 0.45, jitter: 0.06, reach: 4 },
  swing: { files: files('weapons/knife', 2), level: 0.35, jitter: 0.1 },

  stepGrass: { files: files('steps/grass', 6), level: 0.22, jitter: 0.1 },
  stepSand: { files: files('steps/sand', 6), level: 0.26, jitter: 0.1 },
  stepConcrete: { files: files('steps/concrete', 6), level: 0.24, jitter: 0.1 },
  stepWood: { files: files('steps/wood', 6), level: 0.3, jitter: 0.1 },

  bodyHit: { files: files('body/hit', 4), level: 0.5, jitter: 0.1 },
  landing: { files: files('body/land', 2), level: 0.55, jitter: 0.1 },
  collapse: { files: files('body/fall', 2), level: 0.6, jitter: 0.08 },
  rustle: { files: files('body/rustle', 3), level: 0.2, jitter: 0.12 },

  hitConcrete: { files: files('impacts/concrete', 3), level: 0.4, jitter: 0.15 },
  hitWood: { files: files('impacts/wood', 3), level: 0.4, jitter: 0.15 },
  hitMetal: { files: files('impacts/metal', 4), level: 0.35, jitter: 0.15 },
  hitSoft: { files: files('impacts/soft', 3), level: 0.45, jitter: 0.15 },
} satisfies Record<string, Omit<RecordedSound, 'far'> & { far?: string }>

/** Made in code, and playing without end at a changing loudness. */
export const LOOPS = {
  engine: { make: synth.engineLoop, level: 0.3 },
  rain: { make: synth.rainLoop, level: 0.4 },
}
export type LoopName = keyof typeof LOOPS

export type SoundName = keyof typeof GENERATED | keyof typeof RECORDED

export const GENERATED_SOUNDS = Object.entries(GENERATED) as Array<[SoundName, GeneratedSound]>
export const RECORDED_SOUNDS = Object.entries(RECORDED) as Array<[SoundName, RecordedSound]>

/** Seamless stereo background loops. */
export const AMBIENCE = {
  wind: 'ambience/wind',
  /** Leaves and birds. */
  woods: 'ambience/woods',
  /** Cars passing a few streets away. */
  town: 'ambience/town',
  /** Machines and work in the distance. */
  factory: 'ambience/factory',
}
export type AmbienceName = keyof typeof AMBIENCE

export const soundUrl = (file: string) => `./assets/sfx/${file}.ogg`
