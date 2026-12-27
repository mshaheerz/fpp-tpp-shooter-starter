import { BufferAttribute, BufferGeometry, Vector3 } from 'three'

const _vertex = new Vector3()

/**
 * A rougher version of a model for seeing it from far away. Vertices within the
 * same small cube move to one place, and triangles that collapse are dropped.
 *
 * Pieces of the model that lie apart in the texture keep their own vertices
 * there, or a triangle at a seam would stretch across the whole texture.
 */
export function coarseGeometry(geometry: BufferGeometry, cubeSize: number): BufferGeometry {
  const { position } = geometry.attributes
  const count = geometry.index?.count ?? position.count
  const cornerAt = (i: number) => (geometry.index ? geometry.index.getX(i) : i)

  // Vertices joined by triangles belong to one piece.
  const pieces = Uint32Array.from({ length: position.count }, (_, i) => i)
  const pieceOf = (i: number) => {
    while (pieces[i] !== i) i = pieces[i] = pieces[pieces[i]]
    return i
  }
  for (let i = 0; i + 2 < count; i += 3) {
    const piece = pieceOf(cornerAt(i))
    pieces[pieceOf(cornerAt(i + 1))] = piece
    pieces[pieceOf(cornerAt(i + 2))] = piece
  }

  /** The first vertex in each cube, which gives the others their place. */
  const cubes = new Map<string, number>()
  const placeOf = Uint32Array.from({ length: position.count }, (_, i) => {
    _vertex.fromBufferAttribute(position, i).divideScalar(cubeSize).round()
    const cube = `${_vertex.x},${_vertex.y},${_vertex.z}`
    if (!cubes.has(cube)) cubes.set(cube, i)
    return cubes.get(cube)!
  })

  const corners = new Map<number, number>()
  const kept: number[] = []
  const coarseCorner = (i: number) => {
    const key = placeOf[i] * position.count + pieceOf(i)
    let corner = corners.get(key)
    if (corner === undefined) {
      corner = kept.push(i) - 1
      corners.set(key, corner)
    }
    return corner
  }
  const indices: number[] = []
  for (let i = 0; i + 2 < count; i += 3) {
    const [a, b, c] = [cornerAt(i), cornerAt(i + 1), cornerAt(i + 2)]
    if (placeOf[a] === placeOf[b] || placeOf[b] === placeOf[c] || placeOf[c] === placeOf[a]) continue
    indices.push(coarseCorner(a), coarseCorner(b), coarseCorner(c))
  }

  const coarse = new BufferGeometry()
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    const { itemSize, normalized } = attribute
    const ofPlace = name === 'position' || name.startsWith('skin')
    const values = new (attribute.array.constructor as Float32ArrayConstructor)(kept.length * itemSize)
    const copy = new BufferAttribute(values, itemSize, normalized)
    kept.forEach((i, corner) => {
      for (let c = 0; c < itemSize; c++) copy.setComponent(corner, c, attribute.getComponent(ofPlace ? placeOf[i] : i, c))
    })
    coarse.setAttribute(name, copy)
  }
  coarse.setIndex(indices)
  return coarse
}
