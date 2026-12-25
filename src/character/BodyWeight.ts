import { Vector3 } from 'three'
import { clamp } from '../common/math'

/** Furthest (radians) the body leans into a start, a stop or a turn. */
const MAX_LEAN = 0.2
/** Change of speed (m/s²) that gives about three quarters of the full lean. */
const LEAN_ACCEL = 25
/** Furthest (m) the hips sink while the legs brake or push off. */
const BRACE_SINK = 0.07
/** Furthest (m) the hips sink on touchdown, after a jump and after a deep fall. */
const LANDING_SINK = 0.2
const HARD_LANDING_SINK = 0.4
/** Touchdown speeds (m/s) where a landing starts to count as hard, and where it is as hard as it gets. */
const HARD_LANDING_FROM = 7
const HARD_LANDING_FULL = 14
/** After a deep fall the legs push the body up again this slowly (stiffness, 1/s). */
const HARD_LANDING_RATE = 8
/** Forward bow (radians) of the body per metre that the hips sink on landing. */
const LANDING_BOW = 0.6
/** Share of the landing that shows in first person, where the camera sinks with the head. */
const FIRST_PERSON_LANDING = 0.5
/** Stiffness (1/s) and damping of the body; below 1 it rocks once before it settles. */
const SPRING_RATE = 13
const SPRING_DAMPING = 0.6
/** Slower than this (m/s) a stop needs no braking steps. */
const STOP_SPEED = 2.8
/** Braking harder than this (m/s²) is a stop, not a slow curve. */
const STOP_DECEL = 12
/** Start and length (s) of the step with the front foot, then the other one. */
const STEPS = [{ start: 0, length: 0.13 }, { start: 0.1, length: 0.2 }]
const STEP_HEIGHT = 0.07
/** Seconds to give the feet back to the clip, standing still or on the way again. */
const SETTLE_TIME = 0.22
const GO_TIME = 0.1
/** Braking less than this (m/s²) while still moving means walking on, not stopping. */
const WALK_ON_DECEL = 5
/** Furthest (m) a foot may be held from where the clip has it; beyond that the leg can't reach. */
const MAX_HOLD_DISTANCE = 0.9

/** How much faster than `depth * rate` a damped spring must be pushed to swing out by `depth`. */
const SWING_FACTOR = Math.exp((SPRING_DAMPING * Math.acos(SPRING_DAMPING)) / Math.sqrt(1 - SPRING_DAMPING ** 2))

const _change = new Vector3()

interface Foot {
  from: Vector3
  to: Vector3
  landed: boolean
}

interface Stop {
  direction: Vector3
  /** Seconds since the braking began. */
  time: number
  /** Index of the foot that steps first. */
  front: number
  feet: Foot[]
  /** Seconds to let go of the feet, once that has begun. */
  release: number | null
  /** How much the braking steps count, 1 to 0. */
  hold: number
}

/** One value that follows a target like a weight on a spring. */
class Spring {
  value = 0
  speed = 0
  /** Stiffness, 1/s. */
  rate = SPRING_RATE

  update(target: number, dt: number) {
    // Small steps keep it stable at low frame rates.
    for (let left = dt; left > 1e-6; left -= 1 / 120) {
      const step = Math.min(left, 1 / 120)
      this.speed += (this.rate ** 2 * (target - this.value) - 2 * SPRING_DAMPING * this.rate * this.speed) * step
      this.value += this.speed * step
    }
  }

  reset() {
    this.value = this.speed = 0
  }
}

/**
 * Gives a character weight on top of its clips. The body leans into starts,
 * stops and turns, the knees take up landings, and a sudden stop is caught with
 * two real steps: the feet stay where they land while the body rolls over them.
 * It only needs the velocity, so it works for other players too.
 */
export class BodyWeight {
  /** Off in first person, where the camera would rock with the head. */
  enabled = true
  private readonly leanX = new Spring()
  private readonly leanZ = new Spring()
  private readonly bracing = new Spring()
  private readonly landing = new Spring()
  private readonly velocity = new Vector3()
  private readonly accel = new Vector3()
  private readonly position = new Vector3()
  private fallSpeed = 0
  private wasGrounded = true
  private stop: Stop | null = null

  /** True while the feet catch a sudden stop, so the clip under them should be a standing one. */
  get braking() {
    return !!this.stop && this.stop.release !== GO_TIME
  }

  /** How far (m) the hips are lowered. */
  get sink() {
    if (!this.enabled) return this.landingSink * FIRST_PERSON_LANDING
    return clamp(this.bracing.value, 0, BRACE_SINK * 1.5) + this.landingSink
  }

  private get landingSink() {
    return clamp(this.landing.value, 0, HARD_LANDING_SINK)
  }

  /** Lean (radians) forward and to the right for a body that faces `yaw`. */
  lean(yaw: number) {
    if (!this.enabled) return { forward: 0, right: 0 }
    const sin = Math.sin(yaw)
    const cos = Math.cos(yaw)
    const { value: x } = this.leanX
    const { value: z } = this.leanZ
    return { forward: x * sin + z * cos + this.landingSink * LANDING_BOW, right: z * sin - x * cos }
  }

