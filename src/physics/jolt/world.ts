import type Jolt from 'jolt-physics'
import { Collider, RigidBody } from './body'
import { Car } from './car'
import { createSystem, J, LAYER, type Quat, type Vec } from './jolt'
import { makeSolid, ShapeType, type ColliderDesc, type RigidBodyDesc, type SolidShape } from './shapes'

/** How far (m) apart bodies already feel each other, and how far they may sink in. Jolt starts at 2 cm for both:
 *  then the front of a step stops the player before they can go up, and things stand too deep. */
const REACTION_DISTANCE = 0.002
const SINK = 0.002

export class EventQueue {
  constructor(readonly autoDrain: boolean) {}
}

export class Ray {
  constructor(public origin: Vec, public dir: Vec) {}
  pointAt(t: number): Vec {
    const { origin: o, dir: d } = this
    return { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }
  }
}

type Accepts = (collider: Collider) => boolean

/** The world of the game in Jolt, with the functions of Rapier's that the game uses. */
export class World {
  readonly integrationParameters = { dt: 1 / 60, normalizedPredictionDistance: REACTION_DISTANCE }
  readonly system: Jolt.PhysicsSystem
  readonly bodies: Jolt.BodyInterface
  /** Set when a piece of the map comes or goes, so that rays find their way again. */
  mapChanged = false

  private readonly jolt: Jolt.JoltInterface
  private readonly queries: Jolt.NarrowPhaseQuery
  private readonly colliders = new Map<number, Collider>()
  private readonly rigidBodies = new Set<RigidBody>()
  /** By the number of its body in Jolt. */
  private readonly owners: (Collider | undefined)[] = []
  private readonly cars = new Set<Car>()
  private nextHandle = 1

  // Kept for the next question, because everything made in the engine has to be cleaned up by hand.
  private readonly _vec = new J.Vec3()
  private readonly _point = new J.RVec3()
  private readonly _turn = new J.Quat(0, 0, 0, 1)
  private readonly _origin = new J.RVec3(0, 0, 0)
  private readonly _one = new J.Vec3(1, 1, 1)
  private readonly ray = new J.RRayCast()
  private readonly raySettings = new J.RayCastSettings()
  private readonly rayHit = new J.CastRayClosestHitCollisionCollector()
  private readonly castSettings = new J.ShapeCastSettings()
  private readonly castHit = new J.CastShapeClosestHitCollisionCollector()
  private readonly touchSettings = new J.CollideShapeSettings()
  private readonly touchHit = new J.CollideShapeAnyHitCollisionCollector()
  private readonly anyPhase = new J.BroadPhaseLayerFilter()
  private readonly anyShape = new J.ShapeFilter()
  private readonly visible: Jolt.ObjectLayerFilter
  private readonly everything = new J.ObjectLayerFilter()
  private readonly skipped = new J.IgnoreMultipleBodiesFilter()
  private readonly shapes = new Map<string, Jolt.Shape>()

  constructor(private readonly gravity: Vec) {
    const { jolt, pairs } = createSystem(gravity)
    this.jolt = jolt
    this.system = jolt.GetPhysicsSystem()
    this.bodies = this.system.GetBodyInterfaceNoLock()
    this.queries = this.system.GetNarrowPhaseQueryNoLock()
    this.visible = new J.DefaultObjectLayerFilter(pairs, LAYER.query)
    // Some models have faces that point the wrong way.
    this.raySettings.SetBackFaceMode(J.EBackFaceMode_CollideWithBackFaces)
    this.raySettings.mTreatConvexAsSolid = true
    this.castSettings.mBackFaceModeTriangles = J.EBackFaceMode_CollideWithBackFaces
    this.castSettings.mActiveEdgeMode = J.EActiveEdgeMode_CollideWithAll
    this.touchSettings.mBackFaceMode = J.EBackFaceMode_CollideWithBackFaces
    this.touchSettings.mActiveEdgeMode = J.EActiveEdgeMode_CollideWithAll
    this.skipped.Reserve(64)
  }

