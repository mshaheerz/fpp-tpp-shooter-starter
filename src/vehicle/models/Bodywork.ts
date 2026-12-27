import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Matrix4, Mesh, Quaternion, Shape, Vector2,
  Vector3,
} from 'three'
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { clamp, smooth } from '../../common/math'
import { placeOf, vehicleMaterials, type Finish } from './finishes'

/**
 * Collects the parts of a vehicle in metres: x to its left, y up from the
 * ground, z ahead. Everything ends up in one mesh, and the windows in another.
 */

export interface Look {
  color: number
  finish: Finish | 'glass'
}
export type Point = [x: number, y: number, z: number]
/** A corner of an outline. */
export type Corner = [number, number]

export const look = (color: number, finish: Look['finish']): Look => ({ color, finish })
export const BLACK = look(0x17181a, 'plastic')
export const DARK = look(0x0b0b0c, 'cloth')
export const RUBBER = look(0x1b1b1c, 'rubber')
export const CHROME = look(0xd4d7da, 'chrome')
export const STEEL = look(0x74777a, 'steel')
export const GLASS = look(0xffffff, 'glass')
export const DARK_GLASS = look(0x131a1f, 'darkGlass')
export const LAMP = look(0xf4f3ec, 'lamp')
export const TAIL = look(0xa01410, 'tail')
export const AMBER = look(0xd0701c, 'amber')

/** Metres that the picture of dust and scratches covers. */
const WEAR_TILE = 1.6
const CAMO_TILE = 3.2
/** Mud thrown up by the wheels, from the ground up to this height (m). */
const MUD = new Color(0x5a4a36)
const MUD_HEIGHT = 0.95
const SMOOTH_ANGLE = 0.62

const UP = new Vector3(0, 1, 0)
const _color = new Color()
const _matrix = new Matrix4()
const _turn = new Quaternion()
const _a = new Vector3()
const _b = new Vector3()

interface Part {
  positions: number[]
  normals: number[]
  colors: number[]
  finishes: number[]
}
const emptyPart = (): Part => ({ positions: [], normals: [], colors: [], finishes: [] })

export interface BodyworkOptions {
  camo?: boolean
  /** How much mud there is on it, 0 to 1. */
  mud?: number
  /** Height of its origin above the ground (m), for parts that move on their own. */
  height?: number
}

export class Bodywork {
  private readonly solid = emptyPart()
  private readonly glass = emptyPart()

  constructor(private readonly options: BodyworkOptions = {}) {}

  add(source: BufferGeometry, { color, finish }: Look, matrix?: Matrix4) {
    const geometry = source.index ? source.toNonIndexed() : source
    if (matrix) geometry.applyMatrix4(matrix)
    const { position, normal } = geometry.attributes
    const part = finish === 'glass' ? this.glass : this.solid
    _color.set(color)
    for (let i = 0; i < position.count; i++) {
      part.positions.push(position.getX(i), position.getY(i), position.getZ(i))
      part.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      part.colors.push(_color.r, _color.g, _color.b)
      if (finish !== 'glass') part.finishes.push(placeOf(finish))
    }
  }

