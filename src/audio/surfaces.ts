import type { SoundName } from './soundBank'

/** What the ground or an object is made of, as far as sound is concerned. */
export type Surface = 'grass' | 'sand' | 'concrete' | 'wood' | 'metal'

const ASSET_SURFACES: Array<[RegExp, Surface]> = [
  [/crate|fence|tree|log|stump|plank|wood|barrel|box|bridge|sign|target|workbench|chest|campfire/i, 'wood'],
  [/detail-tank|metal|container|cars\/|light-curved|construction-light/i, 'metal'],
  [/ground_path|crops_|rock-sand|sandbags/i, 'sand'],
  [/grass|plant|bush|tent|canvas/i, 'grass'],
]

/** Surface of a prop, from the name of its model. */
export const surfaceOfAsset = (url: string): Surface =>
  ASSET_SURFACES.find(([pattern]) => pattern.test(url))?.[1] ?? 'concrete'

/** Surface of a flat ground, from its colour: greens are grass, greys are concrete. */
export function surfaceOfColor(color: number): Surface {
  const [r, g, b] = [(color >> 16) & 255, (color >> 8) & 255, color & 255]
  const max = Math.max(r, g, b)
  const saturation = max > 0 ? (max - Math.min(r, g, b)) / max : 0
  if (saturation < 0.15) return 'concrete'
  return g >= r ? 'grass' : 'sand'
}

const STEPS: Record<Surface, SoundName> = {
  grass: 'stepGrass',
  sand: 'stepSand',
  concrete: 'stepConcrete',
  wood: 'stepWood',
  metal: 'stepConcrete',
}

const BULLET_HITS: Record<Surface, SoundName> = {
  grass: 'hitSoft',
  sand: 'hitSoft',
  concrete: 'hitConcrete',
  wood: 'hitWood',
  metal: 'hitMetal',
}

export const stepSound = (surface: Surface) => STEPS[surface]
export const bulletHitSound = (surface: Surface) => BULLET_HITS[surface]
