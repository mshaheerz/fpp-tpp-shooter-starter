/**
 * Makes the climbable models in `public/assets/kenney/structures`: ramps, stairs,
 * platforms, containers and hills.
 *
 *   npm run structures
 *
 * Everything is in metres and one storey (2.6 m) high, so the parts fit together.
 * The low end of ramps and stairs is the front, +z.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT = 'public/assets/kenney/structures/Models/GLB format'
const STOREY = 2.6

type Vec = [number, number, number]

const COLORS = {
  plank: 0xa9793f,
  plankDark: 0x8a6033,
  beam: 0x6e4a27,
  concrete: 0x9aa0a3,
  concreteDark: 0x7d8387,
  steel: 0x5b646b,
  steelDark: 0x40474d,
  tread: 0x868f96,
  warning: 0xd9a227,
  red: 0xa6432f,
  redDark: 0x863425,
  blue: 0x2f6484,
  blueDark: 0x254f69,
  sack: 0xb5a275,
  sackDark: 0x9d8b62,
  grass: 0x6f8a4e,
  earth: 0x7f8f55,
  rope: 0xb99d6b,
} as const
type Color = keyof typeof COLORS

class Model {
  private parts = new Map<Color, { positions: number[]; normals: number[] }>()

  triangle(color: Color, a: Vec, b: Vec, c: Vec) {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const length = Math.hypot(...normal)
    if (length < 1e-9) return
    let part = this.parts.get(color)
    if (!part) this.parts.set(color, (part = { positions: [], normals: [] }))
    part.positions.push(...a, ...b, ...c)
    for (let i = 0; i < 3; i++) part.normals.push(...normal.map((value) => value / length))
  }

  /** Corners counterclockwise, seen from outside. */
  quad(color: Color, a: Vec, b: Vec, c: Vec, d: Vec) {
    this.triangle(color, a, b, c)
    this.triangle(color, a, c, d)
  }

  /** A box whose top and bottom may slope along z: `drop` is how much lower the +z end is. */
  box(color: Color, [x1, y1, z1]: Vec, [x2, y2, z2]: Vec, drop = 0) {
    const at = (x: number, y: number, z: number): Vec => [x, Math.max(0, z === z2 ? y - drop : y), z]
    const [a, b, c, d] = [at(x1, y1, z2), at(x2, y1, z2), at(x2, y1, z1), at(x1, y1, z1)]
    const [e, f, g, h] = [at(x1, y2, z2), at(x2, y2, z2), at(x2, y2, z1), at(x1, y2, z1)]
    this.quad(color, e, f, g, h)
    this.quad(color, d, c, b, a)
    this.quad(color, a, b, f, e)
    this.quad(color, c, d, h, g)
    this.quad(color, b, c, g, f)
    this.quad(color, d, a, e, h)
  }

  /** An upright column with flat sides; `topRadius` differs for a cone. */
  column(color: Color, [x, y1, z]: Vec, y2: number, radius: number, sides: number, topRadius = radius) {
    const ring = (y: number, r: number, i: number): Vec => {
      const angle = (i / sides) * Math.PI * 2
      return [x + r * Math.cos(angle), y, z - r * Math.sin(angle)]
    }
    for (let i = 0; i < sides; i++) {
      this.quad(color, ring(y1, radius, i), ring(y1, radius, i + 1), ring(y2, topRadius, i + 1), ring(y2, topRadius, i))
      this.triangle(color, [x, y2, z], ring(y2, topRadius, i), ring(y2, topRadius, i + 1))
    }
  }

  save(name: string) {
    const chunks: Buffer[] = []
    const accessors: object[] = []
    const bufferViews: object[] = []
    let offset = 0
    const add = (values: number[], bounds: boolean) => {
      const data = Buffer.from(new Float32Array(values).buffer)
      bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.length })
      offset += data.length
      chunks.push(data)
      const axis = (i: number) => values.filter((_, at) => at % 3 === i).map(Math.fround)
      const reduce = (pick: (a: number, b: number) => number) => [0, 1, 2].map((i) => axis(i).reduce((a, b) => pick(a, b)))
      accessors.push({
        bufferView: bufferViews.length - 1, componentType: 5126, count: values.length / 3, type: 'VEC3',
        ...(bounds && { min: reduce(Math.min), max: reduce(Math.max) }),
      })
      return accessors.length - 1
    }
    const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
    const materials: object[] = []
    const primitives = [...this.parts].map(([color, { positions, normals }]) => {
      const hex = COLORS[color]
      const rgb = [hex >> 16, (hex >> 8) & 255, hex & 255].map((value) => linear(value / 255))
      materials.push({ name: color, pbrMetallicRoughness: { baseColorFactor: [...rgb, 1], metallicFactor: 0, roughnessFactor: 0.95 } })
      return { attributes: { POSITION: add(positions, true), NORMAL: add(normals, false) }, material: materials.length - 1 }
    })
    const json = {
      asset: { version: '2.0', generator: 'scripts/build-structures.ts' },
      scene: 0, scenes: [{ nodes: [0] }], nodes: [{ name, mesh: 0 }], meshes: [{ name, primitives }],
      materials, accessors, bufferViews, buffers: [{ byteLength: offset }],
    }
    let text = Buffer.from(JSON.stringify(json))
    text = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')])
    const header = (length: number, type: number) => {
      const buffer = Buffer.alloc(8)
      buffer.writeUInt32LE(length, 0)
      buffer.writeUInt32LE(type, 4)
      return buffer
    }
    const body = Buffer.concat([header(text.length, 0x4e4f534a), text, header(offset, 0x004e4942), ...chunks])
    const start = Buffer.alloc(12)
    start.write('glTF', 0)
    start.writeUInt32LE(2, 4)
    start.writeUInt32LE(body.length + 12, 8)
    writeFileSync(join(OUT, `${name}.glb`), Buffer.concat([start, body]))
  }
}

