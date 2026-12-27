import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Group, Quaternion, Vector3 } from 'three'
import { clamp, wrapAngle } from '../common/math'
import type { Combatant } from '../ai/DamageSystem'
import { SOLID, VEHICLE_GROUPS, type PhysicsSystem } from '../PhysicsSystem'
import type { VehicleKind } from './kinds'
import { Turret } from './Turret'
import type { VehicleModel } from './vehicleModel'

/** Position, rotation, velocity, forward speed and steering, and how far a turret is turned and its barrel tipped. */
export type VehiclePose = [
  x: number, y: number, z: number, rx: number, ry: number, rz: number, rw: number,
  vx: number, vy: number, vz: number, speed: number, steering: number, turn: number, tip: number,
]

export interface Controls {
  /** -1 is full reverse, 1 full speed ahead. */
  throttle: number
  /** -1 is right, 1 is left. */
  steer: number
  handbrake: boolean
}

const SPRING_LENGTH = 0.32
/** Speed (m/s) that all wheels together can brake away in one physics step. */
const BRAKE = 0.153
const HANDBRAKE = 0.2
const ROLLING_BRAKE = 0.009
/** Tracks slow down much sooner than wheels. */
const TRACK_BRAKE = 0.035
const STEER_RATE = 3.2
/** How fast a tank turns (radians per second), and how fast it gets there. */
const TRACK_TURN = 0.95
const TRACK_TURN_RATE = 3
const TRACK_TURN_STOP = 6
const GRAVITY = 9.81
const SIDE_GRIP = 0.9
/** Seconds on its side before it is put back on its wheels. */
const RIGHTING_TIME = 1.5

const _rotation = new Quaternion()
const _up = new Vector3()
const _euler = new Euler()

/** A car, truck or tank on sprung wheels. */
export class Vehicle {
  readonly object = new Group()
  readonly body: RAPIER.RigidBody
  /** The lower part of the body, and the one with the windows or the turret. */
  readonly colliders: RAPIER.Collider[]
  readonly turret: Turret | null
  private readonly car: RAPIER.DynamicRayCastVehicleController
  private readonly wheelCount: number
  private model: VehicleModel | null = null
  /** How far (m) the springs give way under its weight. */
  private readonly sag: number

  /** Middle of the body. */
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  /** Forward speed (m/s); negative in reverse. */
  speed = 0
  health: number
  /** How much (m/s) the last step changed the velocity: large in a crash. */
  jolt = 0

  private readonly previousPosition = new Vector3()
  private readonly rotation = new Quaternion()
  private readonly previousRotation = new Quaternion()
  private steering = 0
  private tippedTime = 0
  /** Set while the car is moved by another computer. */
  private led: VehiclePose | null = null
  private wheelTurn = 0
  private drawnYaw = 0
  /** Someone else is driving it. */
  isTaken = false
  /** Who damaged it last, for the kills when it blows up. */
  wornBy: Combatant | null = null

