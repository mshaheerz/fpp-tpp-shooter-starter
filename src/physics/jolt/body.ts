import type Jolt from 'jolt-physics'
import { J, LAYER, NO_TURN, type Quat, type Vec } from './jolt'
import { Capsule, makeMeshes, makeSolid, ShapeType, TriMesh, volumeOf, type ColliderDesc, type RigidBodyDesc } from './shapes'
import type { World } from './world'

export enum RigidBodyType { Dynamic, Fixed, KinematicPositionBased }

/**
 * One shape, as a body of its own in Jolt: a piece of the map, the main shape
 * of a character, car or crate, or a part of one that only rays hit. Those
 * follow the body they belong to.
 */
export class Collider {
  /** In Jolt: the shape, and for the map also its back. */
  readonly parts: Jolt.Body[] = []
  readonly parent: RigidBody | null
  private shape: ColliderDesc['shape']
  private enabled = true
  private at: Vec
  private turn: Quat = NO_TURN

  constructor(private readonly world: World, readonly handle: number, private readonly desc: ColliderDesc, parent: RigidBody | null) {
    this.shape = desc.shape
    this.at = desc.at
    this.parent = parent
    if (this.shape.type === ShapeType.TriMesh) this.addMap(this.shape)
    else if (parent && !parent.main) parent.start(this)
    else this.addGhost()
  }

  get isMain(): boolean {
    return this.parent?.main === this
  }

  private addMap(mesh: TriMesh) {
    for (const [i, shape] of (makeMeshes(mesh) ?? []).entries()) {
      const isBack = i === 1
      const body = this.world.makeBody(shape, NO_TURN, NO_TURN, J.EMotionType_Static, isBack ? LAYER.mapBack : LAYER.map, (settings) => {
        settings.mFriction = this.desc.friction
        settings.mRestitution = this.desc.restitution
      })
      shape.Release()
      this.parts.push(body)
      if (!isBack) this.world.own(body, this)
      this.world.bodies.AddBody(body.GetID(), J.EActivation_DontActivate)
    }
    this.world.mapChanged = true
  }

  private addGhost() {
    const shape = makeSolid(this.solid)
    const body = this.world.makeBody(shape, NO_TURN, NO_TURN, J.EMotionType_Kinematic, LAYER.ghost)
    shape.Release()
    this.parts.push(body)
    this.world.own(body, this)
    this.parent?.ghosts.push(this)
    this.follow()
    this.refresh()
  }

  private get solid() {
    if (this.shape.type === ShapeType.TriMesh) throw new Error('The map has no size.')
    return this.shape
  }

  /** The shape, seen from the body it is part of. */
  makeShape(): Jolt.Shape {
    return makeSolid(this.solid, this.at, this.turn)
  }

  get mass(): number { return volumeOf(this.solid) * this.desc.density }
  get friction(): number { return this.desc.friction }
  get restitution(): number { return this.desc.restitution }
  get layer(): number { return this.desc.isSolid ? LAYER.body : LAYER.ghost }

  /** Put a part that only rays hit where its body is. */
  follow() {
    if (!this.parent || this.isMain || !this.isShown) return
    const { x, y, z } = this.translation()
    this.world.place(this.parts[0], { x, y, z }, multiply(this.parent.rotation(), this.turn), false)
  }

  /** Whether rays can hit it. */
  private get isShown(): boolean {
    return this.enabled && (this.parent?.isEnabled() ?? true)
  }

  /** Add it to the world or take it out, whichever fits. */
  refresh() {
    const { bodies } = this.world
    for (const part of this.parts) {
      const id = part.GetID()
      if (bodies.IsAdded(id) === this.isShown) continue
      if (this.isShown) bodies.AddBody(id, this.isMain ? J.EActivation_Activate : J.EActivation_DontActivate)
      else bodies.RemoveBody(id)
    }
    if (this.isShown) this.follow()
  }

