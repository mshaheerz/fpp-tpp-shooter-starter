import {
  BufferAttribute, BufferGeometry, CapsuleGeometry, Color, DoubleSide, FrontSide, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Sphere, Vector3, type Material,
} from 'three'
import type { SoftSpawn } from '../maps/layoutTypes'
import { flagPicture, linenPicture, netPicture, ropePicture, shirtPicture, sockPicture, trousersPicture } from './pictures'
import { faceWeave, PointCloth, weave, type Pusher, type Wind } from './PointCloth'
import { FLAG_HEIGHT, NET_HEIGHT, NET_SIZE, PENNANTS_HEIGHT, PENNANTS_LENGTH, POLE_RADIUS, SOCK_HEIGHT, WASHING_HEIGHT, WASHING_LENGTH } from './supports'

const FLAG = { width: 1.9, height: 1.15, columns: 11, rows: 7 }
/** Metres between the points of a net. */
const NET_SPACING = 0.48
/** How much larger the net is than the space between its poles, so that it hangs. */
const NET_SLACK = 1.05
/** How many metres one picture of the net covers. */
const NET_PICTURE = 2.2
const ROPE = { length: 1.9, radius: 0.022, spacing: 0.12, sides: 6, topSpeed: 5 }
/** What hangs at the end of a rope. */
interface Load {
  /** Length of its rope if the map doesn't say. */
  length: number
  /** From the end of the rope to its middle (m). */
  below: number
  /** How much farther (m) than its middle it is pushed by people and hit by bullets. */
  wide: number
  hit: number
  /** How much harder it is to move than the rope. */
  weight: number
  topSpeed: number
}
const LOADS: Record<'swing' | 'punchbag', Load> = {
  swing: { length: 1.5, below: 0.36, wide: 0.14, hit: 0, weight: 25, topSpeed: 3.8 },
  punchbag: { length: 0.45, below: 0.52, wide: 0.17, hit: 0.1, weight: 30, topSpeed: 2.6 },
}
const PENNANT = { gap: 0.42, width: 0.26, height: 0.34, colors: [0xa8352a, 0xd9c9a3, 0x2c5a80, 0xc98a2b] }
/** What hangs on a washing line: how wide and high (m), and its share of the line's length from the left. */
const WASHING = [
  { picture: 'linen', size: [1.35, 1.15], at: 0.2 },
  { picture: 'shirt', size: [0.85, 0.75], at: 0.47 },
  { picture: 'trousers', size: [0.55, 0.95], at: 0.65 },
  { picture: 'shirt2', size: [0.85, 0.75], at: 0.84 },
] as const
const SOCK = { length: 1.5, radius: 0.2, end: 0.11, rings: 7, around: 7 }
/** Where the wind blows to, seen from above. */
export const WIND_ANGLE = Math.atan2(-0.35, 1)
/** Bullets push what is this close (m) to their way, this fast (m/s). */
const BULLET = { reach: 0.3, speed: 3.2 }
/** Steps that everything hangs for before it is seen, so that it has its shape from the start. */
const SETTLING = 150

const _up = new Vector3(0, 1, 0)
const _axle = new Vector3()
const _along = new Vector3()
const _side = new Vector3()
const _matrix = new Matrix4()

/** Something that hangs: it is worked out by `PointCloth` and drawn anew in every picture. */
export abstract class Hanging {
  abstract readonly object: Object3D
  /** Everything it can reach, for leaving out people who are farther away. */
  readonly reach = new Sphere()
  protected abstract readonly cloth: PointCloth
  /** How much farther than its points it can be hit (m). */
  protected hit = 0
  private readonly near: Pusher[] = []

  /** What pushes it on the next steps. */
  meet(pushers: readonly Pusher[]) {
    this.near.length = 0
    const { center, radius } = this.reach
    for (const pusher of pushers) {
      if (Math.hypot(pusher.x - center.x, pusher.z - center.z) < radius + pusher.radius) this.near.push(pusher)
    }
  }

  step(wind: Wind | null) {
    this.cloth.step(wind, this.near)
  }

  /** `alpha` is how far the picture is between the last two steps. */
  abstract draw(alpha: number): void

