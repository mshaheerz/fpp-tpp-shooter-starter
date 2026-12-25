import {
  BufferAttribute,
  BufferGeometry,
  Color,
  FrontSide,
  Matrix3,
  Mesh,
  MeshStandardMaterial,
  Vector3,
  type Group,
  type Material,
  type Object3D,
  type SkinnedMesh,
} from 'three'

/** Side (m) of the squares props are grouped by; squares out of view are not drawn. */
const SQUARE = 60

interface Batch {
  square: string
  material: Material
  positions: number[]
  normals: number[]
  uvs: number[]
  colors: number[]
  indices: number[]
}

const _vector = new Vector3()
const _color = new Color()
const _normalMatrix = new Matrix3()

/**
 * Joins the props in each square of the map into one mesh per material. A large
 * map holds thousands of props, and drawing them one at a time is too slow.
 */
export class PropBatcher {
  private batches = new Map<string, Batch>()
  /** One material for all squares: every change of material costs time. */
  private materials = new Map<string, Material>()

  /**
   * Collect a copy of `object`, for the square that `at` is in. Models in the same
   * `kit` folder share their textures; without a kit, no two textures are the same.
   */
  add(object: Object3D, kit: string | null, at = object.position) {
    object.updateMatrixWorld(true)
    const { x, z } = at
    const square = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`
    object.traverse((node) => {
      if (!(node as Mesh).isMesh) return
      const mesh = node as Mesh<BufferGeometry, Material | Material[]>
      const { groups, index, attributes } = mesh.geometry
      if (!Array.isArray(mesh.material)) {
        this.addPart(mesh, mesh.material, 0, Infinity, square, kit)
        return
      }
      const count = index?.count ?? attributes.position.count
      for (const { start, count: size, materialIndex = 0 } of groups) {
        this.addPart(mesh, mesh.material[materialIndex], start, Math.min(size, count - start), square, kit)
      }
    })
  }

  /** Add everything collected so far to `root`, and start over. */
  flush(root: Group) {
    const shadows = new Map<string, ShadowShape>()
    for (const { square, material, positions, normals, uvs, colors, indices } of this.batches.values()) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
      geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uvs), 2))
      geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
      geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
      const mesh = new Mesh(geometry, material)
      mesh.receiveShadow = true
      root.add(mesh)
      // Pictures with holes throw a shadow with holes, so they need their own.
      if ((material as MeshStandardMaterial).alphaTest > 0 || material.side !== FrontSide) {
        mesh.castShadow = true
        continue
      }
      let shadow = shadows.get(square)
      if (!shadow) shadows.set(square, (shadow = { positions: [], indices: [] }))
      const first = shadow.positions.length / 3
      for (const value of positions) shadow.positions.push(value)
      for (const index of indices) shadow.indices.push(first + index)
    }
    for (const shape of shadows.values()) root.add(shadowOnly(shape))
    this.batches.clear()
  }

  private addPart(mesh: Mesh, material: Material, start: number, count: number, square: string, kit: string | null) {
    const look = lookOf(material, kit)
    const key = `${square}|${look}`
    let batch = this.batches.get(key)
    if (!batch) {
      let shared = this.materials.get(look)
      if (!shared) this.materials.set(look, (shared = withVertexColors(material)))
      batch = { square, material: shared, positions: [], normals: [], uvs: [], colors: [], indices: [] }
      this.batches.set(key, batch)
    }

    const { index, attributes } = mesh.geometry
    const { position, normal, uv, color } = attributes
    const first = batch.positions.length / 3
    const tint = (material as MeshStandardMaterial).color ?? _color.set(0xffffff)
    _normalMatrix.getNormalMatrix(mesh.matrixWorld)
    for (let i = 0; i < position.count; i++) {
      _vector.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      batch.positions.push(_vector.x, _vector.y, _vector.z)
      if (normal) _vector.fromBufferAttribute(normal, i).applyMatrix3(_normalMatrix).normalize()
      else _vector.set(0, 1, 0)
      batch.normals.push(_vector.x, _vector.y, _vector.z)
      batch.uvs.push(uv?.getX(i) ?? 0, uv?.getY(i) ?? 0)
      const shade = material.vertexColors && color
      batch.colors.push(
        tint.r * (shade ? color.getX(i) : 1),
        tint.g * (shade ? color.getY(i) : 1),
        tint.b * (shade ? color.getZ(i) : 1),
      )
    }

    // Mirrored copies would be drawn inside out without swapping two corners.
    const [b, c] = mesh.matrixWorld.determinant() < 0 ? [2, 1] : [1, 2]
    const end = Math.min(start + count, index?.count ?? position.count)
    for (let i = start; i + 2 < end; i += 3) {
      for (const corner of [i, i + b, i + c]) batch.indices.push(first + (index ? index.getX(corner) : corner))
    }
  }
}

interface ShadowShape {
  positions: number[]
  indices: number[]
}

const shadowMaterial = new MeshStandardMaterial()

/** A shadow is the same whatever things are made of, so all of a square's solid props throw one together. */
function shadowOnly({ positions, indices }: ShadowShape): Mesh {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setIndex(new BufferAttribute(new Uint32Array(indices), 1))
  geometry.setDrawRange(0, 0)
  const mesh = new Mesh(geometry, shadowMaterial)
  mesh.castShadow = true
  mesh.onBeforeShadow = () => geometry.setDrawRange(0, Infinity)
  mesh.onAfterShadow = () => geometry.setDrawRange(0, 0)
  return mesh
}

/** Whether joining `mesh` with others keeps everything about how it looks. */
export function canBatch(mesh: Mesh): boolean {
  const { attributes, morphAttributes } = mesh.geometry
  const isPlain = Object.keys(attributes).every((name) => ['position', 'normal', 'uv', 'color'].includes(name))
  // See-through parts are sorted one by one; bones and morphs move the points.
  const isSolid = [mesh.material].flat().every((material) => material instanceof MeshStandardMaterial && !material.transparent)
  return isPlain && isSolid && !(mesh as SkinnedMesh).isSkinnedMesh && Object.keys(morphAttributes).length === 0
}

/** Materials with the same look, apart from their colour, can be drawn together. */
function lookOf(material: Material, kit: string | null): string {
  const m = material as MeshStandardMaterial
  const special = m.normalMap || m.aoMap || m.emissiveMap || m.roughnessMap || m.metalnessMap || m.alphaMap
  // Every model file loads its own copy of the kit's texture, with the same name.
  const texture = m.map ? m.map.name : 'plain'
  if (!m.isMeshStandardMaterial || special || m.transparent || !texture) return m.uuid
  const glow = m.emissive.getHex() * m.emissiveIntensity
  const picture = m.map && (kit === null ? m.map.uuid : `${kit}/${texture}`)
  return [picture ?? texture, m.roughness, m.metalness, m.side, m.alphaTest, m.flatShading, glow].join('|')
}

/** The same material, with its colour left to the mesh. */
function withVertexColors(material: Material): Material {
  const copy = material.clone()
  copy.vertexColors = true
  // Copying a material leaves its own shader changes behind.
  copy.onBeforeCompile = material.onBeforeCompile
  ;(copy as MeshStandardMaterial).color?.set(0xffffff)
  return copy
}