/** Planks side by side along x or z, with their tops at `top`. */
function deck(model: Model, width: number, depth: number, top: number, colors: [Color, Color], along: 'x' | 'z') {
  const [span, length] = along === 'x' ? [depth, width] : [width, depth]
  const count = Math.round(span / 0.4)
  for (let i = 0; i < count; i++) {
    const [from, to] = [-span / 2 + (i * span) / count, -span / 2 + ((i + 1) * span) / count]
    const color = colors[i % 3 === 1 ? 1 : 0]
    if (along === 'x') model.box(color, [-length / 2, top - 0.12, from], [length / 2, top, to])
    else model.box(color, [from, top - 0.12, -length / 2], [to, top, length / 2])
  }
}

function legs(model: Model, width: number, depth: number, top: number, thick: number, color: Color) {
  for (const x of [-width / 2, width / 2 - thick]) {
    for (const z of [-depth / 2, depth / 2 - thick]) model.box(color, [x, 0, z], [x + thick, top, z + thick])
  }
}

function rampWood() {
  const model = new Model()
  const [width, length] = [3, 5.2]
  const boards = 13
  for (let i = 0; i < boards; i++) {
    const [z1, z2] = [-length / 2 + (i * length) / boards, -length / 2 + ((i + 1) * length) / boards]
    const top = STOREY * (1 - i / boards)
    const drop = STOREY / boards
    model.box(i % 3 === 1 ? 'plankDark' : 'plank', [-width / 2, Math.max(0, top - 0.14), z1], [width / 2, top, z2], Math.min(drop, top))
  }
  for (const x of [-width / 2 + 0.05, width / 2 - 0.2]) {
    model.box('beam', [x, 0, -length / 2], [x + 0.15, STOREY - 0.15, -length / 2 + 0.15])
    model.box('beam', [x, 0, -0.1], [x + 0.15, STOREY / 2 - 0.12, 0.05])
  }
  model.box('beam', [-width / 2 + 0.05, 1.1, -length / 2 + 0.02], [width / 2 - 0.05, 1.3, -length / 2 + 0.12])
  model.save('ramp-wood')
}

