import { clamp, lerp } from '../common/math'

/** Distance (m) between footsteps at walking and sprinting speed. */
const WALK_STEP = 0.75
const RUN_STEP = 1.75
const WALK_SPEED = 1.5
const RUN_SPEED = 5.5

/** Tells when a moving character should make a footstep sound. */
export class StepTracker {
  /** Fraction of the current step already covered. */
  private progress = 0.5

  /** Returns true on the frames a foot lands. */
  update(speed: number, onGround: boolean, dt: number): boolean {
    if (!onGround) return false
    if (speed < 0.4) {
      this.progress = 0.5
      return false
    }
    const step = lerp(WALK_STEP, RUN_STEP, clamp((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED), 0, 1))
    this.progress += (speed * dt) / step
    if (this.progress < 1) return false
    this.progress %= 1
    return true
  }
}

/** Running is louder than walking. */
export function stepVolume(speed: number): number {
  return lerp(0.45, 1, clamp((speed - 1) / 4, 0, 1))
}