  /** A bullet that flies `length` metres from `from`. */
  shoot(from: Vector3, direction: Vector3, length: number) {
    const { center, radius } = this.reach
    const passing = _along.subVectors(center, from).dot(direction)
    if (passing < -radius || passing > length + radius) return
    if (_side.copy(from).addScaledVector(direction, passing).distanceTo(center) > radius + BULLET.reach) return
    const reach = BULLET.reach + this.hit
    this.cloth.shove((x, y, z) => {
      const along = (x - from.x) * direction.x + (y - from.y) * direction.y + (z - from.z) * direction.z
      if (along < 0 || along > length + reach) return null
      const off = Math.hypot(x - from.x - direction.x * along, y - from.y - direction.y * along, z - from.z - direction.z * along)
      const speed = BULLET.speed * (1 - off / reach)
      return speed > 0 ? [direction.x * speed, direction.y * speed, direction.z * speed] : null
    })
  }

  /** `speedAt` gives the speed (m/s) by the distance from an explosion. */
  blast(center: Vector3, speedAt: (distance: number) => number) {
    this.cloth.shove((x, y, z) => {
      const distance = Math.hypot(x - center.x, y - center.y, z - center.z) || 1
      const push = speedAt(distance) / distance
      return push > 0 ? [(x - center.x) * push, (y - center.y) * push, (z - center.z) * push] : null
    })
  }

  protected settle(wind: Wind | null) {
    for (let i = 0; i < SETTLING; i++) {
      this.step(wind)
      if (i % 5 === 0) this.draw(1)
    }
    this.draw(1)
  }

  dispose() {
    this.object.traverse((node) => (node as Mesh).geometry?.dispose())
  }
}

/** Woven cloth: a flag or a net. */
class Sheet extends Hanging {
  readonly object: Mesh
  protected readonly cloth: PointCloth
  private readonly geometry = new BufferGeometry()

  /** `placeAt` gives the place of each point before it hangs, and `isTied` whether it is held there. */
  constructor(
    private readonly columns: number, private readonly rows: number, size: [number, number], bend: number, material: Material,
    picture: [number, number], placeAt: (u: number, v: number) => Vector3, isTied: (column: number, row: number) => boolean, wind: Wind,
    finish?: (cloth: PointCloth) => void,
  ) {
    super()
    this.cloth = weave(columns, rows, size[0], size[1], bend)
    const uvs = new Float32Array(columns * rows * 2)
    const triangles: number[] = []
    for (let c = 0; c < columns; c++) {
      for (let r = 0; r < rows; r++) {
        const i = c * rows + r
        const [u, v] = [c / (columns - 1), r / (rows - 1)]
        const { x, y, z } = placeAt(u, v)
        this.cloth.place(i, x, y, z)
        if (isTied(c, r)) this.cloth.ease[i] = 0
        uvs.set([u * picture[0], (1 - v) * picture[1]], i * 2)
        if (c + 1 < columns && r + 1 < rows) triangles.push(i, i + 1, i + rows, i + rows, i + 1, i + rows + 1)
      }
    }
    finish?.(this.cloth)
    const { count } = this.cloth
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3))
    this.geometry.setAttribute('normal', new BufferAttribute(this.cloth.normals, 3))
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
    this.geometry.setIndex(triangles)
    this.object = new Mesh(this.geometry, material)
    this.object.castShadow = this.object.receiveShadow = true
    this.draw(1)
    this.settle(wind)
    this.geometry.computeBoundingSphere()
    this.reach.copy(this.geometry.boundingSphere!)
    this.reach.radius += 1
    this.geometry.boundingSphere!.copy(this.reach)
  }

  draw(alpha: number) {
    const { position, normal } = this.geometry.attributes as Record<string, BufferAttribute>
    this.cloth.drawn(alpha, position.array as Float32Array)
    faceWeave(position.array, this.columns, this.rows, this.cloth.normals)
    position.needsUpdate = normal.needsUpdate = true
  }
}

/** The round outside of a rope or line through the first `rings` points. */
class Tube {
  readonly mesh: Mesh
  private readonly geometry = new BufferGeometry()