function rampConcrete() {
  const model = new Model()
  const [x, z] = [2, 2.6]
  model.quad('concrete', [-x, 0, z], [x, 0, z], [x, STOREY, -z], [-x, STOREY, -z])
  model.quad('concreteDark', [x, 0, -z], [-x, 0, -z], [-x, STOREY, -z], [x, STOREY, -z])
  model.triangle('concreteDark', [x, 0, z], [x, 0, -z], [x, STOREY, -z])
  model.triangle('concreteDark', [-x, 0, -z], [-x, 0, z], [-x, STOREY, -z])
  model.save('ramp-concrete')
}

function stairsMetal() {
  const model = new Model()
  const [half, steps, rise, tread] = [1, 13, 0.2, 0.3]
  const front = (steps * tread) / 2
  for (let i = 0; i < steps; i++) {
    const z = front - i * tread
    model.box('tread', [-half + 0.08, (i + 1) * rise - 0.06, z - tread - 0.03], [half - 0.08, (i + 1) * rise, z])
    model.box('steelDark', [-half + 0.08, i * rise, z - tread], [half - 0.08, (i + 1) * rise - 0.06, z - tread + 0.03])
  }
  for (const x of [-half, half - 0.08]) {
    // The side beam, then a rail on posts.
    model.box('steel', [x, STOREY - 0.3, -front], [x + 0.08, STOREY, front], STOREY - 0.3)
    model.box('warning', [x, STOREY + 0.85, -front], [x + 0.08, STOREY + 0.93, front], STOREY - 0.1)
    for (const t of [0.02, 0.5, 0.96]) {
      const z = -front + t * front * 2
      const y = STOREY - t * (STOREY - 0.1)
      model.box('steel', [x, y - 0.25, z], [x + 0.08, y + 0.88, z + 0.06])
    }
    model.box('steelDark', [x, 0, -front], [x + 0.08, STOREY - 0.2, -front + 0.1])
  }
  model.save('stairs-metal')
}

function platformWood() {
  const model = new Model()
  deck(model, 4, 4, STOREY, ['plank', 'plankDark'], 'x')
  legs(model, 4, 4, STOREY - 0.12, 0.2, 'beam')
  for (const z of [-2, 1.85]) model.box('beam', [-2, STOREY - 0.32, z], [2, STOREY - 0.12, z + 0.15])
  for (const x of [-2, 1.85]) model.box('beam', [x, STOREY - 0.32, -2], [x + 0.15, STOREY - 0.12, 2])
  model.save('platform-wood')
}

function platformMetal() {
  const model = new Model()
  deck(model, 4, 2, STOREY, ['tread', 'steel'], 'x')
  legs(model, 4, 2, STOREY - 0.12, 0.12, 'steelDark')
  for (const z of [-1, 0.92]) model.box('warning', [-2, STOREY - 0.2, z], [2, STOREY - 0.1, z + 0.08])
  model.save('platform-metal')
}

/** Has no legs: its ends rest on platforms or containers. */
function bridgeWood() {
  const model = new Model()
  deck(model, 8, 2.4, 0.25, ['plank', 'plankDark'], 'z')
  // `deck` lays boards across the walking direction, x.
  for (const z of [-1.2, 1.05]) model.box('beam', [-4, 0, z], [4, 0.13, z + 0.15])
  model.save('bridge-wood')
}

