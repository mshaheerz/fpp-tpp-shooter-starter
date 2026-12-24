import { BufferGeometry, Vector3 } from 'three'

const _vertex = new Vector3()

/**
 * A rougher version of a model for seeing it from far away. Vertices within the
 * same small cube become one, and triangles that collapse are dropped. It shares
 * the original's vertices, so skinning and textures keep working.
 */
export function coarseGeometry(geometry: BufferGeometry, cubeSize: number): BufferGeometry {
  const { position } = geometry.attributes
  const cubes = new Map<string, number>()
  const mergedInto = Array.from({ length: position.count }, (_, i) => {
    _vertex.fromBufferAttribute(position, i).divideScalar(cubeSize).round()
    const cube = `${_vertex.x},${_vertex.y},${_vertex.z}`
    if (!cubes.has(cube)) cubes.set(cube, i)
    return cubes.get(cube)!
  })

  const count = geometry.index?.count ?? position.count
  const cornerAt = (i: number) => mergedInto[geometry.index ? geometry.index.getX(i) : i]
  const indices: number[] = []
  for (let i = 0; i + 2 < count; i += 3) {
    const [a, b, c] = [cornerAt(i), cornerAt(i + 1), cornerAt(i + 2)]
    if (a !== b && b !== c && c !== a) indices.push(a, b, c)
  }

  const coarse = new BufferGeometry()
  for (const [name, attribute] of Object.entries(geometry.attributes)) coarse.setAttribute(name, attribute)
  coarse.setIndex(indices)
  return coarse
}
