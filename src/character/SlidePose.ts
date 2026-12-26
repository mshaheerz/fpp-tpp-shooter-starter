import { Vector3 } from 'three'
import { smooth } from '../common/math'
import type { LegAim } from './LegIK'

/** Seconds to get down into a slide and up again. */
const DOWN_TIME = 0.16
const UP_TIME = 0.24
/**
 * The legs in a slide. The ankle, in metres: ahead of the body, out from its
 * middle, and above the ground. The knee points up, and `kneeOut` to the side
 * for each metre up. The toes point ahead, and `toesUp` for each metre ahead.
 */
const FRONT_LEG = { ahead: 0.53, out: 0.1, up: 0.11, kneeOut: 0.1, toesUp: 0.6 }
const BACK_LEG = { ahead: 0.12, out: 0.14, up: 0.1, kneeOut: 0.9, toesUp: -0.4 }
/** The left leg, then the right one, as everywhere. */
const LEGS = [BACK_LEG, FRONT_LEG]
/** How far (m) the hips are lowered; the legs stop them above the ground. */
const SINK = 0.5
export const SLIDE_HIPS = 0.19
/** How far (radians) the body leans back. */
const RECLINE = 0.45

/** Puts a crouched body into a slide: down low, one leg out in front, the other bent beside it. */
export class SlidePose {
  private progress = 0
  private x = 0
  private z = 0
  private facing = 0
  private readonly legs: LegAim[] = LEGS.map(() => ({ knee: new Vector3(), toes: new Vector3() }))

  update(sliding: boolean, position: Vector3, facing: number, dt: number) {
    this.progress = Math.max(0, Math.min(1, this.progress + (sliding ? dt / DOWN_TIME : -dt / UP_TIME)))
    this.x = position.x
    this.z = position.z
    this.facing = facing
  }

  reset() {
    this.progress = 0
  }

  private get share() {
    return smooth(this.progress, 0, 1)
  }

  get isShown() {
    return this.progress > 0
  }

  get sink() {
    return SINK * this.share
  }

  get recline() {
    return RECLINE * this.share
  }

  /** How the legs are turned; see `LegPose`. */
  get aim() {
    const sin = Math.sin(this.facing)
    const cos = Math.cos(this.facing)
    this.legs.forEach(({ knee, toes }, i) => {
      const { kneeOut, toesUp } = LEGS[i]
      const right = i === 1 ? kneeOut : -kneeOut
      knee.set(-cos * right, 1, sin * right).normalize()
      toes.set(sin, toesUp, cos).normalize()
    })
    return { legs: this.legs, share: this.share }
  }

  /** Move the ankles, left and right, from where the clip has them. */
  placeFeet(ankles: Vector3[], soleY: number) {
    const { share } = this
    const sin = Math.sin(this.facing)
    const cos = Math.cos(this.facing)
    ankles.forEach((ankle, i) => {
      const { ahead, out, up } = LEGS[i]
      const right = i === 1 ? out : -out
      ankle.x += (this.x + sin * ahead - cos * right - ankle.x) * share
      ankle.z += (this.z + cos * ahead + sin * right - ankle.z) * share
      ankle.y += (soleY + up - ankle.y) * share
    })
  }
}