function container(name: string, main: Color, dark: Color) {
  const model = new Model()
  const [x, z] = [3, 1.2]
  model.box(dark, [-x, 0, -z], [x, 0.15, z])
  model.box(main, [-x + 0.05, 0.15, -z + 0.05], [x - 0.05, STOREY - 0.12, z - 0.05])
  model.box(dark, [-x, STOREY - 0.12, -z], [x, STOREY, z])
  for (let i = 0; i <= 14; i++) {
    const at = -x + 0.1 + (i * (2 * x - 0.3)) / 14
    for (const side of [-z, z - 0.05]) model.box(i % 14 ? main : dark, [at, 0.15, side], [at + 0.12, STOREY - 0.12, side + 0.05])
  }
  for (const at of [-0.7, -0.35, 0.3, 0.65]) model.box('tread', [x - 0.05, 0.2, at], [x, STOREY - 0.2, at + 0.05])
  model.save(name)
}

function sandbags() {
  const model = new Model()
  const [rows, bags, height] = [5, 4, 0.26]
  for (let row = 0; row < rows; row++) {
    const offset = row % 2 ? 0.15 : -0.15
    for (let i = 0; i < bags; i++) {
      // Flush on all sides, or the rows would work as steps.
      const from = i === 0 ? -1.2 : -1.2 + offset + i * 0.6 + 0.01
      const to = i === bags - 1 ? 1.2 : -1.2 + offset + (i + 1) * 0.6 - 0.01
      model.box((i + row) % 2 ? 'sack' : 'sackDark', [from, row * height, -0.4], [to, (row + 1) * height, 0.4])
    }
  }
  model.save('sandbags')
}

/** Height of a hill: a flat top, then an even slope down to the ground. */
export function hillHeight([halfX, halfZ, height, top]: readonly number[], x: number, z: number): number {
  const angle = Math.atan2(z / halfZ, x / halfX)
  const wobble = 1 - 0.05 - 0.05 * Math.sin(angle * 3 + 1) * Math.cos(angle * 2)
  const t = Math.min(1, Math.max(0, (Math.hypot(x / halfX, z / halfZ) / wobble - top) / (1 - top)))
  return height * (1 - t * t * (3 - 2 * t))
}

/** Half length and width, height, and the part of the radius that is flat. */
export const HILLS = {
  'hill-small': [9, 9, 2.4, 0.2],
  'hill-large': [20, 20, 5.5, 0.2],
  'hill-long': [22, 11, 3, 0.2],
} as const

function hill(name: keyof typeof HILLS) {
  const model = new Model()
  const shape = HILLS[name]
  const [halfX, halfZ] = shape
  const [rings, sides] = [10, 32]
  const at = (ring: number, side: number): Vec => {
    const angle = (side / sides) * Math.PI * 2
    const [x, z] = [(ring / rings) * halfX * Math.cos(angle), (ring / rings) * halfZ * Math.sin(angle)]
    return [x, hillHeight(shape, x, z), z]
  }
  for (let ring = 0; ring < rings; ring++) {
    for (let side = 0; side < sides; side++) {
      model.quad('grass', at(ring, side), at(ring, side + 1), at(ring + 1, side + 1), at(ring + 1, side))
    }
  }
  model.save(name)
}

// The parkour parts. People walk along z, and a course is 1 m high.
const COURSE = 1

/** Narrow wood to balance on. Its ends rest on trestles, platforms or containers. */
function plank(name: string, width: number, length: number, thick: number) {
  const model = new Model()
  model.box('plank', [-width / 2, 0, -length / 2], [width / 2, thick, length / 2])
  model.save(name)
}

/** A narrow way up, high at -z. */
function beamRamp() {
  const model = new Model()
  const [half, length] = [0.2, 4]
  model.box('plank', [-half, COURSE - 0.1, -length / 2], [half, COURSE, length / 2], COURSE)
  // Cleats across it, low enough to walk over.
  for (let i = 1; i < 8; i++) {
    const t = i / 8
    const y = COURSE * (1 - t)
    model.box('plankDark', [-half, y, -length / 2 + t * length - 0.03], [half, y + 0.025, -length / 2 + t * length + 0.03])
  }
  model.box('beam', [-half, 0, -length / 2 + 0.02], [half, COURSE - 0.1, -length / 2 + 0.12])
  model.save('ramp-beam-wood')
}

