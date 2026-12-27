import RAPIER from '@dimforge/rapier3d-compat'
import { Euler, Group, Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'
import type { Combatant } from '../ai/DamageSystem'
import { SOLID, type PhysicsSystem } from '../PhysicsSystem'

/** Sizes in metres, taken from the models at `CAR_SCALE`. */
export interface VehicleKind {
  name: string
  model: string
  /** Half the width, height and length of the body, and the height of its middle. */
  half: [number, number, number]
  middle: number
  /** Distance of the axles from the middle: front and back. */
  axles: [number, number]
}

export const CAR_SCALE = 1.6
const kind = (name: string, model: string, height: number, length: number, front: number, back: number): VehicleKind => ({
  name,
  model,
  half: [0.75 * CAR_SCALE, (height / 2) * CAR_SCALE, (length / 2) * CAR_SCALE],
  middle: (0.15 + height / 2) * CAR_SCALE,
  axles: [front * CAR_SCALE, back * CAR_SCALE],
})

export const VEHICLE_KINDS: VehicleKind[] = [
  kind('SUV', 'suv', 1.1, 2.5, 0.76, -0.56),
  kind('pickup', 'truck', 1.15, 2.9, 0.86, -0.76),
  kind('sports car', 'hatchback-sports', 0.95, 2.8, 0.81, -0.81),
  kind('van', 'van', 1.15, 2.7, 0.76, -0.76),
]

/** Position, rotation, velocity, forward speed and steering. */
export type VehiclePose = [
  x: number, y: number, z: number, rx: number, ry: number, rz: number, rw: number,
  vx: number, vy: number, vz: number, speed: number, steering: number,
]

export interface Controls {
  /** -1 is full reverse, 1 full speed ahead. */
  throttle: number
  /** -1 is right, 1 is left. */
  steer: number
  handbrake: boolean
}

const MASS = 1100
const WHEEL_RADIUS = 0.3 * CAR_SCALE
const WHEEL_SIDE = 0.45 * CAR_SCALE
const SPRING_LENGTH = 0.32
const TOP_SPEED = 21
const REVERSE_SPEED = 7
/** Newtons on each of the four wheels. */
const ENGINE_FORCE = 2100
/** Largest braking impulse of a wheel in one physics step. */
const BRAKE = 42
const HANDBRAKE = 55
const ROLLING_BRAKE = 2.5
const STEER_ANGLE = 0.6
const STEER_RATE = 3.2
export const VEHICLE_HEALTH = 320
/** Seconds on its side before it is put back on its wheels. */
const RIGHTING_TIME = 1.5

const _rotation = new Quaternion()
const _up = new Vector3()
const _euler = new Euler()

/** A car on four sprung wheels. */
export class Vehicle {
  readonly object = new Group()
  readonly body: RAPIER.RigidBody
  readonly collider: RAPIER.Collider
  private readonly car: RAPIER.DynamicRayCastVehicleController
  private wheels: Object3D[] = []

  /** Middle of the body. */
  readonly position = new Vector3()
  readonly velocity = new Vector3()
  /** Forward speed (m/s); negative in reverse. */
  speed = 0
  health = VEHICLE_HEALTH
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
  /** Someone else is driving it. */
  isTaken = false
  /** Who damaged it last, for the kills when it blows up. */
  wornBy: Combatant | null = null

  constructor(private physics: PhysicsSystem, readonly kind: VehicleKind, readonly id: number, floor: Vector3, yaw: number) {
    const { world } = physics
    const { half, middle, axles } = kind
    this.rotation.setFromEuler(_euler.set(0, yaw, 0))
    this.position.copy(floor).y += middle + 0.1
    this.previousPosition.copy(this.position)
    this.previousRotation.copy(this.rotation)

    const [w, h, l] = half
    const inertia = (a: number, b: number) => (MASS / 3) * (a * a + b * b)
    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(this.position.x, this.position.y, this.position.z)
        .setRotation(this.rotation)
        // A low centre of mass keeps it on its wheels in bends.
        .setAdditionalMassProperties(MASS, { x: 0, y: -h * 0.75, z: 0 }, { x: inertia(h, l), y: inertia(w, l), z: inertia(w, h) }, { x: 0, y: 0, z: 0, w: 1 })
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    )
    this.collider = world.createCollider(
      RAPIER.ColliderDesc.roundCuboid(w - 0.1, h - 0.16, l - 0.1, 0.1).setTranslation(0, 0.06, 0).setDensity(0).setFriction(0.25),
      this.body,
    )

    this.car = world.createVehicleController(this.body)
    for (const z of axles) {
      for (const side of [1, -1]) {
        this.car.addWheel({ x: side * WHEEL_SIDE, y: WHEEL_RADIUS + SPRING_LENGTH - middle, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, SPRING_LENGTH, WHEEL_RADIUS)
      }
    }
    for (let i = 0; i < 4; i++) {
      this.car.setWheelSuspensionStiffness(i, 32)
      this.car.setWheelSuspensionCompression(i, 3.2)
      this.car.setWheelSuspensionRelaxation(i, 4.5)
      this.car.setWheelMaxSuspensionTravel(i, 0.3)
      this.car.setWheelMaxSuspensionForce(i, 20000)
      this.car.setWheelFrictionSlip(i, 1.7)
      this.car.setWheelSideFrictionStiffness(i, 0.9)
    }
    this.object.position.copy(this.position)
    this.object.quaternion.copy(this.rotation)
  }

  /** Give it its looks; `model` stands on the ground at its own origin, facing +z. */
  setModel(model: Object3D) {
    model.scale.setScalar(CAR_SCALE)
    model.position.y = -this.kind.middle
    this.object.add(model)
    this.wheels = ['front-left', 'front-right', 'back-left', 'back-right'].map((name) => model.getObjectByName(`wheel-${name}`)!)
    for (const wheel of this.wheels) wheel.rotation.order = 'YXZ'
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

  /** A place next to the car: `x` is to its left, `z` ahead. */
  placeBeside(x: number, y: number, z: number, out: Vector3): Vector3 {
    return out.set(x, y, z).applyQuaternion(this.rotation).add(this.position)
  }

  get pose(): VehiclePose {
    const { position: p, rotation: r, velocity: v } = this
    return [p.x, p.y, p.z, r.x, r.y, r.z, r.w, v.x, v.y, v.z, this.speed, this.steering]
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
    const [x, y, z, rx, ry, rz, rw, vx, vy, vz] = pose
    this.body.setTranslation({ x, y, z }, true)
    this.body.setRotation({ x: rx, y: ry, z: rz, w: rw }, true)
    this.body.setLinvel({ x: vx, y: vy, z: vz }, true)
    this.velocity.set(vx, vy, vz)
    this.readPose()
  }

  private followLead(dt: number, [x, y, z, rx, ry, rz, rw, vx, vy, vz, speed, steering]: VehiclePose) {
    this.position.set(x, y, z)
    this.rotation.set(rx, ry, rz, rw)
    this.velocity.set(vx, vy, vz)
    this.speed = speed
    this.steering = steering
    this.jolt = 0
    this.wheelTurn += (speed * dt) / WHEEL_RADIUS
    this.body.setNextKinematicTranslation(this.position)
    this.body.setNextKinematicRotation(this.rotation)
  }

  update(dt: number, controls: Controls | null) {
    this.previousPosition.copy(this.position)
    this.previousRotation.copy(this.rotation)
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
    const braking = throttle * this.speed < -0.5
    const limit = throttle > 0 ? TOP_SPEED : REVERSE_SPEED
    const push = braking ? 0 : throttle * ENGINE_FORCE * clamp((1 - Math.abs(this.speed) / limit) * 3, 0, 1)
    const brake = braking ? BRAKE * Math.abs(throttle) : throttle === 0 ? ROLLING_BRAKE : 0
    // Sharp turns at speed would roll it over.
    const angle = steer * STEER_ANGLE / (1 + Math.abs(this.speed) * 0.14)
    this.steering += clamp(angle - this.steering, -STEER_RATE * dt, STEER_RATE * dt)
    for (let i = 0; i < 4; i++) {
      const front = i < 2
      this.car.setWheelSteering(i, front ? this.steering : 0)
      this.car.setWheelEngineForce(i, push)
      this.car.setWheelBrake(i, handbrake && (!front || parked) ? HANDBRAKE : brake)
      // The back slides when the handbrake holds it.
      this.car.setWheelSideFrictionStiffness(i, handbrake && !front && !parked ? 0.35 : 0.9)
    }
    this.car.updateVehicle(dt, undefined, SOLID, (collider) => collider.shapeType() !== RAPIER.ShapeType.Capsule)
    if (!parked) this.stayUpright(dt)

    const { x, y, z } = this.body.linvel()
    this.jolt = Math.hypot(x - this.velocity.x, y - this.velocity.y, z - this.velocity.z)
    this.velocity.set(x, y, z)
    this.readPose()
    this.speed = _up.set(0, 0, 1).applyQuaternion(this.rotation).dot(this.velocity)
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
    this.body.setRotation(this.rotation.setFromEuler(_euler.set(0, yaw, 0)), true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
  }

  /** Draw it between the last two physics steps. */
  interpolate(alpha: number) {
    this.object.position.lerpVectors(this.previousPosition, this.position, alpha)
    this.object.quaternion.slerpQuaternions(this.previousRotation, this.rotation, alpha)
    this.wheels.forEach((wheel, i) => {
      const hang = this.led ? SPRING_LENGTH * 0.75 : this.car.wheelSuspensionLength(i) ?? SPRING_LENGTH
      wheel.position.y = (WHEEL_RADIUS + SPRING_LENGTH - hang) / CAR_SCALE
      wheel.rotation.set(this.led ? this.wheelTurn : this.car.wheelRotation(i) ?? 0, i < 2 ? this.steering : 0, 0)
    })
  }

  dispose() {
    this.object.removeFromParent()
    this.physics.world.removeVehicleController(this.car)
    this.physics.world.removeRigidBody(this.body)
  }
}