  constructor(private physics: PhysicsSystem, readonly kind: VehicleKind, readonly id: number, floor: Vector3, yaw: number) {
    const { world } = physics
    const { half, middle, axles, mass, track, wheelRadius, stiffness } = kind
    this.health = kind.health
    this.wheelCount = axles.length * 2
    this.sag = GRAVITY / (this.wheelCount * stiffness)
    this.turret = kind.cannon ? new Turret(kind.cannon, this.position, this.rotation, this.sag - middle) : null
    this.rotation.setFromEuler(_euler.set(0, yaw, 0, 'XYZ'))
    this.position.copy(floor).y += middle + 0.1
    this.previousPosition.copy(this.position)
    this.previousRotation.copy(this.rotation)

    const [w, h, l] = half
    const inertia = (a: number, b: number) => (mass / 3) * (a * a + b * b)
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(this.position.x, this.position.y, this.position.z)
        .setRotation(this.rotation)
        // A low centre of mass keeps it on its wheels in bends.
        .setAdditionalMassProperties(mass, { x: 0, y: -h * 0.75, z: 0 }, { x: inertia(h, l), y: inertia(w, l), z: inertia(w, h) }, { x: 0, y: 0, z: 0, w: 1 })
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    )
    this.colliders = kind.boxes.map(([wide, bottom, top, back, front]) => world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(wide - 0.1, (top - bottom) / 2 - 0.1, (front - back) / 2 - 0.1, 0.1)
        .setTranslation(0, (top + bottom) / 2 - middle + this.sag, (front + back) / 2).setDensity(0).setFriction(0.25).setCollisionGroups(VEHICLE_GROUPS),
      this.body,
    ))

    for (const { handle } of this.colliders) physics.vehicles.add(handle)

    this.car = world.createVehicleController(this.body)
    for (const z of axles) {
      for (const side of [1, -1]) {
        this.car.addWheel({ x: side * track, y: wheelRadius + SPRING_LENGTH - middle, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, wheelRadius)
      }
    }
    for (let i = 0; i < this.wheelCount; i++) {
      this.car.setWheelSuspensionStiffness(i, stiffness)
      this.car.setWheelSuspensionCompression(i, 3.2)
      this.car.setWheelSuspensionRelaxation(i, 4.5)
      this.car.setWheelMaxSuspensionTravel(i, 0.3)
      this.car.setWheelMaxSuspensionForce(i, (72 * mass) / this.wheelCount)
      this.car.setWheelFrictionSlip(i, kind.grip)
      this.car.setWheelSideFrictionStiffness(i, SIDE_GRIP)
    }
    this.object.position.copy(this.position)
    this.object.quaternion.copy(this.rotation)
  }

  /** The main part of the body. */
  get collider(): RAPIER.Collider {
    return this.colliders[0]
  }

  owns(colliderHandle: number): boolean {
    return this.colliders.some(({ handle }) => handle === colliderHandle)
  }

  setModel(model: VehicleModel) {
    model.object.position.y = this.sag - this.kind.middle
    this.object.add(model.object)
    this.model = model
  }

  /** Direction the camera faces when it looks along the car. */
  get cameraYaw(): number {
    _up.set(0, 0, 1).applyQuaternion(this.rotation)
    return Math.atan2(-_up.x, -_up.z)
  }

  /** Whether a place, given in the world, is within `margin` metres of the body. */
  isTouching(place: Vector3, margin: number, height = 0): boolean {
    const [w, h, l] = this.kind.half
    _up.subVectors(place, this.position).applyQuaternion(_rotation.copy(this.rotation).invert())
    return Math.abs(_up.x) < w + margin && Math.abs(_up.y) < h + height && Math.abs(_up.z) < l + margin
  }

  /** How far a place is from the outside of the body (m). */
  distanceTo(place: Vector3): number {
    const [w, h, l] = this.kind.half
    _up.subVectors(place, this.position).applyQuaternion(_rotation.copy(this.rotation).invert())
    return Math.hypot(Math.max(0, Math.abs(_up.x) - w), Math.max(0, Math.abs(_up.y) - h), Math.max(0, Math.abs(_up.z) - l))
  }

  /** A place next to the car: `x` is to its left, `z` ahead. */
  placeBeside(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyQuaternion(this.rotation).add(this.position)
  }

  get pose(): VehiclePose {
    const { position: p, rotation: r, velocity: v, turret } = this
    return [p.x, p.y, p.z, r.x, r.y, r.z, r.w, v.x, v.y, v.z, this.speed, this.steering, turret?.turn ?? 0, turret?.tip ?? 0]
  }

  get isAsleep(): boolean {
    return this.led !== null || this.body.isSleeping()
  }

  /** Be where another computer says the car is. */
  follow(pose: VehiclePose) {
    if (!this.led) this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    this.led = pose
  }

  /** Move by its own wheels again, from `pose` if that is given. */
  release(pose: VehiclePose | null = this.led) {
    if (this.led) this.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true)
    this.led = null
    if (!pose) return
    const [x, y, z, rx, ry, rz, rw, vx, vy, vz, , , turn, tip] = pose
    this.setTurret(turn, tip)
    this.body.setTranslation({ x, y, z }, true)
    this.body.setRotation({ x: rx, y: ry, z: rz, w: rw }, true)
    this.body.setLinvel({ x: vx, y: vy, z: vz }, true)
    this.velocity.set(vx, vy, vz)
    this.readPose()
  }

  private setTurret(turn = 0, tip = 0) {
    if (!this.turret) return
    this.turret.turn = turn
    this.turret.tip = tip
  }

  private followLead(dt: number, [x, y, z, rx, ry, rz, rw, vx, vy, vz, speed, steering, turn, tip]: VehiclePose) {
    this.setTurret(turn, tip)
    this.position.set(x, y, z)
    this.rotation.set(rx, ry, rz, rw)
    this.velocity.set(vx, vy, vz)
    this.speed = speed
    this.steering = steering
    this.jolt = 0
    this.wheelTurn += (speed * dt) / this.kind.wheelRadius
    this.body.setNextKinematicTranslation(this.position)
    this.body.setNextKinematicRotation(this.rotation)
  }

  update(dt: number, controls: Controls | null) {
    this.previousPosition.copy(this.position)
    this.previousRotation.copy(this.rotation)
    this.turret?.beginStep()
    if (this.led) {
      this.followLead(dt, this.led)
      return
    }
    const parked = !controls
    // Those standing around cost nothing once they have settled.
    if (parked && this.body.isSleeping()) {
      this.speed = 0
      this.jolt = 0
      return
    }

    // Standing still for half a second puts it to sleep, and the wheels alone don't wake it.
    if (!parked) this.body.wakeUp()
    const { throttle = 0, steer = 0, handbrake = true } = controls ?? {}
    const { mass, push, topSpeed, reverseSpeed, steerAngle, steered, tracked } = this.kind
    /** What one wheel does of something that the whole vehicle needs. */
    const share = mass / this.wheelCount
    const braking = throttle * this.speed < -0.5
    const limit = throttle > 0 ? topSpeed : reverseSpeed
    const force = braking ? 0 : throttle * push * share * clamp((1 - Math.abs(this.speed) / limit) * 3, 0, 1)
    const brake = braking ? BRAKE * Math.abs(throttle) : throttle === 0 ? (tracked ? TRACK_BRAKE : ROLLING_BRAKE) : 0
    // Sharp turns at speed would roll it over.
    const angle = tracked ? 0 : steer * steerAngle / (1 + Math.abs(this.speed) * 0.14)
    this.steering += clamp(angle - this.steering, -STEER_RATE * dt, STEER_RATE * dt)
    for (let i = 0; i < this.wheelCount; i++) {
      const steers = i < steered * 2
      this.car.setWheelSteering(i, steers ? this.steering : 0)
      this.car.setWheelEngineForce(i, force)
      this.car.setWheelBrake(i, (handbrake && (!steers || parked) ? HANDBRAKE : brake) * share)
      // The back slides when the handbrake holds it.
      this.car.setWheelSideFrictionStiffness(i, handbrake && !steers && !parked && !tracked ? 0.35 : SIDE_GRIP)
    }
    const turning = tracked ? this.turnRate : 0
    this.car.updateVehicle(dt, undefined, SOLID, (collider) => collider.shapeType() !== RAPIER.ShapeType.Capsule)
    if (tracked) this.turnOnTracks(dt, steer, turning)
    if (!parked) this.stayUpright(dt)

    const { x, y, z } = this.body.linvel()
    this.jolt = Math.hypot(x - this.velocity.x, y - this.velocity.y, z - this.velocity.z)
    this.velocity.set(x, y, z)
    this.readPose()
    this.speed = _up.set(0, 0, 1).applyQuaternion(this.rotation).dot(this.velocity)
  }

  /** How fast it turns around its own upright axis (radians per second). */
  private get turnRate(): number {
    const { x, y, z } = this.body.angvel()
    _up.set(0, 1, 0).applyQuaternion(this.rotation)
    return _up.x * x + _up.y * y + _up.z * z
  }

  /** One track runs faster than the other. `before` is how fast it turned before the wheels held it back. */
  private turnOnTracks(dt: number, steer: number, before: number) {
    let grounded = 0
    for (let i = 0; i < this.wheelCount; i++) if (this.car.wheelIsInContact(i)) grounded++
    if (grounded < this.wheelCount / 3) return
    if (steer === 0 && Math.abs(before) < 0.001) return
    // Like a car, it swings its tail to the side when it backs up.
    const wanted = steer * TRACK_TURN * (this.speed < -0.5 ? -1 : 1)
    const rate = (steer === 0 ? TRACK_TURN_STOP : TRACK_TURN_RATE) * dt
    const change = before + clamp(wanted - before, -rate, rate) - this.turnRate
    const { x, y, z } = this.body.angvel()
    this.body.setAngvel({ x: x + _up.x * change, y: y + _up.y * change, z: z + _up.z * change }, false)
  }

  private readPose() {
    const t = this.body.translation()
    const r = this.body.rotation()
    this.position.set(t.x, t.y, t.z)
    this.rotation.set(r.x, r.y, r.z, r.w)
  }

  private stayUpright(dt: number) {
    const tipped = _up.set(0, 1, 0).applyQuaternion(this.rotation).y < 0.35
    this.tippedTime = tipped ? this.tippedTime + dt : 0
    if (this.tippedTime < RIGHTING_TIME) return
    this.tippedTime = 0
    const yaw = this.cameraYaw + Math.PI
    this.body.setTranslation({ x: this.position.x, y: this.position.y + 1, z: this.position.z }, true)
    this.body.setRotation(this.rotation.setFromEuler(_euler.set(0, yaw, 0, 'XYZ')), true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }

  /** Draw it between the last two physics steps. */
  interpolate(alpha: number, dt: number) {
    this.object.position.lerpVectors(this.previousPosition, this.position, alpha)
    this.object.quaternion.slerpQuaternions(this.previousRotation, this.rotation, alpha)
    const { model, kind: { wheelRadius, steered, track } } = this
    if (!model) return
    model.wheels.forEach((wheel, i) => {
      const hang = this.led ? SPRING_LENGTH - this.sag : this.car.wheelSuspensionLength(i) ?? SPRING_LENGTH
      wheel.position.y = wheelRadius + SPRING_LENGTH - this.sag - hang
      // Tracks turn their wheels themselves.
      if (!model.tracks) wheel.rotation.set(this.led ? this.wheelTurn : this.car.wheelRotation(i) ?? 0, i < steered * 2 ? this.steering : 0, 0)
    })
    this.turret?.draw(model, alpha, dt)
    if (!model.tracks) return
    const ahead = this.speed * dt
    const yaw = _euler.setFromQuaternion(this.object.quaternion, 'YXZ').y
    const swing = wrapAngle(yaw - this.drawnYaw) * track
    this.drawnYaw = yaw
    model.tracks.advance(ahead - swing, ahead + swing)
    model.tracks.draw()
  }

  dispose() {
    this.object.removeFromParent()
    for (const { handle } of this.colliders) this.physics.vehicles.delete(handle)
    this.model?.tracks?.dispose()
    this.physics.world.removeVehicleController(this.car)
    this.physics.world.removeRigidBody(this.body)
  }
}