  step(_events?: EventQueue) {
    const { dt, normalizedPredictionDistance } = this.integrationParameters
    this.tune(normalizedPredictionDistance)
    this.settleMap()
    for (const body of this.rigidBodies) body.beforeStep(dt, this.gravity.y)
    this.jolt.Step(dt, 1)
    for (const body of this.rigidBodies) body.afterStep(dt, this.gravity.y)
  }

  private tuned = -1
  private tune(distance: number) {
    if (distance === this.tuned) return
    this.tuned = distance
    const settings = this.system.GetPhysicsSettings()
    settings.mSpeculativeContactDistance = distance
    settings.mPenetrationSlop = SINK
    this.system.SetPhysicsSettings(settings)
  }

  private settleMap() {
    if (!this.mapChanged) return
    this.mapChanged = false
    this.system.OptimizeBroadPhase()
  }

  // ── Bodies ────────────────────────────────────────────────────────────────

  createRigidBody(desc: RigidBodyDesc): RigidBody {
    const body = new RigidBody(this, desc)
    this.rigidBodies.add(body)
    return body
  }

  createCollider(desc: ColliderDesc, parent?: RigidBody): Collider {
    const collider = new Collider(this, this.nextHandle++, desc, parent ?? null)
    this.colliders.set(collider.handle, collider)
    return collider
  }

  getCollider(handle: number): Collider {
    return this.colliders.get(handle)!
  }

  forEachCollider(visit: (collider: Collider) => void) {
    this.colliders.forEach(visit)
  }

  removeCollider(collider: Collider | undefined, wake: boolean) {
    if (!collider || !this.colliders.delete(collider.handle)) return
    for (const part of collider.parts) this.destroy(part, wake)
    if (collider.shapeType() === ShapeType.TriMesh) this.mapChanged = true
  }

  removeRigidBody(body: RigidBody) {
    if (!this.rigidBodies.delete(body)) return
    body.markRemoved()
    for (const collider of [...body.ghosts, body.main]) if (collider) this.removeCollider(collider, true)
  }

  private destroy(part: Jolt.Body, wake: boolean) {
    const id = part.GetID()
    this.owners[id.GetIndex()] = undefined
    if (this.bodies.IsAdded(id)) {
      // What stood on it has to fall.
      if (wake) {
        const around = part.GetWorldSpaceBounds()
        around.ExpandBy(this.vec({ x: 0.05, y: 0.05, z: 0.05 }))
        this.bodies.ActivateBodiesInAABox(around, this.anyPhase, this.everything)
      }
      this.bodies.RemoveBody(id)
    }
    this.bodies.DestroyBody(id)
  }

  makeBody(shape: Jolt.Shape, at: Vec, turn: Quat, motion: Jolt.EMotionType, layer: number, adjust?: (settings: Jolt.BodyCreationSettings) => void): Jolt.Body {
    const settings = new J.BodyCreationSettings(shape, this.point(at), this.quat(turn), motion, layer)
    settings.mLinearDamping = 0
    settings.mAngularDamping = 0
    adjust?.(settings)
    const body = this.bodies.CreateBody(settings)
    J.destroy(settings)
    if (!J.getPointer(body)) throw new Error('Too many bodies for the physics engine.')
    return body
  }

  own(body: Jolt.Body, collider: Collider) {
    this.owners[body.GetID().GetIndex()] = collider
  }

  place(body: Jolt.Body, at: Vec, turn: Quat, wake: boolean) {
    this.bodies.SetPositionAndRotation(body.GetID(), this.point(at), this.quat(turn), wake ? J.EActivation_Activate : J.EActivation_DontActivate)
  }

  moveTo(body: Jolt.Body, at: Vec, turn: Quat, dt: number) {
    this.bodies.MoveKinematic(body.GetID(), this.point(at), this.quat(turn), dt)
  }

  createVehicleController(body: RigidBody): Car {
    const car = new Car(this, body)
    this.cars.add(car)
    return car
  }

  removeVehicleController(car: Car) {
    if (this.cars.delete(car)) car.dispose()
  }

