import {
  BufferAttribute, BufferGeometry, Color, Group, Mesh, Vector3, type Material, type MeshStandardMaterial, type Object3D, type Texture,
} from 'three'
import { MAKERS } from './makers'
import { arenaPaint, NAMED, painterFor, type Facet } from './paints'
import { PLANTS } from './plants'
import { build, project, Shape } from './Shape'
import { groundMaterial, REAL_FOLDER, surface, type Ground } from './surfaces'

/**
 * Realistic stand-ins for the simple props. A map with `realistic` keeps its
 * layout, and each prop keeps its size and shape for people and bullets; only
 * what is drawn changes. Props without a stand-in here stay as they are.
 */

const COVERED_CAR = ['covered-car']
const ROCKS = ['rock-b', 'rock-c', 'rock-d']

/** Models from Poly Haven. With more than one, neighbours differ. */
const MODELS: Record<string, string[]> = {
  barrel: ['barrel-red', 'barrel-blue'],
  'wall-low': ['road-barrier'],
  'debris-tire': ['tyre'],
  truck: COVERED_CAR,
  van: COVERED_CAR,
  'truck-flat': COVERED_CAR,
  delivery: COVERED_CAR,
  sedan: COVERED_CAR,
  suv: COVERED_CAR,
  police: COVERED_CAR,
  'hatchback-sports': COVERED_CAR,
  rock_largeA: ROCKS,
  rock_largeC: ROCKS,
  rock_largeE: ROCKS,
  rock_tallA: ROCKS,
  rock_tallD: ROCKS,
  rock_tallH: ROCKS,
  cliff_large_rock: ['cliff-a', 'cliff-b'],
}

/** Models with a shape of their own, so people and bullets must meet that one. Drawn this large (m per unit). */
const OWN_SIZE: Record<string, number> = { 'covered-car': 1.15 }
/** Models that are stretched to the size of the simple prop, and whether they also replace its shape. */
const STRETCHED: Record<string, boolean> = { 'rock-b': true, 'rock-c': true, 'rock-d': true, 'cliff-a': false, 'cliff-b': false }

const nameOf = (url: string) => url.slice(url.lastIndexOf('/') + 1, -'.glb'.length)
const isStructure = (url: string) => url.includes('/structures/')
const isNature = (url: string) => url.includes('/nature/')

/** The model files a realistic map needs on top of the simple ones. */
export function realisticModels(urls: Iterable<string>): string[] {
  return [...new Set([...urls].flatMap((url) => MODELS[nameOf(url)] ?? []))].map((model) => `${REAL_FOLDER}${model}.glb`)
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
  const choose = (count: number) => Math.abs(Math.round(at.x * 3 + at.z * 5)) % count
  const choices = MODELS[name]
  if (choices) {
    const model = choices[choose(choices.length)]
    const object = await loadModel(`${REAL_FOLDER}${model}.glb`)
    if (model in STRETCHED) return { object: new Group().add(stretch(object, simple, !STRETCHED[model])), hasOwnShape: STRETCHED[model] }
    const own = OWN_SIZE[model]
    if (!own) return { object, hasOwnShape: false }
    object.scale.setScalar(own / scale)
    return { object: new Group().add(object), hasOwnShape: true }
  }
  const plants = PLANTS[name]
  if (!plants && !MAKERS[name] && !isStructure(url) && !isNature(url) && !painterFor(url)) return null

  const kind = plants ? choose(plants.length) : 0
  const key = `${url}|${scale}|${kind}`
  let group = made.get(key)
  if (!group) {
    group = make(url, simple, scale, kind)
    group.catch(() => made.delete(key))
    made.set(key, group)
  }
  return { object: (await group).clone(true), hasOwnShape: false }
}

/** Make a model exactly as large as the simple prop, turned so that its longer side fits. */
function stretch(object: Object3D, simple: Object3D, isWall: boolean): Object3D {
  const [own, wanted] = [boundsOf(object), boundsOf(simple)]
  const [size, target] = [own.max.clone().sub(own.min), wanted.max.clone().sub(wanted.min)]
  const turned = size.x > size.z !== target.x > target.z
  if (turned) size.set(size.z, size.y, size.x)
  const holder = new Group().add(object)
  object.position.set(-(own.min.x + own.max.x) / 2, -own.min.y, -(own.min.z + own.max.z) / 2)
  if (turned) {
    object.rotation.y = Math.PI / 2
    object.position.set(object.position.z, object.position.y, -object.position.x)
  }
  // A row of cliffs has to close, though the model narrows towards its ends.
  const [wider, deeper] = isWall ? [1.55, 1.25] : [1, 1]
  holder.scale.set((target.x / size.x) * wider, target.y / size.y, (target.z / size.z) * deeper)
  holder.position.set((wanted.min.x + wanted.max.x) / 2, wanted.min.y, (wanted.min.z + wanted.max.z) / 2)
  return holder
}

/** The meshes of a prop as if it stood at the origin, `scale` times as large. */
function partsOf(object: Object3D, scale: number) {
  const parent = new Group().add(object.clone(true))
  parent.children[0].position.set(0, 0, 0)
  parent.children[0].rotation.set(0, 0, 0)
  parent.children[0].scale.setScalar(scale)
  parent.updateMatrixWorld(true)
  const parts: { mesh: Mesh; geometry: BufferGeometry }[] = []
  parent.traverse((node) => {
    const mesh = node as Mesh
    if (mesh.isMesh) parts.push({ mesh, geometry: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld) })
  })
  return parts
}

