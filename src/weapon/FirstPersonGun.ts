import { Euler, MathUtils, Matrix4, Quaternion, Vector3, type Object3D } from 'three'
import { correctView } from './corrections'
import { FIRST_PERSON_HOLDS, type FirstPersonHold } from './firstPersonHolds'
import { WEAPON_HOLDS } from './weaponHolds'
import type { WeaponId } from './WeaponData'

/** How a gun that points straight ahead lies in front of a camera, which looks along -Z. */
const LEVEL = new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(0, 0, -1), new Vector3(0, 1, 0), new Vector3(1, 0, 0)))
const DEG = Math.PI / 180

/** Running, the gun is carried lower and across the body. */
const RUN_MOVE = new Vector3(-0.02, -0.025, 0.02)
const RUN_TURN: [number, number, number] = [-14, 32, -12]
/** To change the magazine it is turned toward the left hand, which fetches another from the belt below the view. */
const RELOAD_MOVE = new Vector3(-0.02, 0.02, 0.03)
const RELOAD_TURN: [number, number, number] = [9, 6, 24]
const BELT = new Vector3(-0.16, -0.5, -0.22)
/** Just drawn, it comes up from below. */
const DRAW_MOVE = new Vector3(0.02, -0.2, 0.04)
const DRAW_TURN: [number, number, number] = [-38, 8, 0]
/** Metres walked between two steps, and how far (m) the gun swings. */
const STEP = 0.8
const SWING = 0.007
/** The gun trails behind a turning view by this many seconds of it, at most this far (radians). */
const TRAIL = 0.018
const MOST_TRAIL = 0.06
/** A shot pushes the gun back (m) and its muzzle up (radians); it returns at this rate. */
const KICK_BACK = 0.022
const KICK_UP = 0.022
const KICK_RATE = 16

const _at = new Vector3()
const _aimAt = new Vector3()
const _point = new Vector3()
const _turn = new Quaternion()
const _aimTurn = new Quaternion()
const _part = new Quaternion()
const _euler = new Euler()
const _size = new Vector3()

/** What the player does, for how the gun moves in their hands. */
export interface GunMotion {
  /** 0 at rest, 1 with the sights in front of the eye. */
  aim: number
  yaw: number
  pitch: number
  /** Metres per second over the ground, or 0 in the air. */
  speed: number
  running: boolean
  /** 0 when just drawn, 1 in the hands. */
  drawn: number
  /** 0 to 1 through a reload, or null. */
  reload: number | null
}

/** Where the arms hold the gun, in the world. */
export interface GunTarget {
  at: Vector3
  turn: Quaternion
  /** The eye itself; the shoulders are below it. */
  eye: Quaternion
  eyeAt: Vector3
  shoulders: FirstPersonHold['shoulders']
  /** Where the left wrist is while it changes the magazine, and how much (0 to 1) it is there. */
  busy: { at: Vector3; share: number }
}

/**
 * Places the gun in front of the eye in first person. The clips were made to
 * look right from outside: seen from the eye, their arms hide the gun and its
 * sights are beside the target.
 */
export class FirstPersonGun {
  readonly target: GunTarget = { at: new Vector3(), turn: new Quaternion(), eye: new Quaternion(), eyeAt: new Vector3(), shoulders: undefined, busy: { at: new Vector3(), share: 0 } }
  private walked = 0
  private swing = 0
  private run = 0
  private kick = 0
  private trail = { yaw: 0, pitch: 0 }
  private last: { yaw: number; pitch: number } | null = null

  /** A shot was fired; `strength` is 1 for a rifle. */
  shoot(strength: number) {
    this.kick = Math.min(1.6, this.kick + strength)
  }