  /** `across` is any direction that the rope doesn't run along. */
  constructor(private readonly rings: number, gap: number, private readonly radius: number, material: Material, private readonly across: Vector3, reach: Sphere) {
    const { sides } = ROPE
    const vertices = rings * (sides + 1)
    const uvs = new Float32Array(vertices * 2)
    const triangles: number[] = []
    for (let i = 0; i < rings; i++) {
      for (let s = 0; s <= sides; s++) {
        const at = i * (sides + 1) + s
        uvs.set([s / sides, (i * gap) / (radius * 7)], at * 2)
        if (i + 1 < rings && s < sides) triangles.push(at, at + 1, at + sides + 1, at + sides + 1, at + 1, at + sides + 2)
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices * 3), 3))
    this.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(vertices * 3), 3))
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
    this.geometry.setIndex(triangles)
    this.geometry.boundingSphere = reach.clone()
    this.mesh = new Mesh(this.geometry, material)
    this.mesh.castShadow = this.mesh.receiveShadow = true
  }

  draw(points: Float32Array) {
    const { rings, across } = this
    const { position, normal } = this.geometry.attributes as Record<string, BufferAttribute>
    for (let i = 0; i < rings; i++) {
      const from = Math.max(0, i - 1) * 3
      const to = Math.min(rings - 1, i + 1) * 3
      _along.set(points[to] - points[from], points[to + 1] - points[from + 1], points[to + 2] - points[from + 2]).normalize()
      _axle.copy(across).addScaledVector(_along, -_along.dot(across)).normalize()
      _side.crossVectors(_along, _axle)
      // A knot at both ends.
      const radius = this.radius * (i === 0 || i === rings - 1 ? 1.9 : 1)
      for (let s = 0; s <= ROPE.sides; s++) {
        const angle = (s / ROPE.sides) * Math.PI * 2
        const cos = Math.cos(angle)
        const sin = Math.sin(angle)
        const nx = _axle.x * cos + _side.x * sin
        const ny = _axle.y * cos + _side.y * sin
        const nz = _axle.z * cos + _side.z * sin
        const at = i * (ROPE.sides + 1) + s
        normal.setXYZ(at, nx, ny, nz)
        position.setXYZ(at, points[i * 3] + nx * radius, points[i * 3 + 1] + ny * radius, points[i * 3 + 2] + nz * radius)
      }
    }
    position.needsUpdate = normal.needsUpdate = true
  }
}

/** A rope that hangs down, with something at its end or not. */
class Rope extends Hanging {
  readonly object = new Object3D()
  protected readonly cloth: PointCloth
  private readonly points: Float32Array
  private readonly tube: Tube
  private readonly rings: number

  constructor(top: Vector3, length: number, material: Material, wind: Wind, private yaw: number, private readonly load: Load | null, private readonly model: Object3D | null) {
    super()
    this.rings = Math.max(4, Math.round(length / ROPE.spacing) + 1)
    const count = this.rings + (load ? 1 : 0)
    this.cloth = new PointCloth(count)
    this.cloth.drag = 0
    // Few points, and something heavy to hold.
    this.cloth.rounds = 12
    this.cloth.keep = load ? 0.998 : 0.99
    this.cloth.floor = load ? load.below : ROPE.radius
    // It hangs from something solid, and must not swing up through it.
    this.cloth.ceiling = top.y - (load ? load.below : ROPE.radius)
    this.cloth.topSpeed = load ? load.topSpeed : ROPE.topSpeed
    this.hit = load ? load.hit : 0
    const gap = length / (this.rings - 1)
    for (let i = 0; i < this.rings; i++) {
      this.cloth.place(i, top.x, top.y - i * gap, top.z)
      if (i > 0) this.cloth.link(i - 1, i, gap)
      if (i > 1) this.cloth.link(i - 2, i, gap * 2, 0.08)
    }
    if (load && model) {
      this.cloth.place(this.rings, top.x, top.y - length - load.below, top.z)
      this.cloth.link(this.rings - 1, this.rings, load.below)
      this.cloth.ease[this.rings] = 1 / load.weight
      this.object.add(model)
    }
    this.cloth.ease[0] = 0
    this.points = new Float32Array(count * 3)
    this.reach.set(top.clone().setY(top.y - length / 2), length + (load ? 1 : 0.3))
    this.tube = new Tube(this.rings, gap, ROPE.radius, material, new Vector3(1, 0, 0), this.reach)
    this.object.add(this.tube.mesh)
    this.settle(wind)
  }