  private reshape() {
    const { bodies } = this.world
    const shape = this.isMain ? this.makeShape() : makeSolid(this.solid)
    bodies.SetShape(this.parts[0].GetID(), shape, false, J.EActivation_DontActivate)
    shape.Release()
  }

  shapeType(): ShapeType { return this.shape.type }
  isEnabled(): boolean { return this.enabled }
  vertices(): Float32Array { return this.shape.type === ShapeType.TriMesh ? this.shape.vertices : new Float32Array() }
  indices(): Uint32Array | undefined { return this.shape.type === ShapeType.TriMesh ? this.shape.indices : undefined }
  halfHeight(): number { return this.shape.type === ShapeType.Capsule ? this.shape.halfHeight : 0 }
  radius(): number { return this.shape.type === ShapeType.Capsule ? this.shape.radius : 0 }
  halfExtents(): Vec | undefined {
    return this.shape.type === ShapeType.Cuboid || this.shape.type === ShapeType.RoundCuboid ? this.shape : undefined
  }

  translation(): Vec {
    if (!this.parent) return this.at
    const { x, y, z } = this.parent.translation()
    const moved = rotate(this.parent.rotation(), this.at)
    return { x: x + moved.x, y: y + moved.y, z: z + moved.z }
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    this.enabled = enabled
    this.refresh()
  }

  setHalfHeight(halfHeight: number) {
    if (this.shape.type !== ShapeType.Capsule || this.shape.halfHeight === halfHeight) return
    this.shape = new Capsule(halfHeight, this.shape.radius)
    this.reshape()
  }

  setRadius(radius: number) {
    if (this.shape.type !== ShapeType.Capsule || this.shape.radius === radius) return
    this.shape = new Capsule(this.shape.halfHeight, radius)
    this.reshape()
  }

  setTranslationWrtParent({ x, y, z }: Vec) {
    this.at = { x, y, z }
    if (this.isMain) this.reshape()
    else this.follow()
  }

  setRotationWrtParent({ x, y, z, w }: Quat) {
    this.turn = { x, y, z, w }
    if (this.isMain) this.reshape()
    else this.follow()
  }

  setSensor(isSensor: boolean) {
    this.world.bodies.SetIsSensor(this.parts[0].GetID(), isSensor)
  }

  setSolverGroups(groups: number) {
    this.desc.isSolid = groups !== 0
    this.world.bodies.SetObjectLayer(this.parts[0].GetID(), this.isMain ? this.layer : LAYER.ghost)
  }
}

/** Jolt lets gravity work once per step, Rapier four times in smaller ones. That makes jumps 5 cm lower,
 *  which this share of a step's gravity puts right. */
const LIFT = 0.375

/** Something that moves. */
export class RigidBody {
  /** Its first shape, which is what bumps into things. */
  main: Collider | null = null
  readonly ghosts: Collider[] = []
  /** Set once it has a shape; Jolt has no bodies without one. */
  jolt: Jolt.Body | null = null
  private type = RigidBodyType.Dynamic
  private enabled = true
  private gravityScale = 1
  private weight = 0
  private next: { at: Vec | null; turn: Quat | null } = { at: null, turn: null }
  private isRemoved = false

  constructor(private readonly world: World, private readonly desc: RigidBodyDesc) {}