  // For one call at a time.
  vec({ x, y, z }: Vec): Jolt.Vec3 { this._vec.Set(x, y, z); return this._vec }
  point({ x, y, z }: Vec): Jolt.RVec3 { this._point.Set(x, y, z); return this._point }
  private quat({ x, y, z, w }: Quat): Jolt.Quat { this._turn.Set(x, y, z, w); return this._turn }

  // ── Questions ─────────────────────────────────────────────────────────────

  castRay(ray: Ray, maxToi: number, _solid: boolean, _flags?: number, _groups?: number, _collider?: Collider, exclude?: RigidBody, accepts?: Accepts) {
    const found = this.findRay(ray, maxToi, exclude, accepts)
    return found && { collider: found.collider, timeOfImpact: found.timeOfImpact }
  }

  castRayAndGetNormal(ray: Ray, maxToi: number, _solid: boolean, _flags?: number, _groups?: number, _collider?: Collider, exclude?: RigidBody, accepts?: Accepts) {
    const found = this.findRay(ray, maxToi, exclude, accepts)
    if (!found) return null
    const { collider, timeOfImpact } = found
    const n = collider.parts[0].GetWorldSpaceSurfaceNormal(this.rayHit.mHit.mSubShapeID2, this.point(ray.pointAt(timeOfImpact)))
    const normal = { x: n.GetX(), y: n.GetY(), z: n.GetZ() }
    const { dir } = ray
    if (normal.x * dir.x + normal.y * dir.y + normal.z * dir.z > 0) {
      normal.x *= -1
      normal.y *= -1
      normal.z *= -1
    }
    return { collider, timeOfImpact, normal }
  }

  private findRay(ray: Ray, maxToi: number, exclude?: RigidBody, accepts?: Accepts) {
    this.settleMap()
    const { origin, dir } = ray
    this.ray.mOrigin = this.point(origin)
    this.ray.mDirection = this.vec({ x: dir.x * maxToi, y: dir.y * maxToi, z: dir.z * maxToi })
    const { rayHit } = this
    const collider = this.closest(rayHit, exclude, accepts, () => {
      this.queries.CastRay(this.ray, this.raySettings, rayHit, this.anyPhase, this.visible, this.skipped, this.anyShape)
    })
    return collider && { collider, timeOfImpact: rayHit.mHit.mFraction * maxToi }
  }

  /** Ask again without what was found, until it is something acceptable. Much faster than Jolt asking us each time. */
  private closest(
    hit: Jolt.CastRayClosestHitCollisionCollector | Jolt.CastShapeClosestHitCollisionCollector,
    exclude: RigidBody | undefined, accepts: Accepts | undefined, ask: () => void,
  ): Collider | null {
    this.skip(exclude)
    for (;;) {
      hit.Reset()
      ask()
      if (!hit.HadHit()) return null
      const id = 'mBodyID' in hit.mHit ? (hit.mHit as Jolt.RayCastResult).mBodyID : (hit.mHit as Jolt.ShapeCastResult).mBodyID2
      const collider = this.owners[id.GetIndex()]
      if (collider && (!accepts || accepts(collider))) return collider
      this.skipped.IgnoreBody(id)
    }
  }

  private skip(exclude?: RigidBody) {
    this.skipped.Clear()
    if (!exclude?.jolt) return
    this.skipped.IgnoreBody(exclude.jolt.GetID())
    for (const ghost of exclude.ghosts) this.skipped.IgnoreBody(ghost.parts[0].GetID())
  }

  /** The game asks with few different shapes, again and again. */
  private shapeOf(shape: SolidShape): Jolt.Shape {
    const key = shape.type === ShapeType.Ball ? `b${shape.radius}`
      : shape.type === ShapeType.Capsule ? `c${shape.halfHeight},${shape.radius}` : `x${shape.x},${shape.y},${shape.z}`
    let made = this.shapes.get(key)
    if (made) return made
    if (this.shapes.size > 200) {
      for (const old of this.shapes.values()) old.Release()
      this.shapes.clear()
    }
    this.shapes.set(key, (made = makeSolid(shape)))
    return made
  }