function boundsOf(object: Object3D, scale = 1) {
  const [min, max] = [new Vector3().setScalar(Infinity), new Vector3().setScalar(-Infinity)]
  for (const { geometry } of partsOf(object, scale)) {
    geometry.computeBoundingBox()
    min.min(geometry.boundingBox!.min)
    max.max(geometry.boundingBox!.max)
  }
  return { min, max }
}

async function make(url: string, simple: Object3D, scale: number, kind: number): Promise<Group> {
  const name = nameOf(url)
  const maker = PLANTS[name]?.[kind] ?? MAKERS[name]
  if (maker) {
    const { min, max } = boundsOf(simple, scale)
    const group = await build(maker(max.sub(min)), scale)
    // Makers put the ground at 0, but some simple props begin below their origin and are raised by that much.
    for (const mesh of group.children) mesh.position.y = min.y / scale
    return group
  }
  const shape = new Shape()
  const paint = painterFor(url)
  for (const { mesh, geometry } of partsOf(simple, scale)) {
    const material = mesh.material as MeshStandardMaterial
    if (!paint || !material.map) {
      const [surfaceName, tint] = NAMED[material.name] ?? ['concrete', 0xffffff]
      shape.add(surfaceName, tint, geometry)
      continue
    }
    const colorAt = await pixelsOf(material.map)
    for (const { corners, facet } of facetsOf(geometry, colorAt)) shape.addTriangle(...paint(facet), geometry, corners)
  }
  return build(shape, scale)
}

type ColorAt = (u: number, v: number) => Facet['color']

/** Read the colours of the small picture that a kit's props share. */
async function pixelsOf(texture: Texture): Promise<ColorAt> {
  const image = texture.image as ImageBitmap
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0)
  const { data, width, height } = context.getImageData(0, 0, image.width, image.height)
  return (u, v) => {
    const x = Math.min(width - 1, Math.floor((u - Math.floor(u)) * width))
    const y = Math.min(height - 1, Math.floor((v - Math.floor(v)) * height))
    const at = (y * width + x) * 4
    return [data[at], data[at + 1], data[at + 2]]
  }
}

function* facetsOf(geometry: BufferGeometry, colorAt: ColorAt): Generator<{ corners: number[]; facet: Facet }> {
  const { index, attributes: { position, uv } } = geometry
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()]
  const count = index?.count ?? position.count
  for (let i = 0; i + 2 < count; i += 3) {
    const corners = [i, i + 1, i + 2].map((n) => (index ? index.getX(n) : n))
    const middle = (axis: 'getX' | 'getY') => corners.reduce((sum, n) => sum + uv[axis](n), 0) / 3
    a.fromBufferAttribute(position, corners[0])
    b.fromBufferAttribute(position, corners[1])
    c.fromBufferAttribute(position, corners[2])
    const [bottom, top] = [Math.min(a.y, b.y, c.y), Math.max(a.y, b.y, c.y)]
    const up = b.sub(a).cross(c.sub(a)).normalize().y
    yield { corners, facet: { color: colorAt(middle('getX'), middle('getY')), up, bottom, top } }
  }
}

/** Redraw a part of a one-file arena, which is already in its place in the world. */
export async function realisticPart(mesh: Mesh): Promise<Mesh> {
  const { material } = mesh
  if (Array.isArray(material)) return mesh
  const [name, tint] = arenaPaint(mesh.name, (material as Material).name)
  const source = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
  // Mirrored parts would be inside out.
  const geometry = source.index ? source.toNonIndexed() : source
  if (!geometry.attributes.normal) geometry.computeVertexNormals()
  if (mesh.matrixWorld.determinant() < 0) mirror(geometry)
  const { position, normal } = geometry.attributes
  const colors = new Float32Array(position.count * 3)
  const color = new Color(tint)
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
  const drawn = new BufferGeometry()
  drawn.setAttribute('position', position)
  drawn.setAttribute('normal', normal)
  drawn.setAttribute('uv', new BufferAttribute(project(name, position.array, normal.array), 2))
  drawn.setAttribute('color', new BufferAttribute(colors, 3))
  return new Mesh(drawn, await surface(name))
}

/** Turn every triangle around. */
function mirror({ attributes }: BufferGeometry) {
  for (const { array } of [attributes.position, attributes.normal]) {
    for (let i = 0; i < array.length; i += 9) {
      for (let axis = 3; axis < 6; axis++) [array[i + axis], array[i + axis + 3]] = [array[i + axis + 3], array[i + axis]]
    }
  }
}

/** Lay the ground's picture on a mesh that is in its place in the world. */
export async function layGround(mesh: Mesh, ground: Ground) {
  const material = await groundMaterial(ground)
  mesh.updateMatrixWorld(true)
  const source = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
  const { position } = source.attributes
  const uvs = new Float32Array(position.count * 2)
  for (let i = 0; i < position.count; i++) {
    uvs[i * 2] = position.getX(i) / 4
    uvs[i * 2 + 1] = position.getZ(i) / 4
  }
  mesh.geometry = mesh.geometry.clone().setAttribute('uv', new BufferAttribute(uvs, 2))
  mesh.material = material
}
