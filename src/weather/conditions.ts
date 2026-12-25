export type ConditionsId = 'day' | 'clouds' | 'sunset' | 'night' | 'rain' | 'fog' | 'rainyNight'

/** A time of day together with the weather. Colours are display values. */
export interface Conditions {
  id: ConditionsId
  name: string
  /** Direction to the sun or moon; its length doesn't matter. */
  toSun: [number, number, number]
  sun: { color: number; intensity: number }
  /** Light from the sky and back from the ground. */
  ambient: { sky: number; ground: number; intensity: number }
  sky: { zenith: number; middle: number; glow: number; cloudLight: number; cloudShade: number; cover: number; stars: number }
  /** A photographed sky instead of the drawn one; see `photoSky.ts`. */
  photo?: string
  haze: number
  /** How far one can see (m); large maps show more only in clear weather. */
  view?: number
  rain: number
  /** Needs a torch. */
  isDark: boolean
  /** How far enemies can make someone out, compared to a clear day. */
  sight: number
  /** Loudness of the birds. */
  birds: number
}

const DAY: Conditions = {
  id: 'day',
  name: 'Clear day',
  toSun: [40, 60, 25],
  sun: { color: 0xfff2d6, intensity: 2.2 },
  ambient: { sky: 0xbfd7ff, ground: 0x6b5f50, intensity: 1.1 },
  sky: { zenith: 0x366eba, middle: 0x6ba3e0, glow: 0xffedc7, cloudLight: 0xfffcf7, cloudShade: 0xb8c7db, cover: 0, stars: 0 },
  haze: 0xb4cde6,
  rain: 0,
  isDark: false,
  sight: 1,
  birds: 1,
}

const NIGHT: Conditions = {
  ...DAY,
  id: 'night',
  name: 'Night',
  toSun: [-35, 55, 30],
  sun: { color: 0x9db9ff, intensity: 1.05 },
  ambient: { sky: 0x86a0d8, ground: 0x3a4152, intensity: 0.85 },
  sky: { zenith: 0x060b1c, middle: 0x121d38, glow: 0xa8bde8, cloudLight: 0x3a4866, cloudShade: 0x1b2438, cover: -0.05, stars: 1 },
  haze: 0x1a2740,
  isDark: true,
  sight: 0.6,
  birds: 0.15,
}

export const CONDITIONS: Conditions[] = [
  DAY,
  {
    ...DAY,
    id: 'clouds',
    name: 'Real clouds',
    photo: 'clouds',
    // Where the sun is in the photograph.
    toSun: [0.555, 0.741, 0.377],
    sun: { color: 0xfbfffd, intensity: 3.4 },
    // The photograph lights the shade.
    ambient: { sky: 0xcfe2ff, ground: 0x6b5f52, intensity: 0.08 },
    haze: 0xb8bcc6,
  },
  {
    ...DAY,
    id: 'sunset',
    name: 'Sunset',
    toSun: [60, 25, 32],
    sun: { color: 0xffb67c, intensity: 2.6 },
    ambient: { sky: 0xc9bbdb, ground: 0x7a6052, intensity: 1.2 },
    sky: { zenith: 0x33427f, middle: 0xc9768a, glow: 0xffb066, cloudLight: 0xffc79c, cloudShade: 0x8a6485, cover: 0.03, stars: 0.12 },
    haze: 0xeba981,
    sight: 0.9,
    birds: 0.7,
  },
  NIGHT,
  {
    ...DAY,
    id: 'rain',
    name: 'Rain',
    sun: { color: 0xd5dfeb, intensity: 0.6 },
    ambient: { sky: 0xb4c2d3, ground: 0x5d5f60, intensity: 1.35 },
    sky: { zenith: 0x6d7c8d, middle: 0x8896a5, glow: 0x8d99a6, cloudLight: 0xa3afbb, cloudShade: 0x66727f, cover: 0.3, stars: 0 },
    haze: 0x93a0ad,
    view: 170,
    rain: 1,
    sight: 0.8,
    birds: 0.2,
  },
  {
    ...DAY,
    id: 'fog',
    name: 'Fog',
    sun: { color: 0xf2efe4, intensity: 0.7 },
    ambient: { sky: 0xd4dbe0, ground: 0x7d7a72, intensity: 1.35 },
    sky: { zenith: 0xb5bfc7, middle: 0xc1c9cf, glow: 0xf0ebdd, cloudLight: 0xccd3d8, cloudShade: 0xb0bac2, cover: 0.1, stars: 0 },
    haze: 0xc4ccd1,
    view: 62,
    sight: 0.65,
    birds: 0.5,
  },
  {
    ...NIGHT,
    id: 'rainyNight',
    name: 'Rainy night',
    sun: { color: 0x8fa6d6, intensity: 0.6 },
    ambient: { sky: 0x7f94bd, ground: 0x3a4152, intensity: 1 },
    sky: { zenith: 0x0d131f, middle: 0x161e2d, glow: 0x1b2435, cloudLight: 0x263043, cloudShade: 0x111825, cover: 0.3, stars: 0 },
    haze: 0x1a2332,
    view: 120,
    rain: 1,
    sight: 0.5,
    birds: 0,
  },
]

export const DEFAULT_CONDITIONS = DAY

/** The choice in the menu: one of `CONDITIONS`, or a different one each time. */
export type ConditionsChoice = ConditionsId | 'random'

export function pickConditions(choice: ConditionsChoice = 'day'): Conditions {
  if (choice === 'random') return CONDITIONS[Math.floor(Math.random() * CONDITIONS.length)]
  return CONDITIONS.find(({ id }) => id === choice) ?? DAY
}
