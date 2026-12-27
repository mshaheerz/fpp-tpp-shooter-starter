import {
  BufferAttribute, BufferGeometry, DoubleSide, FrontSide, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion, Sphere, Vector3, type Material,
} from 'three'
import type { SoftSpawn } from '../maps/layoutTypes'
import { flagPicture, netPicture, ropePicture } from './pictures'
import { faceWeave, PointCloth, weave, type Pusher, type Wind } from './PointCloth'
import { FLAG_HEIGHT, NET_HEIGHT, NET_SIZE, POLE_RADIUS } from './supports'

const FLAG = { width: 1.9, height: 1.15, columns: 11, rows: 7 }
/** Metres between the points of a net. */
const NET_SPACING = 0.48
/** How much larger the net is than the space between its poles, so that it hangs. */
const NET_SLACK = 1.05
/** How many metres one picture of the net covers. */
const NET_PICTURE = 2.2
const ROPE = { length: 1.9, radius: 0.022, spacing: 0.12, sides: 6, topSpeed: 5 }
const SWING = { length: 1.5, tyreRadius: 0.36, topSpeed: 3.8 }
/** How much harder the tyre on a swing is to move than the rope. */
const TYRE_WEIGHT = 25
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
    this.cloth.shove((x, y, z) => {
      const along = (x - from.x) * direction.x + (y - from.y) * direction.y + (z - from.z) * direction.z
      if (along < 0 || along > length + BULLET.reach) return null
      const off = Math.hypot(x - from.x - direction.x * along, y - from.y - direction.y * along, z - from.z - direction.z * along)
      const speed = BULLET.speed * (1 - off / BULLET.reach)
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

/** A rope, with a tyre at its end if it is a swing. */
class Rope extends Hanging {
  readonly object = new Object3D()
  protected readonly cloth: PointCloth
  private readonly points: Float32Array
  private readonly geometry = new BufferGeometry()
  private readonly rings: number
  private yaw: number

  constructor(top: Vector3, length: number, material: Material, wind: Wind, yaw: number, private readonly tyre: Object3D | null) {
    super()
    this.yaw = yaw
    this.rings = Math.max(4, Math.round(length / ROPE.spacing) + 1)
    const count = this.rings + (tyre ? 1 : 0)
    this.cloth = new PointCloth(count)
    this.cloth.drag = 0
    // Few points, and a heavy tyre to hold.
    this.cloth.rounds = 12
    this.cloth.keep = tyre ? 0.998 : 0.99
    this.cloth.floor = tyre ? SWING.tyreRadius : ROPE.radius
    // It hangs from something solid, and must not swing up through it.
    this.cloth.ceiling = top.y - (tyre ? SWING.tyreRadius : ROPE.radius)
    this.cloth.topSpeed = tyre ? SWING.topSpeed : ROPE.topSpeed
    const gap = length / (this.rings - 1)
    for (let i = 0; i < this.rings; i++) {
      this.cloth.place(i, top.x, top.y - i * gap, top.z)
      if (i > 0) this.cloth.link(i - 1, i, gap)
      if (i > 1) this.cloth.link(i - 2, i, gap * 2, 0.08)
    }
    if (tyre) {
      this.cloth.place(this.rings, top.x, top.y - length - SWING.tyreRadius, top.z)
      this.cloth.link(this.rings - 1, this.rings, SWING.tyreRadius)
      this.cloth.ease[this.rings] = 1 / TYRE_WEIGHT
      this.object.add(tyre)
    }
    this.cloth.ease[0] = 0
    this.points = new Float32Array(count * 3)
    this.reach.set(top.clone().setY(top.y - length / 2), length + (tyre ? 1 : 0.3))

    const { sides } = ROPE
    const vertices = this.rings * (sides + 1)
    const uvs = new Float32Array(vertices * 2)
    const triangles: number[] = []
    for (let i = 0; i < this.rings; i++) {
      for (let s = 0; s <= sides; s++) {
        const at = i * (sides + 1) + s
        uvs.set([s / sides, (i * gap) / (ROPE.radius * 7)], at * 2)
        if (i + 1 < this.rings && s < sides) triangles.push(at, at + 1, at + sides + 1, at + sides + 1, at + 1, at + sides + 2)
      }
    }
    this.geometry.setAttribute('position', new BufferAttribute(new Float32Array(vertices * 3), 3))
    this.geometry.setAttribute('normal', new BufferAttribute(new Float32Array(vertices * 3), 3))
    this.geometry.setAttribute('uv', new BufferAttribute(uvs, 2))
    this.geometry.setIndex(triangles)
    this.geometry.boundingSphere = this.reach.clone()
    const mesh = new Mesh(this.geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    this.object.add(mesh)
    this.settle(wind)
  }

  override meet(pushers: readonly Pusher[]) {
    // The tyre is as wide as it is, and only its middle is a point.
    super.meet(this.tyre ? pushers.map((pusher) => ({ ...pusher, radius: pusher.radius + 0.14, top: pusher.top + 0.2 })) : pushers)
  }

  draw(alpha: number) {
    const { points, rings } = this
    this.cloth.drawn(alpha, points)
    const { position, normal } = this.geometry.attributes as Record<string, BufferAttribute>
    for (let i = 0; i < rings; i++) {
      const [from, to] = [Math.max(0, i - 1) * 3, Math.min(rings - 1, i + 1) * 3]
      _along.set(points[to] - points[from], points[to + 1] - points[from + 1], points[to + 2] - points[from + 2]).normalize()
      _axle.set(1, 0, 0).addScaledVector(_along, -_along.x).normalize()
      _side.crossVectors(_along, _axle)
      // A knot at both ends.
      const radius = ROPE.radius * (i === 0 || i === rings - 1 ? 1.9 : 1)
      for (let s = 0; s <= ROPE.sides; s++) {
        const angle = (s / ROPE.sides) * Math.PI * 2
        const [cos, sin] = [Math.cos(angle), Math.sin(angle)]
        const [nx, ny, nz] = [_axle.x * cos + _side.x * sin, _axle.y * cos + _side.y * sin, _axle.z * cos + _side.z * sin]
        const at = i * (ROPE.sides + 1) + s
        normal.setXYZ(at, nx, ny, nz)
        position.setXYZ(at, points[i * 3] + nx * radius, points[i * 3 + 1] + ny * radius, points[i * 3 + 2] + nz * radius)
      }
    }
    position.needsUpdate = normal.needsUpdate = true
    if (this.tyre) this.hangTyre(this.tyre)
  }

  private hangTyre(tyre: Object3D) {
    const { points, rings, cloth } = this
    const [end, middle] = [(rings - 1) * 3, rings * 3]
    _along.set(points[end] - points[middle], points[end + 1] - points[middle + 1], points[end + 2] - points[middle + 2]).normalize()
    // It turns a little as it swings.
    const sideways = (cloth.at[middle] - cloth.before[middle]) * Math.cos(this.yaw) - (cloth.at[middle + 2] - cloth.before[middle + 2]) * Math.sin(this.yaw)
    this.yaw += sideways * 0.35
    _axle.set(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    _side.crossVectors(_axle, _along).normalize()
    _axle.crossVectors(_along, _side)
    // The model lies flat: its axle is y.
    tyre.quaternion.setFromRotationMatrix(_matrix.makeBasis(_side, _axle, _along.negate()))
    tyre.position.set(points[middle], points[middle + 1], points[middle + 2])
  }
}

const materials = {
  red: null as Material | null,
  blue: null as Material | null,
  net: null as Material | null,
  rope: null as Material | null,
}

/** Made once and kept, because every map uses the same. */
function materialOf(name: keyof typeof materials): Material {
  if (materials[name]) return materials[name]
  const map = name === 'net' ? netPicture() : name === 'rope' ? ropePicture() : flagPicture(name)
  const material = new MeshStandardMaterial({ map, roughness: 0.95, side: name === 'rope' ? FrontSide : DoubleSide })
  // Its holes let the light through, so its shadow has them too.
  if (name === 'net') material.alphaTest = 0.5
  return (materials[name] = material)
}

/** Build what hangs; null for things that lie around. */
export function hang(spawn: SoftSpawn, wind: Wind, makeTyre: () => Object3D): Hanging | null {
  const { kind, x, y = 0, z, rotY = 0 } = spawn
  const turn = new Quaternion().setFromAxisAngle(_up, rotY)
  const placed = (dx: number, dy: number, dz: number) => new Vector3(dx, 0, dz).applyQuaternion(turn).add(new Vector3(x, y + dy, z))
  if (kind === 'flag') {
    const { width, height, columns, rows } = FLAG
    const top = (spawn.height ?? FLAG_HEIGHT) - 0.12
    return new Sheet(columns, rows, [width, height], 0.25, materialOf(spawn.color ?? 'red'), [1, 1],
      (u, v) => placed(POLE_RADIUS + u * width, top - v * height, Math.sin(u * 7) * 0.05 * u), (column) => column === 0, wind)
  }
  if (kind === 'net') {
    const [width, depth] = spawn.size ?? NET_SIZE
    const [columns, rows] = [Math.ceil(width / NET_SPACING) + 1, Math.ceil(depth / NET_SPACING) + 1]
    const top = spawn.height ?? NET_HEIGHT
    return new Sheet(columns, rows, [width * NET_SLACK, depth * NET_SLACK], 0, materialOf('net'), [width / NET_PICTURE, depth / NET_PICTURE],
      (u, v) => placed((u - 0.5) * width, top - 0.4 * (u * (1 - u) + v * (1 - v)), (v - 0.5) * depth),
      (column, row) => (column === 0 || column === columns - 1) && (row === 0 || row === rows - 1), wind)
  }
  if (kind === 'rope' || kind === 'swing') {
    const isSwing = kind === 'swing'
    return new Rope(new Vector3(x, y, z), spawn.length ?? (isSwing ? SWING : ROPE).length, materialOf('rope'), wind, rotY, isSwing ? makeTyre() : null)
  }
  return null
}

