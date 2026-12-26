import { Box3, Vector3, type Material, type Mesh } from 'three'

/** Red drums of the one-file arenas, by the name of the part and its colour. */
const RED_DRUM = /^(Barrel.*:material_3|Cylinder.*:RED)$/
/** Room (m) between the drums that explode, so that one doesn't set off all the others. */
const APART = 6

export interface ArenaDrum {
  /** Everything the drum was drawn with. */
  parts: Mesh[]
  bounds: Box3
}

/**
 * An arena is one solid model, in which nothing can break. This picks some of
 * its drums, spread over the map, to be swapped for real ones: only drums that
 * stand upright with nothing on top.
 */
export function pickDrums(meshes: Mesh[]): ArenaDrum[] {
  const all = meshes.map((mesh) => {
    const bounds = new Box3().setFromObject(mesh, true)
    return { mesh, bounds, center: bounds.getCenter(new Vector3()) }
  })
  const picked: ArenaDrum[] = []
  const size = new Vector3()
  for (const { mesh, bounds, center } of all) {
    if (!RED_DRUM.test(`${mesh.name}:${(mesh.material as Material).name}`)) continue
    bounds.getSize(size)
    if (size.y < 0.6 || size.y > 2 || Math.max(size.x, size.z) > size.y * 0.95 || Math.min(size.x, size.z) < size.y * 0.4) continue
    if (picked.some((other) => other.bounds.getCenter(new Vector3()).distanceTo(center) < APART)) continue
    // The rims of some stick out 0.1 m. Left behind, they would be stuck inside the new drum and shake it.
    const around = bounds.clone().expandByScalar(0.12)
    const parts = all.filter((part) => around.containsBox(part.bounds))
    const whole = parts.reduce((box, part) => box.union(part.bounds), new Box3())
    const isCovered = all.some((other) => !parts.includes(other)
      && Math.abs(other.bounds.min.y - whole.max.y) < 0.2
      && other.bounds.min.x < whole.max.x && other.bounds.max.x > whole.min.x
      && other.bounds.min.z < whole.max.z && other.bounds.max.z > whole.min.z)
    if (!isCovered) picked.push({ parts: parts.map((part) => part.mesh), bounds: whole })
  }
  return picked
}