  /** Make it real, with its first shape. */
  start(collider: Collider) {
    this.main = collider
    const { desc, world } = this
    const { mass } = desc
    let shape = collider.makeShape()
    if (mass) {
      const middle = shape.GetCenterOfMass()
      const offset = new J.Vec3(mass.middle.x - middle.GetX(), mass.middle.y - middle.GetY(), mass.middle.z - middle.GetZ())
      const low = new J.OffsetCenterOfMassShape(shape, offset)
      low.AddRef()
      J.destroy(offset)
      shape.Release()
      shape = low
    }
    this.weight = mass?.mass ?? collider.mass
    const body = world.makeBody(shape, desc.at, desc.turn, this.motion, collider.layer, (settings) => {
      settings.mAllowDynamicOrKinematic = true
      settings.mFriction = collider.friction
      settings.mRestitution = collider.restitution
      settings.mLinearDamping = desc.linearDamping
      settings.mAngularDamping = desc.angularDamping
      settings.mGravityFactor = this.gravityScale
      settings.mAllowSleeping = desc.canSleep
      if (desc.isFast) settings.mMotionQuality = J.EMotionQuality_LinearCast
      if (!desc.canTurn) settings.mAllowedDOFs = J.EAllowedDOFs_TranslationX | J.EAllowedDOFs_TranslationY | J.EAllowedDOFs_TranslationZ
      settings.mMassPropertiesOverride.mMass = Math.max(1e-3, this.weight)
      settings.mOverrideMassProperties = mass ? J.EOverrideMassProperties_MassAndInertiaProvided : J.EOverrideMassProperties_CalculateInertia
      if (mass) {
        const inertia = new J.Vec3(mass.inertia.x, mass.inertia.y, mass.inertia.z)
        settings.mMassPropertiesOverride.mInertia = J.Mat44.prototype.sScaleVec3(inertia)
        J.destroy(inertia)
      }
    })
    shape.Release()
    this.jolt = body
    collider.parts.push(body)
    world.own(body, collider)
    collider.refresh()
  }

  private get motion(): Jolt.EMotionType {
    return this.type === RigidBodyType.Dynamic ? J.EMotionType_Dynamic : J.EMotionType_Kinematic
  }

  private get isAdded(): boolean {
    return !!this.jolt && !this.isRemoved && this.world.bodies.IsAdded(this.jolt.GetID())
  }

  /** Upward speed of a character that will be left if nothing touches it in this step. */
  private falling: number | null = null

  /** What Jolt leaves to us: bodies that follow a path, and those taken out of the world. */
  beforeStep(dt: number, gravity: number) {
    const { jolt, next } = this
    if (!jolt) return
    if (this.type === RigidBodyType.Dynamic) {
      this.falling = null
      if (this.desc.canTurn || !this.gravityScale || !this.isAdded) return
      const { x, y, z } = this.linvel()
      const pull = gravity * this.gravityScale * dt
      this.falling = y + pull
      this.setLinvel({ x, y: y - pull * LIFT, z }, false)
      return
    }
    const at = next.at ?? this.translation()
    const turn = next.turn ?? this.rotation()
    if (this.isAdded) {
      if (next.at || next.turn) this.world.moveTo(jolt, at, turn, dt)
      else if (this.world.bodies.IsActive(jolt.GetID())) this.stop()
    } else if (next.at || next.turn) this.world.place(jolt, at, turn, false)
    next.at = next.turn = null
  }

  afterStep(dt: number, gravity: number) {
    if (this.falling !== null) {
      const { x, y, z } = this.linvel()
      const lift = -gravity * this.gravityScale * dt * LIFT
      // Something below it would have stopped the fall. A wall beside it changes next to nothing.
      if (y - lift - this.falling < 0.02) this.setLinvel({ x, y: y - lift, z }, false)
    }
    for (const ghost of this.ghosts) ghost.follow()
  }

  private stop() {
    this.setLinvel(NO_TURN, false)
    this.setAngvel(NO_TURN, false)
  }

  translation(): Vec {
    if (!this.jolt || this.isRemoved) return { ...this.desc.at }
    const at = this.jolt.GetPosition()
    return { x: at.GetX(), y: at.GetY(), z: at.GetZ() }
  }

  rotation(): Quat {
    if (!this.jolt || this.isRemoved || !this.desc.canTurn) return this.desc.turn
    const turn = this.jolt.GetRotation()
    return { x: turn.GetX(), y: turn.GetY(), z: turn.GetZ(), w: turn.GetW() }
  }

