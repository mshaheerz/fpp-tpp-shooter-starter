import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace,
  TextureLoader, Vector3, type Object3D, type Texture,
} from 'three'

/**
 * Realistic stand-ins for the simple props. A map with `realistic` keeps its
 * layout, and each prop keeps its size and shape for people and bullets; only
 * what is drawn changes. Props without a stand-in here stay as they are.
 */
const FOLDER = './assets/real/'

/** Photo surfaces, with the size (m) one picture covers and how much brighter than the photo they are. */
const SURFACES = {
  slabs: { tile: 4, bumps: 1.2, gain: 1.15 },
  concrete: { tile: 3, bumps: 1, gain: 1.15 },
  corrugated: { tile: 2.4, bumps: 1.6, gain: 1.9 },
  rust: { tile: 2, bumps: 1, gain: 1.35 },
  wood: { tile: 1.6, bumps: 1, gain: 1.7 },
  sack: { tile: 0.5, bumps: 0.7, gain: 1 },
  dirt: { tile: 4.5, bumps: 1.1, gain: 1 },
} as const
type SurfaceName = keyof typeof SURFACES

const loader = new TextureLoader()
const materials = new Map<SurfaceName, Promise<MeshStandardMaterial>>()

/** One material per surface for all props, so they are drawn together. */
function surface(name: SurfaceName): Promise<MeshStandardMaterial> {
  let material = materials.get(name)
  if (!material) {
    material = loadSurface(name)
    // Let a failed download be tried again.
    material.catch(() => materials.delete(name))
    materials.set(name, material)
  }
  return material
}

async function loadSurface(name: SurfaceName) {
  const load = async (suffix: string): Promise<Texture> => {
    const texture = await loader.loadAsync(`${FOLDER}surfaces/${name}${suffix}.webp`)
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.anisotropy = 4
    return texture
  }
  const [map, normalMap, arm] = await Promise.all([load(''), load('-normal'), load('-arm')])
  map.colorSpace = SRGBColorSpace
  const material = new MeshStandardMaterial({ map, normalMap, roughnessMap: arm, aoMap: arm, metalness: 0, vertexColors: true })
  material.normalScale.setScalar(SURFACES[name].bumps)
  material.color.setScalar(SURFACES[name].gain)
  return material
}

type Point = [number, number, number]

/** Collects boxes and other shapes, in metres, by the surface they are made of. */
class Shape {
  readonly parts = new Map<SurfaceName, { positions: number[]; normals: number[]; colors: number[] }>()

  box(name: SurfaceName, tint: number, min: Point, max: Point) {
    const size = max.map((value, i) => value - min[i])
    const geometry = new BoxGeometry(size[0], size[1], size[2])
    geometry.translate(min[0] + size[0] / 2, min[1] + size[1] / 2, min[2] + size[2] / 2)
    this.add(name, tint, geometry)
  }

  add(name: SurfaceName, tint: number, source: BufferGeometry) {
    const { position, normal } = (source.index ? source.toNonIndexed() : source).attributes
    let part = this.parts.get(name)
    if (!part) this.parts.set(name, (part = { positions: [], normals: [], colors: [] }))
    const color = new Color(tint)
    for (let i = 0; i < position.count; i++) {
      part.positions.push(position.getX(i), position.getY(i), position.getZ(i))
      part.normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      part.colors.push(color.r, color.g, color.b)
    }
  }
}

/** Lay a picture flat on every triangle. Wood and ribs run along the longer side of a board. */
function project(name: SurfaceName, positions: number[], normals: number[]): Float32Array {
  const { tile } = SURFACES[name]
  const uvs = new Float32Array((positions.length / 3) * 2)
  for (let t = 0; t < positions.length / 9; t++) {
    const at = t * 9
    const flat = [0, 1, 2].map((axis) => Math.abs(normals[at + axis] + normals[at + 3 + axis] + normals[at + 6 + axis]))
    const facing = flat.indexOf(Math.max(...flat))
    let [u, v] = facing === 0 ? [2, 1] : facing === 1 ? [0, 2] : [0, 1]
    const range = (axis: number) => {
      const values = [positions[at + axis], positions[at + 3 + axis], positions[at + 6 + axis]]
      return [Math.min(...values), Math.max(...values)]
    }
    let shift = 0
    if (name === 'wood') {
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
async function build(shape: Shape, scale: number): Promise<Group> {
  const group = new Group()
  for (const [name, { positions, normals, colors }] of shape.parts) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('uv', new BufferAttribute(project(name, positions, normals), 2))
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions.map((value) => value / scale)), 3))
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3))
    const mesh = new Mesh(geometry, await surface(name))
    mesh.castShadow = mesh.receiveShadow = true
    group.add(mesh)
  }
  return group
}

