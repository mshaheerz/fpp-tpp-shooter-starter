import type Jolt from 'jolt-physics'
import { J, NO_TURN, type Quat, type Vec } from './jolt'

export enum ShapeType { Ball, Cuboid, Capsule, TriMesh, RoundCuboid }
export enum CoefficientCombineRule { Average, Min, Multiply, Max }

export class Ball {
  readonly type = ShapeType.Ball
  constructor(public radius: number) {}
}
export class Cuboid {
  readonly type = ShapeType.Cuboid
  constructor(public x: number, public y: number, public z: number) {}
}
/** Its border goes around the box. */
export class RoundCuboid {
  readonly type = ShapeType.RoundCuboid
  constructor(public x: number, public y: number, public z: number, public border: number) {}
}
export class Capsule {
  readonly type = ShapeType.Capsule
  constructor(public halfHeight: number, public radius: number) {}
}
export class TriMesh {
  readonly type = ShapeType.TriMesh
  constructor(public vertices: Float32Array, public indices: Uint32Array) {}
}
export type SolidShape = Ball | Cuboid | RoundCuboid | Capsule
export type AnyShape = SolidShape | TriMesh

/** Jolt rounds the edges of boxes to make contacts smoother. */
const BOX_EDGE = 0.02

export function volumeOf(shape: SolidShape): number {
  switch (shape.type) {
    case ShapeType.Ball: return (4 / 3) * Math.PI * shape.radius ** 3
    case ShapeType.Capsule: return Math.PI * shape.radius ** 2 * (shape.halfHeight * 2 + (4 / 3) * shape.radius)
    case ShapeType.Cuboid: return 8 * shape.x * shape.y * shape.z
    case ShapeType.RoundCuboid: return 8 * (shape.x + shape.border) * (shape.y + shape.border) * (shape.z + shape.border)
  }
}

/** The caller owns the result and has to `Release()` it. */
export function makeSolid(shape: SolidShape, at?: Vec, turn: Quat = NO_TURN): Jolt.Shape {
  const settings = settingsOf(shape)
  const isMoved = at && (at.x !== 0 || at.y !== 0 || at.z !== 0 || Math.abs(turn.w) < 1 - 1e-9)
  // This one owns the first, and takes it along when it goes.
  const outer = isMoved ? moved(settings, at, turn) : settings
  outer.AddRef()
  const made = outer.Create().Get()
  made.AddRef()
  outer.Release()
  return made
}

function settingsOf(shape: SolidShape): Jolt.ShapeSettings {
  if (shape.type === ShapeType.Ball) return new J.SphereShapeSettings(shape.radius)
  if (shape.type === ShapeType.Capsule) return new J.CapsuleShapeSettings(Math.max(1e-3, shape.halfHeight), shape.radius)
  const border = shape.type === ShapeType.RoundCuboid ? shape.border : 0
  const half = new J.Vec3(shape.x + border, shape.y + border, shape.z + border)
  const box = new J.BoxShapeSettings(half, border || Math.min(BOX_EDGE, Math.min(shape.x, shape.y, shape.z) / 2))
  J.destroy(half)
  return box
}

function moved(settings: Jolt.ShapeSettings, at: Vec, turn: Quat): Jolt.ShapeSettings {
  const position = new J.Vec3(at.x, at.y, at.z)
  const rotation = new J.Quat(turn.x, turn.y, turn.z, turn.w)
  const outer = new J.RotatedTranslatedShapeSettings(position, rotation, settings)
  J.destroy(position)
  J.destroy(rotation)
  return outer
}

/** Jolt refuses a whole mesh for one triangle without a surface. A little stricter than its own limit of 1e-12. */
const LEAST_SURFACE = 2e-12

/** The triangles that have a surface. */
function realTriangles({ vertices: v, indices }: TriMesh): Uint32Array {
  const kept = new Uint32Array(indices.length)
  let count = 0
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3
    const b = indices[i + 1] * 3
    const c = indices[i + 2] * 3
    const [px, py, pz] = [v[b] - v[a], v[b + 1] - v[a + 1], v[b + 2] - v[a + 2]]
    const [qx, qy, qz] = [v[c] - v[a], v[c + 1] - v[a + 1], v[c + 2] - v[a + 2]]
    if ((py * qz - pz * qy) ** 2 + (pz * qx - px * qz) ** 2 + (px * qy - py * qx) ** 2 <= LEAST_SURFACE) continue
    kept.set([indices[i], indices[i + 1], indices[i + 2]], count)
    count += 3
  }
  return kept.subarray(0, count)
}