  /** A box with its edges cut off; `turn` is in radians around x, y and z. */
  box(material: Look, [x, y, z]: Point, [w, h, d]: Point, { cut = 0, turn = [0, 0, 0] as Point } = {}) {
    const geometry = cut > 0 ? cutBox(w, h, d, Math.min(cut, w / 2.01, h / 2.01, d / 2.01)) : new BoxGeometry(w, h, d)
    geometry.rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2])
    this.add(geometry.translate(x, y, z), material)
  }

  /** A round bar between two points, `end` being its radius at the second one. */
  rod(material: Look, from: Point, to: Point, radius: number, end = radius, sides = 10) {
    _a.set(...from)
    _b.set(...to).sub(_a)
    const length = _b.length()
    _matrix.compose(_a.addScaledVector(_b, 0.5), _turn.setFromUnitVectors(UP, _b.divideScalar(length)), new Vector3(1, 1, 1))
    this.add(new CylinderGeometry(end, radius, length, sides), material, _matrix)
  }

  /** A bar through several points. */
  pipe(material: Look, points: Point[], radius: number, sides = 8) {
    points.slice(1).forEach((point, i) => this.rod(material, points[i], point, radius, radius, sides))
  }

  /** Turned around the line through `at` along x; the profile is [distance from it, x]. */
  turned(material: Look, profile: Corner[], [x, y, z]: Point, sides = 24) {
    const geometry = new LatheGeometry(profile.map(([radius, along]) => new Vector2(Math.max(0, radius), along)), sides)
    this.add(creased(geometry).rotateZ(-Math.PI / 2).translate(x, y, z), material)
  }

  /** A plate cut out along a side view (z, y), `half` metres to both sides. `lean` moves the sides in at a height. */
  prism(material: Look, outline: Corner[], half: number, { cut = 0.02, lean, x = 0 }: { cut?: number; lean?: (y: number, z: number) => number; x?: number } = {}) {
    // The outline lies in x and y while it is pushed along z.
    const shape = new Shape(outline.map(([z, y]) => new Vector2(-z, y)))
    const geometry = new ExtrudeGeometry(shape, {
      depth: 2 * (half - cut), bevelEnabled: cut > 0, bevelThickness: cut, bevelSize: cut, bevelOffset: -cut, bevelSegments: 1, curveSegments: 1,
    })
    geometry.translate(0, 0, -(half - cut)).rotateY(Math.PI / 2)
    const { position } = geometry.attributes
    if (lean) {
      for (let i = 0; i < position.count; i++) {
        position.setX(i, position.getX(i) - Math.sign(position.getX(i)) * lean(position.getY(i), position.getZ(i)))
      }
    }
    geometry.computeVertexNormals()
    this.add(geometry.translate(x, 0, 0), material)
  }

  /** Between an outline seen from above (x, z) at one height and another one with as many corners. */
  frustum(material: Look, bottom: Corner[], y0: number, top: Corner[], y1: number) {
    const at = (corners: Corner[], y: number) => corners.map(([x, z]) => new Vector3(x, y, z))
    const [low, high] = [at(bottom, y0), at(top, y1)]
    const triangles: Vector3[] = []
    for (let i = 0; i < low.length; i++) {
      const k = (i + 1) % low.length
      triangles.push(low[i], low[k], high[i], low[k], high[k], high[i])
      if (i > 0 && k > 0) triangles.push(high[0], high[i], high[k], low[0], low[k], low[i])
    }
    this.add(outward(triangles), material)
  }

  /**
   * A curved sheet through rows of points. Rows follow each other forward, and
   * the points of a row go up the left side and then to the middle.
   */
  sheet(rows: Vector3[][], materialOf: (row: number, point: number) => Look | null, { mirror = true, flip = false, angle = SMOOTH_ANGLE } = {}) {
    const positions: number[] = []
    const looks: Look[] = []
    const side = (s: 1 | -1) => {
      for (let i = 0; i + 1 < rows.length; i++) {
        for (let j = 0; j + 1 < rows[i].length; j++) {
          const material = materialOf(i, j)
          if (!material) continue
          const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j], rows[i + 1][j + 1]]
          for (const corners of [[a, b, c], [b, d, c]]) {
            const triangle = (s === 1) === flip ? [corners[0], corners[2], corners[1]] : corners
            _a.subVectors(triangle[1], triangle[0]).cross(_b.subVectors(triangle[2], triangle[0]))
            if (_a.lengthSq() < 1e-14) continue
            for (const { x, y, z } of triangle) positions.push(x * s, y, z)
            looks.push(material)
          }
        }
      }
    }
    side(1)
    if (mirror) side(-1)
    if (!looks.length) return
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
    geometry.computeVertexNormals()
    const { position, normal } = toCreasedNormals(geometry, angle).attributes
    looks.forEach(({ color, finish }, t) => {
      const part = finish === 'glass' ? this.glass : this.solid
      _color.set(color)
      for (let i = t * 3; i < t * 3 + 3; i++) {
        part.positions.push(position.getX(i), position.getY(i), position.getZ(i))
        part.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
        part.colors.push(_color.r, _color.g, _color.b)
        if (finish !== 'glass') part.finishes.push(placeOf(finish))
      }
    })
  }

  /** Do the same on the left (1) and the right (-1). */
  both(draw: (side: 1 | -1) => void) {
    draw(1)
    draw(-1)
  }

  build(): Group {
    const group = new Group()
    const { plain, camo, glass } = vehicleMaterials()
    if (this.solid.positions.length) {
      this.soil()
      const geometry = toGeometry(this.solid)
      const { positions, normals, finishes } = this.solid
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array(finishes.flatMap((at) => [at, 0.5])), 2))
      geometry.setAttribute('uv1', new BufferAttribute(layPicture(positions, normals, this.options.camo ? CAMO_TILE : WEAR_TILE), 2))
      const mesh = new Mesh(geometry, this.options.camo ? camo : plain)
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
    if (this.glass.positions.length) group.add(new Mesh(toGeometry(this.glass), glass))
    return group
  }

  private soil() {
    const { mud = 0.5, height = 0 } = this.options
    const { positions, colors } = this.solid
    for (let i = 0; i < positions.length; i += 3) {
      const share = mud * 0.75 * (1 - smooth(positions[i + 1] + height, 0.1, MUD_HEIGHT))
      _color.setRGB(colors[i], colors[i + 1], colors[i + 2]).lerp(MUD, share).toArray(colors, i)
    }
  }
}