  linvel(): Vec {
    if (!this.jolt || this.isRemoved) return { x: 0, y: 0, z: 0 }
    const speed = this.jolt.GetLinearVelocity()
    return { x: speed.GetX(), y: speed.GetY(), z: speed.GetZ() }
  }

  mass(): number { return this.weight }
  isEnabled(): boolean { return this.enabled }
  isSleeping(): boolean { return !this.isAdded || !this.jolt!.IsActive() }

  wakeUp() {
    if (this.isAdded && !this.jolt!.IsActive()) this.world.bodies.ActivateBody(this.jolt!.GetID())
  }

  setTranslation({ x, y, z }: Vec, wake: boolean) {
    this.moveTo({ x, y, z }, this.rotation(), wake)
  }

  setRotation({ x, y, z, w }: Quat, wake: boolean) {
    this.moveTo(this.translation(), { x, y, z, w }, wake)
  }

  private moveTo(at: Vec, turn: Quat, wake: boolean) {
    if (this.isRemoved) return
    if (!this.jolt) {
      this.desc.at = at
      this.desc.turn = turn
      return
    }
    this.world.place(this.jolt, at, turn, wake && this.isAdded)
    for (const ghost of this.ghosts) ghost.follow()
  }

  setLinvel(speed: Vec, wake: boolean) {
    if (!this.jolt || this.isRemoved) return
    this.jolt.SetLinearVelocity(this.world.vec(speed))
    if (wake) this.wakeUp()
  }

  setAngvel(speed: Vec, wake: boolean) {
    if (!this.jolt || this.isRemoved || !this.desc.canTurn) return
    this.jolt.SetAngularVelocity(this.world.vec(speed))
    if (wake) this.wakeUp()
  }

  applyImpulse(push: Vec, wake: boolean) {
    if (!this.isAdded) return
    if (wake) this.wakeUp()
    this.jolt!.AddImpulse(this.world.vec(push))
  }

  applyImpulseAtPoint(push: Vec, at: Vec, wake: boolean) {
    if (!this.isAdded) return
    if (wake) this.wakeUp()
    this.jolt!.AddImpulse(this.world.vec(push), this.world.point(at))
  }

  setNextKinematicTranslation({ x, y, z }: Vec) { this.next.at = { x, y, z } }
  setNextKinematicRotation({ x, y, z, w }: Quat) { this.next.turn = { x, y, z, w } }

  setBodyType(type: RigidBodyType, _wake: boolean) {
    this.type = type
    this.next.at = this.next.turn = null
    if (!this.jolt || this.isRemoved) return
    this.world.bodies.SetMotionType(this.jolt.GetID(), this.motion, this.isAdded ? J.EActivation_Activate : J.EActivation_DontActivate)
  }

  setGravityScale(scale: number, wake: boolean) {
    if (this.gravityScale !== scale && !this.isRemoved) this.jolt?.GetMotionProperties().SetGravityFactor(scale)
    this.gravityScale = scale
    if (wake) this.wakeUp()
  }

  setLinearDamping(damping: number) {
    this.desc.linearDamping = damping
    this.jolt?.GetMotionProperties().SetLinearDamping(damping)
  }

  setAngularDamping(damping: number) {
    this.desc.angularDamping = damping
    this.jolt?.GetMotionProperties().SetAngularDamping(damping)
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled || this.isRemoved) return
    this.enabled = enabled
    this.main?.refresh()
    for (const ghost of this.ghosts) ghost.refresh()
  }

  /** Called by the world, which takes its shapes out. */
  markRemoved() {
    this.desc.at = this.translation()
    this.isRemoved = true
  }
}

/** Turn `v` by `q`. */
export function rotate({ x, y, z, w }: Quat, v: Vec): Vec {
  const a = 2 * (y * v.z - z * v.y)
  const b = 2 * (z * v.x - x * v.z)
  const c = 2 * (x * v.y - y * v.x)
  return { x: v.x + w * a + y * c - z * b, y: v.y + w * b + z * a - x * c, z: v.z + w * c + x * b - y * a }
}

function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  }
}

