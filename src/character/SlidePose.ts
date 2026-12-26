import type { Vector3 } from 'three'
import { smooth } from '../common/math'

/** Seconds to get down into a slide and up again. */
const DOWN_TIME = 0.16
const UP_TIME = 0.24
/** Ankles in a slide, in metres: ahead of the body, out from its middle, and above the ground. */
const FRONT_FOOT = { ahead: 0.66, out: 0.1, up: 0.1 }
const BACK_FOOT = { ahead: -0.1, out: 0.2, up: 0.13 }
/** How far (m) the hips are lowered; the legs stop them above the ground. */
const SINK = 0.5
export const SLIDE_HIPS = 0.24
/** How far (radians) the body leans back. */
const RECLINE = 0.32

/** Puts a crouched body into a slide: down low, one leg out in front, the other folded under it. */
export class SlidePose {
  private progress = 0
  private x = 0
  private z = 0
  private facing = 0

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

  /** Move the ankles, left and right, from where the clip has them. */
  placeFeet(ankles: Vector3[], soleY: number) {
    const { share } = this
    const sin = Math.sin(this.facing)
    const cos = Math.cos(this.facing)
    ankles.forEach((ankle, i) => {
      const { ahead, out, up } = i === 1 ? FRONT_FOOT : BACK_FOOT
      const right = i === 1 ? out : -out
      ankle.x += (this.x + sin * ahead - cos * right - ankle.x) * share
      ankle.z += (this.z + cos * ahead + sin * right - ankle.z) * share
      ankle.y += (soleY + up - ankle.y) * share
    })
  }
}
