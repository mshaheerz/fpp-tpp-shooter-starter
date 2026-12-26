import type Jolt from 'jolt-physics'
import type { Collider, RigidBody } from './body'
import { J, LAYER, type Vec } from './jolt'
import type { World } from './world'

/** Steps of physics per second: brakes are given as the impulse of one step. */
const STEPS = 60
const WHEEL_INERTIA = 0.5
/** Largest angle a wheel can be asked to steer. */
const MAX_STEER = 1

interface WheelPlan {
  at: Vec
  length: number
  radius: number
  stiffness: number
  damping: number
  travel: number
}

/**
 * Jolt's own car, steered the way Rapier's is: with a force, a brake and an
 * angle for each wheel. Its engine and gears are left out, because the game has
 * its own idea of how cars speed up.
 */
export class Car {
  private readonly plans: WheelPlan[] = []
  private readonly wheels: Jolt.WheelWV[] = []
  private readonly forces: number[] = []
  /** Friction forward, and what share of it holds sideways. */
  private readonly slip: number[] = []
  private readonly side: number[] = []
  private constraint: Jolt.VehicleConstraint | null = null
  private listener: Jolt.VehicleConstraintStepListener | null = null
  private controller: Jolt.WheeledVehicleController | null = null
  private callbacks: Jolt.WheeledVehicleControllerCallbacksJS | null = null

  constructor(private readonly world: World, private readonly body: RigidBody) {}

  addWheel(at: Vec, _down: Vec, _axle: Vec, length: number, radius: number) {
    this.plans.push({ at, length, radius, stiffness: 30, damping: 4, travel: length })
    this.forces.push(0)
    this.slip.push(1)
    this.side.push(1)
  }

  setWheelSuspensionStiffness(i: number, stiffness: number) { this.plans[i].stiffness = stiffness }
  /** Jolt has one number for both ways; the one for springing back counts, which is the larger. */
  setWheelSuspensionCompression(_i: number, _damping: number) {}
  setWheelSuspensionRelaxation(i: number, damping: number) { this.plans[i].damping = damping }
  setWheelMaxSuspensionTravel(i: number, travel: number) { this.plans[i].travel = travel }
  setWheelMaxSuspensionForce(_i: number, _force: number) {}
  setWheelFrictionSlip(i: number, slip: number) { this.slip[i] = slip }
  setWheelSideFrictionStiffness(i: number, share: number) { this.side[i] = share }

  setWheelSteering(i: number, angle: number) {
    this.build()
    // All wheels that steer do so by the same angle.
    if (this.wheels[i].GetSettings().mMaxSteerAngle) this.controller!.SetRightInput(-angle / MAX_STEER)
  }
  setWheelEngineForce(i: number, force: number) { this.forces[i] = force }
  setWheelBrake(i: number, impulse: number) {
    this.build()
    this.wheels[i].GetSettings().mMaxBrakeTorque = impulse * STEPS * this.plans[i].radius
  }

  /** The wheels themselves are moved along with everything else, in the next step. */
  updateVehicle(dt: number, _flags?: number, _groups?: number, _accepts?: (collider: Collider) => boolean) {
    this.build()
    this.wheels.forEach((wheel, i) => {
      if (this.forces[i]) wheel.SetAngularVelocity(wheel.GetAngularVelocity() + (this.forces[i] * this.plans[i].radius * dt) / WHEEL_INERTIA)
    })
  }

  wheelSuspensionLength(i: number): number | null { return this.wheels[i]?.GetSuspensionLength() ?? null }
  wheelRotation(i: number): number | null { return this.wheels[i]?.GetRotationAngle() ?? null }

  /** Once everything about the wheels is known. */
  private build() {
    if (this.constraint) return
    const body = this.body.jolt
    if (!body) throw new Error('A car needs a body with a shape.')
    const mass = this.body.mass()
    const settings = new J.VehicleConstraintSettings()
    const front = Math.max(...this.plans.map(({ at }) => at.z))
    for (const { at, length, radius, stiffness, damping, travel } of this.plans) {
      const wheel = new J.WheelSettingsWV()
      wheel.mPosition = this.world.vec(at)
      wheel.mRadius = radius
      wheel.mWidth = radius * 0.6
      wheel.mSuspensionMinLength = Math.max(0, length - travel)
      wheel.mSuspensionMaxLength = length
      wheel.mSuspensionSpring.mMode = J.ESpringMode_StiffnessAndDamping
      // Rapier gives these for each kilogram of the car.
      wheel.mSuspensionSpring.mStiffness = stiffness * mass
      wheel.mSuspensionSpring.mDamping = damping * mass
      wheel.mInertia = WHEEL_INERTIA
      wheel.mAngularDamping = 0
      wheel.mMaxSteerAngle = at.z === front ? MAX_STEER : 0
      wheel.mMaxHandBrakeTorque = 0
      settings.mWheels.push_back(wheel)
    }
    const control = new J.WheeledVehicleControllerSettings()
    control.mEngine.mMaxTorque = 0
    settings.mController = control
    const constraint = new J.VehicleConstraint(body, settings)
    J.destroy(settings)
    constraint.AddRef()
    constraint.SetVehicleCollisionTester(new J.VehicleCollisionTesterRay(LAYER.wheel))
    // Parked cars would look for the ground under each wheel all the time.
    constraint.SetNumStepsBetweenCollisionTestInactive(0)
    this.constraint = constraint
    this.listener = new J.VehicleConstraintStepListener(constraint)
    this.controller = J.castObject(constraint.GetController(), J.WheeledVehicleController)
    this.controller.SetBrakeInput(1)
    this.plans.forEach((_, i) => this.wheels.push(J.castObject(constraint.GetWheel(i), J.WheelWV)))

    this.callbacks = new J.WheeledVehicleControllerCallbacksJS()
    this.callbacks.OnTireMaxImpulseCallback = (i, result, pressed) => {
      const most = J.wrapPointer(result, J.TireMaxImpulseCallbackResult)
      most.mLongitudinalImpulse = pressed * this.slip[i]
      most.mLateralImpulse = pressed * this.slip[i] * this.side[i]
    }
    this.callbacks.SetWheeledVehicleController(this.controller)
    this.world.system.AddConstraint(constraint)
    this.world.system.AddStepListener(this.listener)
  }

  dispose() {
    const { constraint, listener, callbacks } = this
    if (!constraint || !listener) return
    this.world.system.RemoveStepListener(listener)
    this.world.system.RemoveConstraint(constraint)
    J.destroy(listener)
    constraint.Release()
    if (callbacks) J.destroy(callbacks)
    this.constraint = this.listener = this.controller = this.callbacks = null
    this.wheels.length = 0
  }
}