/** The triangles seen from the front and from behind, or nothing if they are all too thin to be one. */
export function makeMeshes(mesh: TriMesh): [front: Jolt.Shape, back: Jolt.Shape] | null {
  const indices = realTriangles(mesh)
  if (!indices.length) return null
  // From behind, the corners of a beam or wall look like the inside of a box. Jolt smooths those over, and would push
  // whatever stands on top sideways. It leaves the edges of loose triangles alone.
  const loose = new Float32Array(indices.length * 3)
  const turned = new Uint32Array(indices.length)
  for (let i = 0; i < indices.length; i++) {
    const from = indices[i] * 3
    loose[i * 3] = mesh.vertices[from]
    loose[i * 3 + 1] = mesh.vertices[from + 1]
    loose[i * 3 + 2] = mesh.vertices[from + 2]
    turned[i] = i - (i % 3) + (2 - (i % 3))
  }
  return [makeMesh(mesh.vertices, indices), makeMesh(loose, turned)]
}

function makeMesh(vertices: Float32Array, indices: Uint32Array): Jolt.Shape {
  const count = indices.length / 3
  const settings = new J.MeshShapeSettings()
  settings.AddRef()
  const points = settings.mTriangleVertices
  const triangles = settings.mIndexedTriangles
  points.resize(vertices.length / 3)
  triangles.resize(count)
  // Straight into the engine's memory, as a call for each number takes seconds on large maps.
  const pointAt = J.getPointer(points.at(0))
  const triangleAt = J.getPointer(triangles.at(0)) >> 2
  const stride = count > 1 ? (J.getPointer(triangles.at(1)) >> 2) - triangleAt : 0
  J.HEAPF32.set(vertices, pointAt >> 2)
  const memory = J.HEAPU32
  for (let i = 0, to = triangleAt; i < indices.length; i += 3, to += stride) {
    memory[to] = indices[i]
    memory[to + 1] = indices[i + 1]
    memory[to + 2] = indices[i + 2]
  }
  settings.mBuildQuality = J.MeshShapeSettings_EBuildQuality_FavorBuildSpeed
  let result = settings.Create()
  if (!result.IsValid()) {
    // Slow, but it takes out everything Jolt doesn't like.
    settings.ClearCachedResult()
    settings.Sanitize()
    result = settings.Create()
  }
  if (!result.IsValid()) throw new Error(`Jolt can't use a piece of the map: ${result.GetError().c_str()}`)
  const shape = result.Get()
  shape.AddRef()
  settings.Release()
  return shape
}

export class ColliderDesc {
  friction = 0.5
  restitution = 0
  density = 1
  /** False for what only rays can hit. */
  isSolid = true
  at: Vec = { x: 0, y: 0, z: 0 }
  constructor(readonly shape: AnyShape) {}

  static capsule(halfHeight: number, radius: number) { return new ColliderDesc(new Capsule(halfHeight, radius)) }
  static cuboid(x: number, y: number, z: number) { return new ColliderDesc(new Cuboid(x, y, z)) }
  static roundCuboid(x: number, y: number, z: number, border: number) { return new ColliderDesc(new RoundCuboid(x, y, z, border)) }
  static trimesh(vertices: Float32Array, indices: Uint32Array) { return new ColliderDesc(new TriMesh(vertices, indices)) }

  setFriction(friction: number) { this.friction = friction; return this }
  /** Jolt multiplies friction, so that of a body without any always wins. */
  setFrictionCombineRule(_rule: CoefficientCombineRule) { return this }
  setRestitution(restitution: number) { this.restitution = restitution; return this }
  setDensity(density: number) { this.density = density; return this }
  setSolverGroups(groups: number) { this.isSolid = groups !== 0; return this }
  setTranslation(x: number, y: number, z: number) { this.at = { x, y, z }; return this }
}

export interface FixedMass { mass: number; middle: Vec; inertia: Vec }

export class RigidBodyDesc {
  at: Vec = { x: 0, y: 0, z: 0 }
  turn: Quat = NO_TURN
  canTurn = true
  canSleep = true
  isFast = false
  linearDamping = 0
  angularDamping = 0
  mass: FixedMass | null = null

  static dynamic() { return new RigidBodyDesc() }

  setTranslation(x: number, y: number, z: number) { this.at = { x, y, z }; return this }
  setRotation({ x, y, z, w }: Quat) { this.turn = { x, y, z, w }; return this }
  lockRotations() { this.canTurn = false; return this }
  setLinearDamping(damping: number) { this.linearDamping = damping; return this }
  setAngularDamping(damping: number) { this.angularDamping = damping; return this }
  setCanSleep(can: boolean) { this.canSleep = can; return this }
  setCcdEnabled(isFast: boolean) { this.isFast = isFast; return this }
  setAdditionalMassProperties(mass: number, middle: Vec, inertia: Vec, _frame: Quat) { this.mass = { mass, middle, inertia }; return this }
}