/** Holds up planks: the top is one thickness below the course. */
function trestle() {
  const model = new Model()
  const top = COURSE - 0.12
  model.box('beam', [-0.6, top - 0.14, -0.15], [0.6, top, 0.15])
  for (const x of [-0.55, 0.43]) for (const z of [-0.3, 0.18]) model.box('beam', [x, 0, z], [x + 0.12, top - 0.14, z + 0.12])
  for (const x of [-0.55, 0.43]) model.box('plankDark', [x, 0.3, -0.18], [x + 0.12, 0.4, 0.18])
  model.save('trestle-wood')
}

/** Planks with gaps that hang between two ends, with a rope on each side. */
function hangingBridge() {
  const model = new Model()
  const [length, half, sag, boards] = [8, 0.6, 0.55, 26]
  const low = (z: number) => sag * (z / (length / 2)) ** 2
  for (let i = 0; i < boards; i++) {
    const z = -length / 2 + ((i + 0.5) * length) / boards
    const y = low(z)
    model.box(i % 3 === 1 ? 'plankDark' : 'plank', [-half, y, z - 0.125], [half, y + 0.06, z + 0.125])
  }
  const pieces = 16
  for (const side of [-1, 1]) {
    const x = side * (half + 0.03)
    for (let i = 0; i < pieces; i++) {
      const [z1, z2] = [-length / 2 + (i * length) / pieces, -length / 2 + ((i + 1) * length) / pieces]
      for (const [lift, thick] of [[0, 0.05], [0.95, 0.05]]) {
        model.box('rope', [x - 0.025, low(z1) + lift, z1], [x + 0.025, low(z1) + lift + thick, z2], low(z1) - low(z2))
      }
      if (i) model.box('rope', [x - 0.012, low(z1), z1 - 0.012], [x + 0.012, low(z1) + 0.95, z1 + 0.012])
    }
    for (const z of [-length / 2, length / 2 - 0.1]) model.box('beam', [x - 0.05, sag - 0.25, z], [x + 0.05, sag + 1.1, z + 0.1])
  }
  model.save('bridge-hanging-wood')
}

/** A closed plywood box with battens, to vault, climb and stack. */
function block(name: string, width: number, height: number, depth: number) {
  const model = new Model()
  const [x, z] = [width / 2, depth / 2]
  model.box('plank', [-x + 0.02, 0, -z + 0.02], [x - 0.02, height - 0.06, z - 0.02])
  model.box('plankDark', [-x, height - 0.06, -z], [x, height, z])
  for (const sx of [-x, x - 0.1]) for (const sz of [-z, z - 0.1]) model.box('beam', [sx, 0, sz], [sx + 0.1, height - 0.06, sz + 0.1])
  model.save(name)
}

/** A slope to run up; the high end is at -z. */
function wedge() {
  const model = new Model()
  const [x, z] = [1, 1.2]
  model.quad('plank', [-x, 0, z], [x, 0, z], [x, COURSE, -z], [-x, COURSE, -z])
  model.quad('plankDark', [x, 0, -z], [-x, 0, -z], [-x, COURSE, -z], [x, COURSE, -z])
  model.triangle('plankDark', [x, 0, z], [x, 0, -z], [x, COURSE, -z])
  model.triangle('plankDark', [-x, 0, -z], [-x, 0, z], [-x, COURSE, -z])
  model.save('wedge-wood')
}

function post(name: string, height: number, radius: number, sides: number, color: Color, topRadius = radius) {
  const model = new Model()
  model.column(color, [0, 0, 0], height, radius, sides, topRadius)
  model.save(name)
}