  override meet(pushers: readonly Pusher[]) {
    // What hangs there is wide, and only its middle is a point.
    const { load } = this
    super.meet(load ? pushers.map((pusher) => ({ ...pusher, radius: pusher.radius + load.wide, top: pusher.top + 0.2 })) : pushers)
  }

  draw(alpha: number) {
    this.cloth.drawn(alpha, this.points)
    this.tube.draw(this.points)
    if (this.model) this.hangModel(this.model)
  }

  private hangModel(model: Object3D) {
    const { points, rings, cloth } = this
    const [end, middle] = [(rings - 1) * 3, rings * 3]
    _along.set(points[end] - points[middle], points[end + 1] - points[middle + 1], points[end + 2] - points[middle + 2]).normalize()
    // It turns a little as it swings.
    const sideways = (cloth.at[middle] - cloth.before[middle]) * Math.cos(this.yaw) - (cloth.at[middle + 2] - cloth.before[middle + 2]) * Math.sin(this.yaw)
    this.yaw += sideways * 0.35
    _axle.set(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    _side.crossVectors(_axle, _along).normalize()
    _axle.crossVectors(_along, _side)
    // The model of a tyre lies flat: its axle is y. The rope is towards z.
    model.quaternion.setFromRotationMatrix(_matrix.makeBasis(_side, _axle, _along))
    model.position.set(points[middle], points[middle + 1], points[middle + 2])
  }
}

/** A line between two poles, with pennants on it or not. */
class Line extends Hanging {
  readonly object = new Object3D()
  protected readonly cloth: PointCloth
  private readonly points: Float32Array
  private readonly tube: Tube
  private readonly rings: number
  private readonly pennants: BufferGeometry | null = null

  /** Without pennants it stays still, because the washing on it holds it down. */
  constructor(from: Vector3, to: Vector3, sag: number, hasPennants: boolean, material: Material, wind: Wind) {
    super()
    const span = from.distanceTo(to)
    this.rings = Math.max(4, Math.round(span / PENNANT.gap) + 1)
    const { rings } = this
    this.cloth = new PointCloth(rings + (hasPennants ? rings - 1 : 0))
    this.cloth.rounds = 8
    this.cloth.drag = 1.6
    const place = (share: number) => from.clone().lerp(to, share).setY(from.y - sag * 4 * share * (1 - share))
    const gap = place(0.5).distanceTo(place(0.5 + 1 / (rings - 1))) * 1.004
    for (let i = 0; i < rings; i++) {
      const { x, y, z } = place(i / (rings - 1))
      this.cloth.place(i, x, y, z)
      if (!hasPennants || i === 0 || i === rings - 1) this.cloth.ease[i] = 0
      if (i > 0 && hasPennants) this.cloth.link(i - 1, i, gap)
    }
    this.points = new Float32Array(this.cloth.count * 3)
    this.reach.set(place(0.5), span / 2 + 0.6)
    this.tube = new Tube(rings, gap, 0.009, material, _up, this.reach)
    this.object.add(this.tube.mesh)
    if (hasPennants) {
      // The wind pushes them to the side of the line.
      const facing = to.clone().sub(from).cross(_up).normalize()
      const corners = new Float32Array((rings - 1) * 9)
      const colors = new Float32Array(corners.length)
      for (let i = 0; i < rings - 1; i++) {
        const tip = rings + i
        const { x, y, z } = place((i + 0.5) / (rings - 1))
        this.cloth.place(tip, x, y - PENNANT.height, z)
        this.cloth.normals.set(facing.toArray(), tip * 3)
        this.cloth.ease[tip] = 1.6
        for (const top of [i, i + 1]) this.cloth.link(top, tip, Math.hypot(PENNANT.height, gap / 2))
        const color = new Color(PENNANT.colors[i % PENNANT.colors.length])
        for (let c = 0; c < 3; c++) color.toArray(colors, i * 9 + c * 3)
      }
      this.pennants = new BufferGeometry()
      this.pennants.setAttribute('position', new BufferAttribute(corners, 3))
      this.pennants.setAttribute('color', new BufferAttribute(colors, 3))
      this.pennants.setAttribute('normal', new BufferAttribute(new Float32Array(corners.length), 3))
      this.pennants.boundingSphere = this.reach.clone()
      const mesh = new Mesh(this.pennants, materialOf('pennants'))
      mesh.castShadow = mesh.receiveShadow = true
      this.object.add(mesh)
      this.settle(wind)
    }
    this.draw(1)
  }

