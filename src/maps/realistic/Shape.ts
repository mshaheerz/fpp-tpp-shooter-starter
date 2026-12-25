import { BoxGeometry, BufferAttribute, BufferGeometry, Color, Group, Mesh } from 'three'
import { surface, SURFACES, type SurfaceName } from './surfaces'

type Point = [number, number, number]

interface Part {
  positions: number[]
  normals: number[]
  colors: number[]
  /** Only for leaves; pictures on other surfaces are laid by `project`. */
  uvs: number[]
}

/** Collects boxes and other shapes, in metres, by the surface they are made of. */
export class Shape {
  readonly parts = new Map<SurfaceName, Part>()

  box(name: SurfaceName, tint: number, min: Point, max: Point) {
    const size = max.map((value, i) => value - min[i])
    const geometry = new BoxGeometry(size[0], size[1], size[2])
    geometry.translate(min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2)
    this.add(name, tint, geometry)
  }

  add(name: SurfaceName, tint: number | Color, source: BufferGeometry) {
    const { position, normal, uv } = (source.index ? source.toNonIndexed() : source).attributes
    const part = this.part(name)
    const color = tint instanceof Color ? tint : new Color(tint)
    for (let i = 0; i < position.count; i++) {
      part.positions.push(position.getX(i), position.getY(i), position.getZ(i))
      part.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      part.colors.push(color.r, color.g, color.b)
      if (name === 'leaves') part.uvs.push(uv.getX(i), uv.getY(i))
    }
  }

  /** One triangle of `source`, by its corners. */
  addTriangle(name: SurfaceName, tint: number, source: BufferGeometry, corners: number[]) {
    const { position, normal } = source.attributes
    const part = this.part(name)
    _color.set(tint)
    for (const i of corners) {
      part.positions.push(position.getX(i), position.getY(i), position.getZ(i))
      part.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      part.colors.push(_color.r, _color.g, _color.b)
    }
  }

  part(name: SurfaceName): Part {
    let part = this.parts.get(name)
    if (!part) this.parts.set(name, (part = { positions: [], normals: [], colors: [], uvs: [] }))
    return part
  }
}

const _color = new Color()

/** Lay a surface's picture flat on every triangle. */
export function project(name: SurfaceName, positions: ArrayLike<number>, normals: ArrayLike<number>): Float32Array {
  const { tile, lay }: { tile: number; lay?: string } = Object.hasOwn(SURFACES, name) ? SURFACES[name as keyof typeof SURFACES] : { tile: 1 }
  const uvs = new Float32Array((positions.length / 3) * 2)
  for (let t = 0; t < positions.length / 9; t++) {
    const at = t * 9
    const sums = [0, 1, 2].map((axis) => normals[at + axis] + normals[at + 3 + axis] + normals[at + 6 + axis])
    const flat = sums.map(Math.abs)
    const level = Math.hypot(sums[0], sums[2])
    if (lay === 'slope' && level > 0.3) {
      // Sideways along the roof, and up its slope.
      const [across, along] = [-sums[2] / level, sums[0] / level]
      const steep = Math.hypot(level, sums[1])
      for (let i = 0; i < 3; i++) {
        const [x, y, z] = [positions[at + i * 3], positions[at + i * 3 + 1], positions[at + i * 3 + 2]]
        uvs[(t * 3 + i) * 2] = (x * across + z * along) / tile
        uvs[(t * 3 + i) * 2 + 1] = (y * level - ((x * sums[0] + z * sums[2]) / level) * sums[1]) / steep / tile
      }
      continue
    }
    const facing = flat.indexOf(Math.max(...flat))
    let [u, v] = facing === 0 ? [2, 1] : facing === 1 ? [0, 2] : [0, 1]
    const range = (axis: number) => {
      const values = [positions[at + axis], positions[at + 3 + axis], positions[at + 6 + axis]]
      return [Math.min(...values), Math.max(...values)]
    }
    let shift = 0
    if (lay === 'boards') {
      const [[u1, u2], [v1, v2]] = [range(u), range(v)]
      if (u2 - u1 > v2 - v1) [u, v] = [v, u]
      // Each board shows another piece of the picture.
      shift = (u1 * 7.3 + v1 * 3.1 + facing) * 0.37
    }
    for (let i = 0; i < 3; i++) {
      uvs[(t * 3 + i) * 2] = positions[at + i * 3 + u] / tile + shift
      uvs[(t * 3 + i) * 2 + 1] = positions[at + i * 3 + v] / tile + shift
    }
  }
  return uvs
}

/** `scale` is the size the layout gives the prop; the result is made for it. */
export async function build(shape: Shape, scale: number): Promise<Group> {
  const group = new Group()
  for (const [name, { positions, normals, colors, uvs }] of shape.parts) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('uv', new BufferAttribute(name === 'leaves' ? new Float32Array(uvs) : project(name, positions, normals), 2))
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions.map((value) => value / scale)), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
    const mesh = new Mesh(geometry, await surface(name))
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}