/** Steps of different heights and depths, up and down again. */
function unevenSteps() {
  const model = new Model()
  const steps = [[0.14, 0.5], [0.38, 0.45], [0.5, 0.7], [0.82, 0.4], [1, 1.1], [0.72, 0.5], [0.55, 0.35], [0.2, 0.6]]
  let z = steps.reduce((sum, [, depth]) => sum + depth, 0) / 2
  steps.forEach(([height, depth], i) => {
    model.box(i % 2 ? 'concreteDark' : 'concrete', [-1, 0, z - depth], [1, height, z])
    z -= depth
  })
  model.save('steps-uneven')
}

/** A low round hill of concrete. */
function dome() {
  const model = new Model()
  const [radius, height, rings, sides] = [1.8, 0.8, 8, 24]
  const at = (ring: number, side: number): Vec => {
    const [t, angle] = [ring / rings, (side / sides) * Math.PI * 2]
    return [t * radius * Math.cos(angle), height * Math.cos((t * Math.PI) / 2), t * radius * Math.sin(angle)]
  }
  for (let ring = 0; ring < rings; ring++) {
    for (let side = 0; side < sides; side++) model.quad('concrete', at(ring, side), at(ring, side + 1), at(ring + 1, side + 1), at(ring + 1, side))
  }
  model.save('dome-concrete')
}

/** A pipe that lies across the way. */
function pipe() {
  const model = new Model()
  const [half, radius, sides] = [1.5, 0.45, 20]
  const at = (x: number, i: number): Vec => {
    const angle = (i / sides) * Math.PI * 2
    return [x, radius + radius * Math.sin(angle), radius * Math.cos(angle)]
  }
  for (let i = 0; i < sides; i++) {
    model.quad('concrete', at(-half, i + 1), at(-half, i), at(half, i), at(half, i + 1))
    model.triangle('concreteDark', [half, radius, 0], at(half, i + 1), at(half, i))
    model.triangle('concreteDark', [-half, radius, 0], at(-half, i), at(-half, i + 1))
  }
  model.save('pipe-concrete')
}

/** A wall with one opening to climb through, `sill` above the ground. */
function windowWall(name: string, sill: number) {
  const model = new Model()
  const [x, z, top, half] = [1.5, 0.12, 3.1, 0.65]
  const head = sill + 1.3
  model.box('plank', [-x, 0, -z], [x, sill, z])
  model.box('plank', [-x, head, -z], [x, top, z])
  model.box('plankDark', [-x, sill, -z], [-half, head, z])
  model.box('plankDark', [half, sill, -z], [x, head, z])
  model.save(name)
}

mkdirSync(OUT, { recursive: true })
rampWood()
rampConcrete()
stairsMetal()
platformWood()
platformMetal()
bridgeWood()
container('container-red', 'red', 'redDark')
container('container-blue', 'blue', 'blueDark')
sandbags()
plank('plank-wood', 0.4, 4, 0.06)
plank('beam-wood', 0.25, 4, 0.12)
plank('beam-long-wood', 0.3, 8, 0.2)
beamRamp()
trestle()
hangingBridge()
block('block-wood-low', 2, 0.5, 1)
block('block-wood-middle', 2, 1, 1)
block('block-wood-high', 2, 1.6, 1.4)
block('block-wood-tall', 2, 2.2, 1.4)
block('hurdle-wood', 2.4, 0.9, 0.2)
wedge()
post('post-wood', COURSE, 0.25, 16, 'beam')
post('post-wood-low', 0.4, 0.3, 16, 'beam')
post('post-hexagon', 0.7, 0.6, 6, 'concrete')
post('cone-concrete', 0.6, 0.9, 20, 'concreteDark', 0.35)
unevenSteps()
dome()
pipe()
windowWall('window-wood', 1)
windowWall('window-wood-high', 1.5)
for (const name of Object.keys(HILLS) as (keyof typeof HILLS)[]) hill(name)