type Maker = (size: Vector3) => Shape

/** A wall panel of concrete slabs between two posts, with a cap. */
const wall: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  shape.box('slabs', 0xffffff, [-x / 2 + 0.12, 0, -z / 2], [x / 2 - 0.12, y - 0.12, z / 2])
  shape.box('concrete', 0xd8d4cc, [-x / 2, y - 0.14, -z / 2], [x / 2, y, z / 2])
  shape.box('concrete', 0xc4c0b8, [-x / 2, 0, -z / 2], [x / 2, 0.35, z / 2])
  for (const side of [-1, 1]) {
    const [from, to] = side < 0 ? [-z / 2, -z / 2 + 0.17] : [z / 2 - 0.17, z / 2]
    shape.box('concrete', 0xd0ccc4, [-x / 2 + 0.03, 0.35, from], [x / 2 - 0.03, y - 0.14, to])
  }
  return shape
}

/** Boards behind a frame. */
const crate = (tint: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const [hx, hz, beam, inset] = [x / 2, z / 2, 0.11, 0.035]
  const color = new Color(tint)
  const frame = color.clone().multiplyScalar(0.72).getHex()
  shape.box('wood', tint, [-hx + inset, inset, -hz + inset], [hx - inset, y - inset, hz - inset])
  for (const sx of [-hx, hx - beam]) for (const sz of [-hz, hz - beam]) shape.box('wood', frame, [sx, 0, sz], [sx + beam, y, sz + beam])
  for (const sy of [0, y - beam]) {
    for (const sz of [-hz, hz - beam]) shape.box('wood', frame, [-hx + beam, sy, sz], [hx - beam, sy + beam, sz + beam])
    for (const sx of [-hx, hx - beam]) shape.box('wood', frame, [sx, sy, -hz + beam], [sx + beam, sy + beam, hz - beam])
  }
  // A long crate gets a frame in the middle too.
  if (z > x * 1.5) for (const sx of [-hx, hx - inset]) shape.box('wood', frame, [sx, beam, -beam / 2], [sx + inset, y - beam, beam / 2])
  return shape
}

const container = (paint: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const [hx, hz, post] = [x / 2, z / 2, 0.14]
  const frame = new Color(paint).multiplyScalar(0.75).getHex()
  shape.box('corrugated', paint, [-hx + 0.05, 0.1, -hz + 0.05], [hx - 0.05, y - 0.06, hz - 0.05])
  for (const sx of [-hx, hx - post]) for (const sz of [-hz, hz - post]) shape.box('rust', frame, [sx, 0, sz], [sx + post, y, sz + post])
  for (const sy of [0, y - post]) {
    for (const sz of [-hz, hz - post]) shape.box('rust', frame, [-hx + post, sy, sz], [hx - post, sy + post, sz + post])
    for (const sx of [-hx, hx - post]) shape.box('rust', frame, [sx, sy, -hz + post], [sx + post, sy + post, hz - post])
  }
  // The doors: a gap in the middle and four locking bars.
  shape.box('rust', 0x2b2b2b, [hx - 0.045, post, -0.02], [hx - 0.035, y - post, 0.02])
  for (const bar of [-0.75, -0.3, 0.3, 0.75]) {
    const rod = new CylinderGeometry(0.022, 0.022, y - 0.3, 8).translate(hx - 0.02, y / 2, bar)
    shape.add('rust', 0xa9a9a4, rod)
    shape.box('rust', 0x8b8b86, [hx - 0.045, 1.1, bar - 0.02], [hx, 1.15, bar + 0.18])
  }
  return shape
}