  update(position: Vector3, velocity: Vector3, grounded: boolean, crouching: boolean, dt: number) {
    if (dt <= 0) return
    // Put somewhere else, such as back at the start: the feet can't still be braking here.
    if (this.position.distanceTo(position) > MAX_HOLD_DISTANCE + 2 * velocity.length() * dt) this.stop = null
    this.position.copy(position)
    _change.copy(velocity).sub(this.velocity).setY(0).divideScalar(dt)
    this.accel.lerp(_change, 1 - Math.exp(-40 * dt))
    this.velocity.copy(velocity).setY(0)

    if (grounded && !this.wasGrounded) this.land(this.fallSpeed)
    this.fallSpeed = grounded ? 0 : Math.max(0, -velocity.y)
    this.wasGrounded = grounded

    const size = grounded ? this.accel.length() : 0
    const effort = Math.tanh(size / LEAN_ACCEL)
    const lean = size > 0.01 ? (MAX_LEAN * effort * (crouching ? 0.5 : 1)) / size : 0
    this.leanX.update(this.accel.x * lean, dt)
    this.leanZ.update(this.accel.z * lean, dt)
    this.bracing.update(crouching ? 0 : BRACE_SINK * effort, dt)
    this.landing.update(0, dt)
    this.updateStop(grounded && !crouching, dt)
  }

  reset() {
    this.leanX.reset()
    this.leanZ.reset()
    this.bracing.reset()
    this.landing.reset()
    this.velocity.set(0, 0, 0)
    this.accel.set(0, 0, 0)
    this.fallSpeed = 0
    this.wasGrounded = true
    this.stop = null
  }

  /** Let the knees take up a touchdown at `speed` (m/s). */
  private land(speed: number) {
    const hardness = clamp((speed - HARD_LANDING_FROM) / (HARD_LANDING_FULL - HARD_LANDING_FROM), 0, 1)
    const depth = Math.min(1, speed / HARD_LANDING_FROM) * LANDING_SINK + hardness * (HARD_LANDING_SINK - LANDING_SINK)
    this.landing.rate = SPRING_RATE + (HARD_LANDING_RATE - SPRING_RATE) * hardness
    // A spring at rest that is pushed this fast swings out by `depth`.
    this.landing.speed = Math.max(this.landing.speed, depth * this.landing.rate * SWING_FACTOR)
  }

  private updateStop(canStep: boolean, dt: number) {
    const speed = this.velocity.length()
    if (!canStep) {
      this.stop = null
      return
    }
    if (!this.stop) {
      const decel = speed > 0 ? -this.accel.dot(this.velocity) / speed : 0
      if (speed < STOP_SPEED || decel < STOP_DECEL) return
      this.stop = { direction: this.velocity.clone().divideScalar(speed), time: 0, front: -1, feet: [], release: null, hold: 1 }
    }
    const { stop } = this
    stop.time += dt
    const along = this.velocity.dot(stop.direction)
    const sideways = Math.sqrt(Math.max(0, speed * speed - along * along))
    const pull = this.accel.dot(stop.direction)
    // From a sprint to a walk the braking ends while the body still moves.
    const walksOn = stop.time > 0.1 && speed > 0.5 && pull > -WALK_ON_DECEL
    const goesOn = along < -0.8 || sideways > 1.2 || walksOn
    if (goesOn) stop.release = GO_TIME
    else if (stop.release === null && speed < 0.25 && stop.feet.every((foot) => foot.landed)) stop.release = SETTLE_TIME
    if (stop.release === null) return
    stop.hold -= dt / stop.release
    if (stop.hold <= 0) this.stop = null
  }

  /** Move the ankles from where the clip has them to where the braking steps put them. */
  readonly placeFeet = (ankles: Vector3[]) => {
    const { stop } = this
    if (!stop) return
    if (stop.feet.length === 0) {
      stop.feet = ankles.map((ankle) => ({ from: ankle.clone(), to: ankle.clone(), landed: false }))
      stop.front = ankles[0].dot(stop.direction) > ankles[1].dot(stop.direction) ? 0 : 1
    }
    // Where the body will come to rest if it keeps braking like this.
    const speed = this.velocity.length()
    const decel = Math.max(STOP_DECEL, -this.accel.dot(stop.direction))
    const ahead = clamp((speed * speed) / decel, 0, 0.7)
    // The body was carried off: the planted feet can't stay with it.
    if (stop.feet.some((foot, i) => foot.landed && Math.hypot(foot.to.x - ankles[i].x, foot.to.z - ankles[i].z) > MAX_HOLD_DISTANCE)) {
      this.stop = null
      return
    }
    stop.feet.forEach((foot, i) => {
      const { start, length } = STEPS[i === stop.front ? 0 : 1]
      const t = clamp((stop.time - start) / length, 0, 1)
      if (!foot.landed) foot.to.copy(ankles[i]).addScaledVector(stop.direction, ahead)
      foot.landed = t >= 1
      const eased = t * t * (3 - 2 * t)
      const x = foot.from.x + (foot.to.x - foot.from.x) * eased
      const z = foot.from.z + (foot.to.z - foot.from.z) * eased
      const y = foot.from.y + (ankles[i].y - foot.from.y) * eased + STEP_HEIGHT * Math.sin(Math.PI * t)
      const hold = clamp(stop.hold, 0, 1)
      const lift = stop.release === SETTLE_TIME ? 0.025 * Math.sin(Math.PI * hold) : 0
      const ankle = ankles[i]
      ankle.set(ankle.x + (x - ankle.x) * hold, ankle.y + (y - ankle.y) * hold + lift, ankle.z + (z - ankle.z) * hold)
    })
  }
}
