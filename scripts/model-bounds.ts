import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Box3, Matrix4, Quaternion, Vector3 } from 'three'
import type { BoundsOf, ModelBounds } from '../src/maps/build/geometry'

const GLB_MAGIC = 0x46546c67

/** Reads the size of prop models from their files, without a browser. */
export function createBoundsReader(root: string): BoundsOf {
  const cache = new Map<string, ModelBounds | undefined>()
  return (asset) => {
    if (!cache.has(asset)) cache.set(asset, readBounds(join(root, 'public/assets/kenney', asset)))
    return cache.get(asset)
  }
}

function readBounds(file: string): ModelBounds | undefined {
  let gltf: any
  try {
    const data = readFileSync(file)
    if (data.readUInt32LE(0) !== GLB_MAGIC) return undefined
    gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  } catch {
    return undefined
  }
  const box = new Box3()
  const visit = (index: number, parent: Matrix4) => {
    const { matrix, translation = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1], mesh, children = [] } = gltf.nodes[index]
    const own = matrix
      ? new Matrix4().fromArray(matrix)
      : new Matrix4().compose(new Vector3(...translation), new Quaternion(...rotation), new Vector3(...scale))
    const world = parent.clone().multiply(own)
    for (const { attributes } of mesh === undefined ? [] : gltf.meshes[mesh].primitives) {
      const { min, max } = gltf.accessors[attributes.POSITION]
      box.union(new Box3(new Vector3(...min), new Vector3(...max)).applyMatrix4(world))
    }
    for (const child of children) visit(child, world)
  }
  for (const node of gltf.scenes[gltf.scene ?? 0].nodes) visit(node, new Matrix4())
  return box.isEmpty() ? undefined : { min: box.min.toArray(), max: box.max.toArray() }
}