/** A bag: a box with round edges that sags a little. */
function bag(length: number, height: number, depth: number) {
  const geometry = new BoxGeometry(2, 2, 2, 8, 4, 5).toNonIndexed()
  const { position, normal } = geometry.attributes
  const point = new Vector3()
  const round = (value: number) => Math.abs(value) ** 4
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i)
    point.divideScalar((round(point.x) + round(point.y) + round(point.z)) ** 0.25)
    const { x, y, z } = point
    position.setXYZ(i, (x * length) / 2, (y * height) / 2, (z * depth) / 2)
    point.set((x ** 3 * 2) / length, (y ** 3 * 2) / height, (z ** 3 * 2) / depth).normalize()
    normal.setXYZ(i, point.x, point.y, point.z)
  }
  return geometry
}

const sandbags: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  const [rows, bags] = [5, 4]
  const [long, high] = [x / bags, y / rows]
  // Fills the gaps between the bags.
  shape.box('sack', 0x5d5340, [-x / 2 + 0.12, 0, -z / 2 + 0.1], [x / 2 - 0.12, y - 0.1, z / 2 - 0.1])
  for (let row = 0; row < rows; row++) {
    for (let i = row % 2 ? 0 : -0.5; i < bags; i++) {
      const from = Math.max(-x / 2, -x / 2 + i * long)
      const to = Math.min(x / 2, -x / 2 + (i + 1) * long)
      const shade = 0.86 + (((row * 5 + Math.ceil(i) * 3) % 7) / 7) * 0.2
      const color = new Color(0xe6d9b8).multiplyScalar(shade).getHex()
      shape.add('sack', color, bag(to - from + 0.03, high + 0.05, z).translate((from + to) / 2, (row + 0.5) * high, 0))
    }
  }
  return shape
}

const tank: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  const radius = Math.min(y - 0.12, z) / 2
  const middle = y - radius
  const drum = new CylinderGeometry(radius, radius, x - 0.3, 24).rotateZ(Math.PI / 2).translate(0, middle, 0)
  shape.add('rust', 0xe9e4d8, drum)
  for (const side of [-1, 1]) {
    const cap = new CylinderGeometry(radius * 0.72, radius, 0.15, 24).rotateZ((-side * Math.PI) / 2).translate(side * (x / 2 - 0.075), middle, 0)
    shape.add('rust', 0xd6d0c2, cap)
    shape.add('rust', 0x7a766c, new CylinderGeometry(radius + 0.015, radius + 0.015, 0.06, 24).rotateZ(Math.PI / 2).translate(side * x * 0.27, middle, 0))
    shape.box('concrete', 0xffffff, [side * x * 0.27 - 0.12, 0, -z * 0.42], [side * x * 0.27 + 0.12, middle - radius * 0.55, z * 0.42])
  }
  return shape
}

const sheet: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  shape.box('corrugated', 0xb4aca0, [-x / 2 + 0.03, 0.04, -z / 4], [x / 2 - 0.03, y - 0.03, z / 4])
  for (const sx of [-x / 2, x / 2 - 0.08]) shape.box('rust', 0x8f8a80, [sx, 0, -z / 2], [sx + 0.08, y, z / 2])
  for (const sy of [0, y - 0.08]) shape.box('rust', 0x8f8a80, [-x / 2 + 0.08, sy, -z / 2], [x / 2 - 0.08, sy + 0.08, z / 2])
  return shape
}

const MAKERS: Record<string, Maker> = {
  wall,
  crate: crate(0xffffff),
  box: crate(0xd9c9ae),
  'box-large': crate(0xbfb7a6),
  'container-red': container(0xb5402b),
  'container-blue': container(0x2f6f95),
  sandbags,
  'detail-tank': tank,
  'metal-panel': sheet,
}

/** Models from Poly Haven. With more than one, neighbours differ. */
const MODELS: Record<string, string[]> = {
  barrel: ['barrel-red', 'barrel-blue'],
  'wall-low': ['road-barrier'],
  'debris-tire': ['tyre'],
  truck: ['covered-car'],
  van: ['covered-car'],
  'truck-flat': ['covered-car'],
  delivery: ['covered-car'],
}

/** Models with a shape of their own, so people and bullets must meet that one. Drawn this large (m per unit). */
const OWN_SHAPE: Record<string, number> = { 'covered-car': 1.15 }