  castShape(at: Vec, turn: Quat, dir: Vec, shape: SolidShape, _distance: number, maxToi: number, _stop: boolean, _flags?: number, _groups?: number, _collider?: Collider, exclude?: RigidBody, accepts?: Accepts) {
    this.settleMap()
    const start = J.RMat44.prototype.sRotationTranslation(this.quat(turn), this.point(at))
    const cast = new J.RShapeCast(this.shapeOf(shape), this._one, start, this.vec({ x: dir.x * maxToi, y: dir.y * maxToi, z: dir.z * maxToi }))
    const { castHit } = this
    const collider = this.closest(castHit, exclude, accepts, () => {
      this.queries.CastShape(cast, this.castSettings, this._origin, castHit, this.anyPhase, this.visible, this.skipped, this.anyShape)
    })
    J.destroy(cast)
    if (!collider) return null
    const { mHit: hit } = castHit
    const on = hit.mContactPointOn2
    const witness1 = { x: on.GetX(), y: on.GetY(), z: on.GetZ() }
    const axis = hit.mPenetrationAxis
    const [x, y, z] = [axis.GetX(), axis.GetY(), axis.GetZ()]
    const length = Math.hypot(x, y, z) || 1
    const normal2 = { x: x / length, y: y / length, z: z / length }
    return {
      collider, time_of_impact: hit.mFraction * maxToi, witness1, normal2,
      normal1: { x: -normal2.x, y: -normal2.y, z: -normal2.z },
    }
  }

  intersectionWithShape(at: Vec, turn: Quat, shape: SolidShape, _flags?: number, _groups?: number, _collider?: Collider, exclude?: RigidBody): Collider | null {
    this.settleMap()
    this.skip(exclude)
    this.touchHit.Reset()
    const place = J.RMat44.prototype.sRotationTranslation(this.quat(turn), this.point(at))
    this.queries.CollideShape(this.shapeOf(shape), this._one, place, this.touchSettings, this._origin, this.touchHit, this.anyPhase, this.visible, this.skipped, this.anyShape)
    return this.touchHit.HadHit() ? this.owners[this.touchHit.mHit.mBodyID2.GetIndex()] ?? null : null
  }

  // ── Debug menu ────────────────────────────────────────────────────────────

  /** Lines around all shapes. */
  debugRender(): { vertices: Float32Array; colors: Float32Array } {
    const vertices: number[] = []
    const colors: number[] = []
    const line = (a: Vec, b: Vec, color: number[]) => {
      vertices.push(a.x, a.y, a.z, b.x, b.y, b.z)
      colors.push(...color, 1, ...color, 1)
    }
    this.forEachCollider((collider) => {
      const indices = collider.indices()
      if (indices) {
        const points = collider.vertices()
        const at = (i: number): Vec => ({ x: points[i * 3], y: points[i * 3 + 1], z: points[i * 3 + 2] })
        for (let i = 0; i < indices.length; i += 3) {
          const [a, b, c] = [at(indices[i]), at(indices[i + 1]), at(indices[i + 2])]
          line(a, b, MAP_COLOR)
          line(b, c, MAP_COLOR)
          line(c, a, MAP_COLOR)
        }
        return
      }
      if (!collider.isEnabled()) return
      const bounds = collider.parts[0].GetWorldSpaceBounds()
      const [low, high] = [bounds.mMin, bounds.mMax]
      const xs = [low.GetX(), high.GetX()]
      const ys = [low.GetY(), high.GetY()]
      const zs = [low.GetZ(), high.GetZ()]
      for (const i of [0, 1]) {
        for (const j of [0, 1]) {
          line({ x: xs[0], y: ys[i], z: zs[j] }, { x: xs[1], y: ys[i], z: zs[j] }, BODY_COLOR)
          line({ x: xs[i], y: ys[0], z: zs[j] }, { x: xs[i], y: ys[1], z: zs[j] }, BODY_COLOR)
          line({ x: xs[i], y: ys[j], z: zs[0] }, { x: xs[i], y: ys[j], z: zs[1] }, BODY_COLOR)
        }
      }
    })
    return { vertices: new Float32Array(vertices), colors: new Float32Array(colors) }
  }
}

const MAP_COLOR = [0.3, 0.7, 1]
const BODY_COLOR = [1, 0.6, 0.2]
