import { CylinderGeometry, Group, Vector3 } from 'three'
import type { SoftSpawn } from '../maps/layoutTypes'
import { build, Shape } from '../maps/realistic/Shape'

export const FLAG_HEIGHT = 5
export const NET_HEIGHT = 2.7
export const NET_SIZE: [number, number] = [5, 4]
export const POLE_RADIUS = 0.045

const _up = new Vector3(0, 1, 0)

/** Where the poles of a flag or net stand, seen from above. */
export function polesOf({ kind, x, z, rotY = 0, size = NET_SIZE }: SoftSpawn): { x: number; z: number }[] {
  if (kind === 'flag') return [{ x, z }]
  if (kind !== 'net') return []
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => {
    const corner = new Vector3((sx * size[0]) / 2, 0, (sz * size[1]) / 2).applyAxisAngle(_up, rotY)
    return { x: x + corner.x, z: z + corner.z }
  })
}

/** The poles of flags and nets. They are part of the map: solid, and there whatever the settings are. */
export async function buildPoles(spawn: SoftSpawn): Promise<Group | null> {
  const poles = polesOf(spawn)
  if (!poles.length) return null
  const isFlag = spawn.kind === 'flag'
  const height = spawn.height ?? (isFlag ? FLAG_HEIGHT : NET_HEIGHT)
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