  override step(wind: Wind | null) {
    if (this.pennants) super.step(wind)
  }

  draw(alpha: number) {
    if (!this.pennants && this.points[1] !== 0) return
    const { points, rings } = this
    this.cloth.drawn(alpha, points)
    this.tube.draw(points)
    if (!this.pennants) return
    const { position, normal } = this.pennants.attributes as Record<string, BufferAttribute>
    const margin = (1 - PENNANT.width / PENNANT.gap) / 2
    for (let i = 0; i < rings - 1; i++) {
      const [a, b, tip] = [i * 3, i * 3 + 3, (rings + i) * 3]
      _along.set(points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2])
      position.setXYZ(i * 3, points[a] + _along.x * margin, points[a + 1] + _along.y * margin, points[a + 2] + _along.z * margin)
      position.setXYZ(i * 3 + 1, points[tip], points[tip + 1], points[tip + 2])
      position.setXYZ(i * 3 + 2, points[b] - _along.x * margin, points[b + 1] - _along.y * margin, points[b + 2] - _along.z * margin)
      _side.set(points[tip] - points[a], points[tip + 1] - points[a + 1], points[tip + 2] - points[a + 2]).cross(_along).normalize()
      for (let c = 0; c < 3; c++) normal.setXYZ(i * 3 + c, _side.x, _side.y, _side.z)
    }
    position.needsUpdate = normal.needsUpdate = true
  }
}

const PICTURES = {
  red: () => flagPicture('red'),
  blue: () => flagPicture('blue'),
  net: netPicture,
  rope: ropePicture,
  linen: linenPicture,
  shirt: () => shirtPicture('#b5483a'),
  shirt2: () => shirtPicture('#d8d2c0'),
  trousers: trousersPicture,
  sock: sockPicture,
  pennants: null,
  leather: null,
}
type MaterialName = keyof typeof PICTURES
/** Their pictures have holes or an outline. */
const CUT_OUT: MaterialName[] = ['net', 'shirt', 'shirt2', 'trousers']
const materials = new Map<MaterialName, Material>()

/** Made once and kept, because every map uses the same. */
function materialOf(name: MaterialName): Material {
  let material = materials.get(name)
  if (!material) {
    const isRound = name === 'rope' || name === 'leather'
    material = new MeshStandardMaterial({
      map: PICTURES[name]?.() ?? null, roughness: name === 'leather' ? 0.55 : 0.95, side: isRound ? FrontSide : DoubleSide,
      color: name === 'leather' ? 0x5b2a1c : 0xffffff, vertexColors: name === 'pennants',
      // Holes let the light through, so the shadow has them too.
      alphaTest: CUT_OUT.includes(name) ? 0.5 : 0,
    })
    materials.set(name, material)
  }
  return material
}

/** A heavy bag of leather with straps; the rope is towards z. */
function makePunchbag(): Object3D {
  const body = new Mesh(new CapsuleGeometry(0.17, 0.62, 6, 16).rotateX(Math.PI / 2), materialOf('leather'))
  const straps = [-0.2, 0.2].map((z) => new Mesh(new CapsuleGeometry(0.176, 0.03, 2, 16).rotateX(Math.PI / 2).scale(1, 1, 0.12).translate(0, 0, z), materialOf('rope')))
  for (const part of [body, ...straps]) part.castShadow = part.receiveShadow = true
  return new Group().add(body, ...straps)
}

