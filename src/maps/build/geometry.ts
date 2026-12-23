import type { PropSpawn } from '../layoutTypes'

/** Bounds of a model at scale 1, as [x, y, z]. */
export interface ModelBounds {
  min: readonly number[]
  max: readonly number[]
}

/** Looks up a model's bounds, or undefined if the model can't be read. */
export type BoundsOf = (asset: string) => ModelBounds | undefined

/** The space a placed prop takes up: a box turned by `rotY` around its middle. */
export interface Footprint {
  x: number
  z: number
  rotY: number
  halfX: number
  halfZ: number
  bottom: number
  top: number
}

/** World offset of a point given in a prop's own directions. */
const turned = (x: number, z: number, rotY: number): [number, number] => [
  x * Math.cos(rotY) + z * Math.sin(rotY),
  z * Math.cos(rotY) - x * Math.sin(rotY),
]

/** The scale the game draws a prop at (see `MapBuilder.place`). */
const drawnScale = ({ scale = 1, desiredHeight }: PropSpawn, { min, max }: ModelBounds) =>
  desiredHeight ? (scale * desiredHeight) / Math.max(0.01, max[1] - min[1]) : scale

export function footprintOf(prop: PropSpawn, bounds: ModelBounds): Footprint {
  const { min, max } = bounds
  const { x, y = 0, z, rotY = 0 } = prop
  const size = drawnScale(prop, bounds)
  const [dx, dz] = turned(((min[0] + max[0]) / 2) * size, ((min[2] + max[2]) / 2) * size, rotY)
  return {
    x: x + dx,
    z: z + dz,
    rotY,
    halfX: ((max[0] - min[0]) / 2) * size,
    halfZ: ((max[2] - min[2]) / 2) * size,
    bottom: y,
    top: y + (max[1] - min[1]) * size,
  }
}

/** Where to put a prop so that the middle of its footprint is at (x, z). */
export function centered(prop: PropSpawn, bounds: ModelBounds): PropSpawn {
  const { x, z } = footprintOf(prop, bounds)
  return { ...prop, x: prop.x * 2 - x, z: prop.z * 2 - z }
}

/** Whether a point is within a footprint, or less than `margin` metres outside it. */
export function contains(footprint: Footprint, x: number, z: number, margin = 0): boolean {
  const [localX, localZ] = turned(x - footprint.x, z - footprint.z, -footprint.rotY)
  return Math.abs(localX) < footprint.halfX + margin && Math.abs(localZ) < footprint.halfZ + margin
}
