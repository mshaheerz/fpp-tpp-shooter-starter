import type { AmbienceName } from './soundBank'

/** How loud each background sound is, 0..1. Missing ones are silent. */
export type AmbienceMix = Partial<Record<AmbienceName, number>>

type Kind = 'tree' | 'house' | 'factory'

const KINDS: Array<[RegExp, Kind]> = [
  [/\/tree[-_]/, 'tree'],
  [/suburban\/.*\/building-/, 'house'],
  [/industrial\/.*\/(building-|chimney-)/, 'factory'],
]

/** Things farther away than this (m) aren't heard. */
const HEARING_RANGE = 60
/** How many of each, right next to the player, give the full sound. */
const FULL_SOUND: Record<Kind, number> = { tree: 8, house: 2, factory: 2 }

/**
 * Picks background sounds from what stands around the player: birds and leaves
 * among trees, a distant street between houses, machines near factories, and
 * wind in the open. Every map gets a fitting sound this way, new ones included.
 */
export class Surroundings {
  private sources: Array<{ kind: Kind; x: number; z: number }> = []

  /** `base` is what is heard everywhere on the map. */
  constructor(private base: AmbienceMix = {}) {}

  addProp(url: string, x: number, z: number) {
    const kind = KINDS.find(([pattern]) => pattern.test(url))?.[1]
    if (kind) this.sources.push({ kind, x, z })
  }

  mixAt({ x, z }: { x: number; z: number }): AmbienceMix {
    const near: Record<Kind, number> = { tree: 0, house: 0, factory: 0 }
    for (const source of this.sources) {
      const distance = Math.hypot(source.x - x, source.z - z)
      if (distance < HEARING_RANGE) near[source.kind] += (1 - distance / HEARING_RANGE) / FULL_SOUND[source.kind]
    }
    const level = (kind: Kind, base = 0) => Math.min(1, Math.max(near[kind], base))
    const woods = level('tree', this.base.woods)
    const town = level('house', this.base.town)
    const factory = level('factory', this.base.factory)
    // Buildings and trees shelter from the wind.
    const wind = (this.base.wind ?? 1) * (1 - 0.6 * Math.max(woods, town, factory))
    return { wind, woods, town, factory }
  }
}
