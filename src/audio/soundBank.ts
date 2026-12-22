import * as synth from './synth'

interface GeneratedSound {
  /** One entry per variation; a random one plays each time. */
  make: Array<(rate: number) => synth.Samples>
  /** Loudness at full volume, 0..1. */
  level: number
  /** Random pitch change, as a fraction. */
  jitter?: number
}

const vary = (count: number, make: (rate: number, variant: number) => synth.Samples) =>
  Array.from({ length: count }, (_, variant) => (rate: number) => make(rate, variant))

const GENERATED = {
  footstep: { make: vary(4, synth.footstep), level: 0.3, jitter: 0.14 },
  landing: { make: [synth.landing], level: 0.55, jitter: 0.1 },
  rustle: { make: vary(2, synth.rustle), level: 0.2, jitter: 0.15 },
  bodyHit: { make: vary(3, synth.bulletHitBody), level: 0.5, jitter: 0.12 },
  wallHit: { make: vary(3, synth.bulletHitWall), level: 0.35, jitter: 0.2 },
  bulletPass: { make: vary(3, synth.bulletPass), level: 0.35, jitter: 0.2 },
  collapse: { make: [synth.collapse], level: 0.6, jitter: 0.1 },
  playerDeath: { make: [synth.playerDeath], level: 0.8 },
  heartbeat: { make: [synth.heartbeat], level: 0.55 },
  dryFire: { make: [synth.dryFire], level: 0.4 },
  magOut: { make: [synth.magazineOut], level: 0.4, jitter: 0.05 },
  magIn: { make: [synth.magazineIn], level: 0.5, jitter: 0.05 },
  bolt: { make: [synth.bolt], level: 0.45, jitter: 0.05 },
  shell: { make: vary(3, synth.shellDrop), level: 0.1, jitter: 0.15 },
  swing: { make: [synth.bladeSwing], level: 0.4, jitter: 0.12 },
  hitMarker: { make: [synth.hitMarker], level: 0.35 },
  kill: { make: [synth.killConfirm], level: 0.45 },
  uiMove: { make: [synth.uiMove], level: 0.14 },
  uiSelect: { make: [synth.uiSelect], level: 0.3 },
  uiBack: { make: [synth.uiBack], level: 0.25 },
  countdown: { make: [synth.countdownTick], level: 0.3 },
  roundStart: { make: [synth.roundStart], level: 0.4 },
  roundWon: { make: [synth.roundWon], level: 0.45 },
  roundLost: { make: [synth.roundLost], level: 0.45 },
} satisfies Record<string, GeneratedSound>

/** Recorded sounds. */
const RECORDED = {
  ak47: { url: './assets/sfx/weapons/762x39 Single WAV.wav', level: 0.8, jitter: 0.06 },
  pistol: { url: './assets/sfx/weapons/556 Single WAV.wav', level: 0.7, jitter: 0.06 },
}

export type SoundName = keyof typeof GENERATED | keyof typeof RECORDED

export const GENERATED_SOUNDS = Object.entries(GENERATED) as Array<[SoundName, GeneratedSound]>
export const RECORDED_SOUNDS = Object.entries(RECORDED) as Array<[SoundName, { url: string; level: number; jitter: number }]>