function toGeometry({ positions, normals, colors }: Part): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
  return geometry
}

/** Lay the picture flat on each triangle, from the side it faces. */
function layPicture(positions: number[], normals: number[], tile: number): Float32Array {
  const uvs = new Float32Array((positions.length / 3) * 2)
  for (let t = 0; t < positions.length; t += 9) {
    const facing = [0, 1, 2].map((axis) => Math.abs(normals[t + axis] + normals[t + 3 + axis] + normals[t + 6 + axis]))
    const axis = facing.indexOf(Math.max(...facing))
    const [u, v] = axis === 0 ? [2, 1] : axis === 1 ? [0, 2] : [0, 1]
    for (let i = 0; i < 3; i++) {
      uvs[((t / 3) + i) * 2] = positions[t + i * 3 + u] / tile
      uvs[((t / 3) + i) * 2 + 1] = positions[t + i * 3 + v] / tile
    }
  }
  return uvs
}

function creased(geometry: BufferGeometry): BufferGeometry {
  return toCreasedNormals(geometry.index ? geometry.toNonIndexed() : geometry, SMOOTH_ANGLE)
}

/** Flat triangles that all face away from the middle. */
function outward(corners: Vector3[]): BufferGeometry {
  const middle = corners.reduce((sum, corner) => sum.add(corner), new Vector3()).divideScalar(corners.length)
  const positions: number[] = []
  for (let i = 0; i < corners.length; i += 3) {
    let [a, b, c] = corners.slice(i, i + 3)
    _a.subVectors(b, a).cross(_b.subVectors(c, a))
    if (_a.dot(_b.subVectors(a, middle)) < 0) [b, c] = [c, b]
    for (const { x, y, z } of [a, b, c]) positions.push(x, y, z)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3))
  geometry.computeVertexNormals()
  return geometry
}

/** A box whose edges are cut off, so that they catch the light. */
function cutBox(w: number, h: number, d: number, cut: number): BufferGeometry {
  const [x, y] = [w / 2 - cut, h / 2 - cut]
  const shape = new Shape([new Vector2(-x, -y), new Vector2(x, -y), new Vector2(x, y), new Vector2(-x, y)])
  const geometry = new ExtrudeGeometry(shape, { depth: d - 2 * cut, bevelThickness: cut, bevelSize: cut, bevelSegments: 1, curveSegments: 1 })
  return geometry.translate(0, 0, -d / 2 + cut)
}

/** A smooth line through points, given by rising x, that never swings past them. */
export function curve(points: Corner[]): (x: number) => number {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]))
  const tangents = points.map((_, i) => {
    const [before, after] = [slopes[i - 1] ?? slopes[i], slopes[i] ?? slopes[i - 1]]
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  })
  return (x) => {
    let i = 0
    while (i < points.length - 2 && x > points[i + 1][0]) i++
    const [[x0, y0], [x1, y1]] = [points[i], points[i + 1]]
    const width = x1 - x0
    const t = clamp((x - x0) / width, 0, 1)
    const [t2, t3] = [t * t, t * t * t]
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * width * tangents[i] + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * width * tangents[i + 1]
  }
}