/** What the parts of our own ramps, stairs and platforms are made of, by their colour's name. */
const PAINT: Record<string, [SurfaceName, number]> = {
  plank: ['wood', 0xffffff],
  plankDark: ['wood', 0xcfc6ba],
  beam: ['wood', 0x9c8a78],
  concrete: ['concrete', 0xffffff],
  concreteDark: ['concrete', 0xd2cec8],
  steel: ['rust', 0x8d918f],
  steelDark: ['rust', 0x6c706e],
  tread: ['rust', 0xb9b9b2],
  warning: ['rust', 0xe0b030],
}
/** Props of one piece that only need another surface. */
const WHOLE: Record<string, [SurfaceName, number]> = {
  'structure-metal-roof': ['rust', 0xb8aca0],
  'light-curved': ['rust', 0x74787a],
}
const PAINTED = /\/structures\//

const nameOf = (url: string) => url.slice(url.lastIndexOf('/') + 1, -'.glb'.length)

/** The model files a realistic map needs on top of the simple ones. */
export function realisticModels(urls: Iterable<string>): string[] {
  return [...new Set([...urls].flatMap((url) => MODELS[nameOf(url)] ?? []))].map((model) => `${FOLDER}${model}.glb`)
}

export interface RealisticProp {
  /** Goes where the simple prop is, at the same scale. */
  object: Object3D
  /** True if it also replaces the shape that people and bullets meet. */
  hasOwnShape: boolean
}

const made = new Map<string, Promise<Group>>()

/**
 * The realistic version of a prop, or null if there is none.
 * `simple` is the prop as it is loaded, `scale` the size the layout gives it.
 */
export async function realisticProp(
  url: string,
  simple: Object3D,
  scale: number,
  at: { x: number; z: number },
  loadModel: (url: string) => Promise<Object3D>,
): Promise<RealisticProp | null> {
  const name = nameOf(url)
  const choices = MODELS[name]
  if (choices) {
    const model = choices[Math.abs(Math.round(at.x * 3 + at.z * 5)) % choices.length]
    const object = await loadModel(`${FOLDER}${model}.glb`)
    const own = OWN_SHAPE[model]
    if (!own) return { object, hasOwnShape: false }
    object.scale.setScalar(own / scale)
    return { object: new Group().add(object), hasOwnShape: true }
  }
  if (!MAKERS[name] && !WHOLE[name] && !PAINTED.test(url)) return null

  const key = `${url}|${scale}`
  let group = made.get(key)
  if (!group) {
    group = make(name, simple, scale)
    group.catch(() => made.delete(key))
    made.set(key, group)
  }
  return { object: (await group).clone(true), hasOwnShape: false }
}

async function make(name: string, simple: Object3D, scale: number): Promise<Group> {
  const meshes: Mesh[] = []
  const parent = new Group().add(simple.clone(true))
  parent.children[0].position.set(0, 0, 0)
  parent.children[0].rotation.set(0, 0, 0)
  parent.children[0].scale.setScalar(scale)
  parent.updateMatrixWorld(true)
  parent.traverse((node) => { if ((node as Mesh).isMesh) meshes.push(node as Mesh) })
  const parts = meshes.map((mesh) => ({ mesh, geometry: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) }))

  if (MAKERS[name]) {
    const size = new Vector3()
    for (const { geometry } of parts) {
      geometry.computeBoundingBox()
      size.max(geometry.boundingBox!.getSize(new Vector3()))
    }
    return build(MAKERS[name](size), scale)
  }
  const shape = new Shape()
  for (const { mesh, geometry } of parts) {
    const paint = WHOLE[name] ?? PAINT[(mesh.material as MeshStandardMaterial).name] ?? ['concrete', 0xffffff]
    shape.add(paint[0], paint[1], geometry)
  }
  return build(shape, scale)
}

/** Bare earth for a flat ground of `size` metres. */
export async function realisticGround(size: number): Promise<MeshStandardMaterial> {
  const material = (await surface('dirt')).clone()
  material.vertexColors = false
  for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap'] as const) {
    material[key] = material[key]!.clone()
    material[key]!.repeat.setScalar(size / SURFACES.dirt.tile)
    material[key]!.anisotropy = 8
  }
  return material
}
