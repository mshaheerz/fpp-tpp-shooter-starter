import { CylinderGeometry, Group, Vector3 } from 'three'
import type { SoftSpawn } from '../maps/layoutTypes'
import { build, Shape } from '../maps/realistic/Shape'

export const FLAG_HEIGHT = 5
export const NET_HEIGHT = 2.7
export const NET_SIZE: [number, number] = [5, 4]
export const PENNANTS_HEIGHT = 3.6
export const PENNANTS_LENGTH = 9
export const WASHING_HEIGHT = 2.05
export const WASHING_LENGTH = 5
export const SOCK_HEIGHT = 5
export const POLE_RADIUS = 0.045

const _up = new Vector3(0, 1, 0)

/** How high the poles are if the map doesn't say, for everything that has some. */
const HEIGHTS: Partial<Record<SoftSpawn['kind'], number>> = {
  flag: FLAG_HEIGHT, net: NET_HEIGHT, pennants: PENNANTS_HEIGHT, washing: WASHING_HEIGHT, windsock: SOCK_HEIGHT,
}

/** Where the poles stand, seen from above. */
export function polesOf({ kind, x, z, rotY = 0, size = NET_SIZE, length }: SoftSpawn): { x: number; z: number }[] {
  if (kind === 'flag' || kind === 'windsock') return [{ x, z }]
  const isLine = kind === 'pennants' || kind === 'washing'
  if (!isLine && kind !== 'net') return []
  const [width, depth] = isLine ? [length ?? (kind === 'washing' ? WASHING_LENGTH : PENNANTS_LENGTH), 0] : size
  const corners = isLine ? [[-1, 0], [1, 0]] : [[-1, -1], [1, -1], [1, 1], [-1, 1]]
  return corners.map(([sx, sz]) => {
    const corner = new Vector3((sx * width) / 2, 0, (sz * depth) / 2).applyAxisAngle(_up, rotY)
    return { x: x + corner.x, z: z + corner.z }
  })
}

/** The poles that hold cloth up. They are part of the map: solid, and there whatever the settings are. */
export async function buildPoles(spawn: SoftSpawn): Promise<Group | null> {
  const poles = polesOf(spawn)
  if (!poles.length) return null
  const height = spawn.height ?? HEIGHTS[spawn.kind]!
  const shape = new Shape()
  for (const { x, z } of poles) {
    const [dx, dz] = [x - spawn.x, z - spawn.z]
    shape.add('rust', 0x9a958a, new CylinderGeometry(POLE_RADIUS * 0.8, POLE_RADIUS, height, 8).translate(dx, height / 2, dz))
    shape.add('rust', 0x7d786e, new CylinderGeometry(POLE_RADIUS * 1.4, POLE_RADIUS * 1.4, 0.06, 8).translate(dx, height, dz))
    shape.add('concrete', 0xc4c0b8, new CylinderGeometry(0.15, 0.18, 0.12, 12).translate(dx, 0.06, dz))
  }
  const group = await build(shape, 1)
  group.position.set(spawn.x, spawn.y ?? 0, spawn.z)
  return group
}