/** Build what hangs; empty for things that lie around. */
export function hang(spawn: SoftSpawn, wind: Wind, makeTyre: () => Object3D): Hanging[] {
  const { kind, x, y = 0, z, rotY = 0 } = spawn
  const turn = new Quaternion().setFromAxisAngle(_up, rotY)
  const placed = (dx: number, dy: number, dz: number) => new Vector3(dx, 0, dz).applyQuaternion(turn).add(new Vector3(x, y + dy, z))
  if (kind === 'flag') {
    const { width, height, columns, rows } = FLAG
    const top = (spawn.height ?? FLAG_HEIGHT) - 0.12
    return [new Sheet(columns, rows, [width, height], 0.25, materialOf(spawn.color ?? 'red'), [1, 1],
      (u, v) => placed(POLE_RADIUS + u * width, top - v * height, Math.sin(u * 7) * 0.05 * u), (column) => column === 0, wind)]
  }
  if (kind === 'net') {
    const [width, depth] = spawn.size ?? NET_SIZE
    const [columns, rows] = [Math.ceil(width / NET_SPACING) + 1, Math.ceil(depth / NET_SPACING) + 1]
    const top = spawn.height ?? NET_HEIGHT
    return [new Sheet(columns, rows, [width * NET_SLACK, depth * NET_SLACK], 0, materialOf('net'), [width / NET_PICTURE, depth / NET_PICTURE],
      (u, v) => placed((u - 0.5) * width, top - 0.4 * (u * (1 - u) + v * (1 - v)), (v - 0.5) * depth),
      (column, row) => (column === 0 || column === columns - 1) && (row === 0 || row === rows - 1), wind)]
  }
  if (kind === 'rope') return [new Rope(new Vector3(x, y, z), spawn.length ?? ROPE.length, materialOf('rope'), wind, rotY, null, null)]
  if (kind === 'swing' || kind === 'punchbag') {
    const model = kind === 'swing' ? makeTyre() : makePunchbag()
    return [new Rope(new Vector3(x, y, z), spawn.length ?? LOADS[kind].length, materialOf('rope'), wind, rotY, LOADS[kind], model)]
  }
  if (kind === 'pennants') {
    const half = (spawn.length ?? PENNANTS_LENGTH) / 2
    const top = (spawn.height ?? PENNANTS_HEIGHT) - 0.06
    return [new Line(placed(-half, top, 0), placed(half, top, 0), half * 0.1, true, materialOf('rope'), wind)]
  }
  if (kind === 'washing') {
    const length = spawn.length ?? WASHING_LENGTH
    const top = (spawn.height ?? WASHING_HEIGHT) - 0.06
    const sag = 0.08
    const heightAt = (share: number) => top - sag * 4 * share * (1 - share)
    const clothes = WASHING.map(({ picture, size: [width, height], at }) => new Sheet(6, 6, [width, height], 0.1, materialOf(picture), [1, 1],
      (u, v) => {
        const share = at + ((u - 0.5) * width) / length
        return placed((share - 0.5) * length, heightAt(share) - v * height, 0)
      }, (_, row) => row === 0, wind))
    return [new Line(placed(-length / 2, top, 0), placed(length / 2, top, 0), sag, false, materialOf('rope'), wind), ...clothes]
  }
  if (kind === 'windsock') {
    const { length, radius, end, rings, around } = SOCK
    const top = (spawn.height ?? SOCK_HEIGHT) - radius - 0.05
    const along = new Vector3(Math.cos(WIND_ANGLE), 0, -Math.sin(WIND_ANGLE))
    const side = new Vector3().crossVectors(_up, along)
    const radiusAt = (u: number) => radius + (end - radius) * u
    // A sheet rolled up, so that its last row lies on the first.
    return [new Sheet(rings, around, [length, 2 * Math.PI * radius], 0, materialOf('sock'), [1, 1],
      (u, v) => new Vector3(x, y + top, z).addScaledVector(along, POLE_RADIUS + 0.03 + u * length)
        .addScaledVector(side, Math.cos(v * Math.PI * 2) * radiusAt(u)).add(new Vector3(0, Math.sin(v * Math.PI * 2) * radiusAt(u), 0)),
      (column) => column === 0, wind, (cloth) => {
        const steps = around - 1
        for (let ring = 1; ring < rings; ring++) {
          const wide = radiusAt(ring / (rings - 1))
          cloth.link(ring * around, ring * around + steps, 0)
          // Hoops keep it open.
          for (let i = 0; i < steps / 2; i++) cloth.link(ring * around + i, ring * around + i + steps / 2, wide * 2, 0.7)
        }
      })]
  }
  return []
}
