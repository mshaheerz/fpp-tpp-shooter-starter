import { Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'

const MAX_BEND = Math.PI / 3

const _q = new Quaternion()
const _parentQ = new Quaternion()
const _axis = new Vector3()
const _localAxis = new Vector3()

/**
 * Bends and twists a character's spine on top of its animation, so the upper
 * body can aim or look somewhere the legs don't. Each frame call `restore()`
 * before the mixer updates and `apply()` after it.
 */
export class SpineAim {
  private readonly bones: Object3D[]
  /** Animated rotations from before `apply` changed them. */
  private unaimed: Quaternion[] = []

  constructor(bones: Array<Object3D | null>) {
    this.bones = [...new Set(bones)].filter((bone) => bone !== null)
  }

  /**
   * Undo last frame's aim. The mixer only writes bones whose animated value
   * changed, so on still poses the aim would otherwise add up every frame.
   */
  restore() {
    this.unaimed.forEach((rotation, i) => this.bones[i].quaternion.copy(rotation))
    this.unaimed.length = 0
  }

  /**
   * @param facing world yaw of the model
   * @param pitch radians to aim up (positive) or down
   * @param twist radians to turn the chest about the vertical axis
   * @param roll radians to tilt the chest to its left
   * @param lean radians to bend out to the right, without turning the gun off its target
   */
  apply(facing: number, pitch: number, twist: number, roll = 0, lean = 0) {
    this.unaimed = this.bones.map((bone) => bone.quaternion.clone())
    const share = 1 / this.bones.length

    // First, so that the pitch and the twist carry the leaned body along.
    if (lean !== 0) {
      _axis.set(Math.sin(facing), 0, Math.cos(facing))
      for (const bone of this.bones) this.turn(bone, _axis, lean * share)
    }

    // Both turns use fixed world axes, because each clip leans and turns the
    // bones differently. Sharing them between the bones avoids a sharp kink.
    // Turning about the character's left side by a positive angle bends down.
    _axis.set(Math.cos(facing), 0, -Math.sin(facing))
    const bend = clamp(pitch, -MAX_BEND, MAX_BEND)
    for (const bone of this.bones) this.turn(bone, _axis, -bend * share)
    if (roll !== 0) {
      _axis.set(Math.sin(facing), 0, Math.cos(facing))
      for (const bone of this.bones) this.turn(bone, _axis, -roll * share)
    }
    _axis.set(0, 1, 0)
    for (const bone of this.bones) this.turn(bone, _axis, twist * share)
  }

  /** Rotate a bone about a world axis. */
  private turn(bone: Object3D, axis: Vector3, angle: number) {
    if (!bone.parent) return
    bone.parent.getWorldQuaternion(_parentQ)
    _localAxis.copy(axis).applyQuaternion(_parentQ.invert())
    bone.quaternion.premultiply(_q.setFromAxisAngle(_localAxis, angle))
  }
}