  /** Works out `target`, or returns null for a weapon that has no place here. */
  place(id: WeaponId | null, eye: Object3D, motion: GunMotion, dt: number): GunTarget | null {
    const hold = id && FIRST_PERSON_HOLDS[id]
    if (!hold) return null
    this.move(motion, dt)
    const { aim } = motion

    placeAtRest(id, _at, _turn)
    const loose = 1 - aim
    const steady = 1 - 0.85 * aim
    addTurn(_turn, RUN_TURN, this.run * loose)
    _at.addScaledVector(RUN_MOVE, this.run * loose)
    placeAtSights(id, _aimAt, _aimTurn)
    _at.lerp(_aimAt, aim)
    _turn.slerp(_aimTurn, aim)

    const drawing = 1 - MathUtils.smoothstep(motion.drawn, 0, 1)
    addTurn(_turn, DRAW_TURN, drawing)
    _at.addScaledVector(DRAW_MOVE, drawing)
    const { reload } = motion
    const opened = reload === null ? 0 : between(reload, 0, 0.15) - between(reload, 0.8, 1)
    addTurn(_turn, RELOAD_TURN, opened)
    _at.addScaledVector(RELOAD_MOVE, opened)
    // The new magazine clicks in.
    if (reload !== null) _at.y += 0.012 * (between(reload, 0.52, 0.56) - between(reload, 0.56, 0.68))
    const swing = this.swing * steady * (1 + this.run)
    _at.x += Math.sin(this.walked * Math.PI) * SWING * swing
    _at.y -= (1 - Math.abs(Math.cos(this.walked * Math.PI))) * SWING * swing
    _at.z += KICK_BACK * this.kick * (1 - 0.5 * aim)
    _turn.premultiply(_part.setFromEuler(_euler.set(
      this.trail.pitch * steady + KICK_UP * this.kick * (1 - 0.8 * aim), this.trail.yaw * steady, 0, 'YXZ')))

    // From the grip to the middle of the gun, and from the eye to the world.
    const { target } = this
    target.shoulders = hold.shoulders
    toMiddle(id, _at, _turn)
    eye.matrixWorld.decompose(target.eyeAt, target.eye, _size)
    target.at.copy(_at).applyQuaternion(target.eye).add(target.eyeAt)
    target.turn.copy(target.eye).multiply(_turn).multiply(LEVEL)

    const { busy } = target
    busy.share = reload === null ? 0 : between(reload, 0.02, 0.16) - between(reload, 0.62, 0.8)
    if (reload !== null) {
      busy.at.set(...hold.magazine).applyQuaternion(target.turn).add(target.at)
      _point.copy(BELT).applyQuaternion(target.eye).add(target.eyeAt)
      busy.at.lerp(_point, between(reload, 0.18, 0.33) - between(reload, 0.38, 0.55))
    }
    return target
  }

  private move({ yaw, pitch, speed, running }: GunMotion, dt: number) {
    const follow = (rate: number) => 1 - Math.exp(-rate * dt)
    this.walked = (this.walked + (speed * dt) / STEP) % 2
    this.swing += (Math.min(1, speed / 4) - this.swing) * follow(8)
    this.run += (Number(running) - this.run) * follow(9)
    this.kick *= Math.exp(-KICK_RATE * dt)
    if (this.last && dt > 0) {
      const most = (angle: number) => MathUtils.clamp((-angle / dt) * TRAIL, -MOST_TRAIL, MOST_TRAIL)
      const turned = yaw - this.last.yaw
      this.trail.yaw += (most(Math.atan2(Math.sin(turned), Math.cos(turned))) - this.trail.yaw) * follow(10)
      this.trail.pitch += (most(pitch - this.last.pitch) - this.trail.pitch) * follow(10)
    }
    this.last = { yaw, pitch }
  }
}

/** Smoothly from 0 at `from` to 1 at `to`. */
const between = (x: number, from: number, to: number) => MathUtils.smoothstep(x, from, to)

/** All in the eye's space, for the middle of the right hand's grip. */
function placeAtRest(id: WeaponId, at: Vector3, turn: Quaternion) {
  const { rest } = FIRST_PERSON_HOLDS[id]!
  at.set(rest.at[0], rest.at[1], -rest.at[2])
  addTurn(turn.identity(), rest.turn, 1)
  correctView(id, 'rest', at, turn)
}

function placeAtSights(id: WeaponId, at: Vector3, turn: Quaternion) {
  const { rear, front, distance } = FIRST_PERSON_HOLDS[id]!.sights
  // Along the gun: right is +Z, ahead is +X. The line over both sights becomes the view.
  const [ahead, up, right] = [front[0] - rear[0], front[1] - rear[1], front[2] - rear[2]]
  turn.setFromEuler(_euler.set(-Math.atan2(up, ahead), Math.atan2(right, ahead), 0, 'YXZ'))
  at.set(...WEAPON_HOLDS[id]!.right.at).sub(_point.set(...rear)).applyQuaternion(LEVEL).applyQuaternion(turn)
  at.z -= distance
  correctView(id, 'aim', at, turn)
}

/** `at` goes from the grip to the middle of the gun. */
function toMiddle(id: WeaponId, at: Vector3, turn: Quaternion) {
  at.sub(_point.set(...WEAPON_HOLDS[id]!.right.at).applyQuaternion(LEVEL).applyQuaternion(turn))
}

function addTurn(turn: Quaternion, [up, left, over]: readonly [number, number, number], share: number) {
  turn.multiply(_part.setFromEuler(_euler.set(up * DEG * share, left * DEG * share, -over * DEG * share, 'YXZ')))
}
