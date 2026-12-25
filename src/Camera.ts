import { PerspectiveCamera, Vector3, MathUtils, Euler } from 'three'
import type { InputManager } from './InputManager'
import { wrapAngle } from './common/math'
import { settings } from './settings'
import { SCOPES, type ScopeId } from './weapon/scopes'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { PhysicsSystem } from './PhysicsSystem'

export type CameraMode = 'FPP' | 'TPP'

const PITCH_LIMIT = Math.PI / 2 - 0.01
const MOUSE_SENSITIVITY = 0.0022

// A larger near plane gives distant surfaces enough depth precision not to flicker.
const NEAR = 0.05
const FAR = 400

const FOV_HIP = 75
const FOV_ADS = 55
const ADS_LERP = 10 // 1/s — how fast FOV reaches the target (higher = snappier)
const ADS_SENS_MULTIPLIER = 0.5
/** From this `adsFactor` on the eye is at the scope. */
const SCOPE_AT_EYE = 0.6
/** Mouse speed through a scope, compared with one that moves the picture as fast as without. */
const SCOPE_SENS = 0.75
const magnifiedFov = (zoom: number) => MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(FOV_HIP) / 2) / zoom))

/** The view after dying: pulls out behind the body, then slowly circles it. */
const DEATH_VIEW_DISTANCE = 3.4
const DEATH_VIEW_PITCH = -0.5
const DEATH_VIEW_TURN_SPEED = 0.18

/** The view while driving: behind and above the car. */
const CHASE_DISTANCE = 7.5
const CHASE_HEIGHT = 1.5
const CHASE_RETURN_DELAY = 1

/**
 * Holds the yaw/pitch state and produces a camera position+orientation each
 * frame for both FPP (eye-level) and TPP (over-the-shoulder).
 *
 *   - `getCrosshairRay()` always returns the camera-forward ray. Gameplay-relevant
 *     shooting is identical in both views.
 *   - `toggleMode()` flips the mode and fires `onModeChange` so visibility (FPP
 *     arms vs TPP character) and weapon reparenting can react.
 */
export class CameraRig {
  readonly three: PerspectiveCamera
  mode: CameraMode = 'FPP'
  yaw = 0
  pitch = 0

  /** Eye offset above the capsule center (for FPP eye position / TPP anchor). */
  readonly eyeOffset = new Vector3(0, 0.65, 0)
  /** Shoulder offset added to the eye in TPP (right + slightly up). */
  readonly shoulderOffset = new Vector3(0.45, 0.15, 0)
  /** Distance behind the shoulder in TPP. */
  tppDistance = 2.6
  /** Sphere radius used by the camera back-off shapecast. */
  private tppShapecastRadius = 0.18

  private shakeAmount = 0
  private shakeDecay = 6

  /** True while RMB is held — drives FOV zoom, sensitivity, spread, movement, anim. */
  ads = false
  /** Smoothly-interpolated 0..1 ADS factor (matches actual FOV). 1 = fully zoomed. */
  adsFactor = 0
  /** The scope on the weapon in the hands. */
  scope: ScopeId | null = null
  /** The scope the player looks through right now. In third person the view is then at the eye, too. */
  scoped: ScopeId | null = null
  /** How far looking through the scope turned the view, to turn it back after. */
  private scopeTurn = { yaw: 0, pitch: 0 }

  /** Seconds since death, or null while alive. */
  private deathTime: number | null = null

  /** Set while driving: what the view must not be blocked by, and the time since the mouse last moved. */
  private chase: { body: RAPIER.RigidBody; idle: number } | null = null

  /** Direction someone else looks whom this view follows after dying. */
  watchedYaw: number | null = null
  /** How far behind them; more when they drive. */
  watchDistance = DEATH_VIEW_DISTANCE

  onModeChange?: (mode: CameraMode) => void

  constructor() {
    this.three = new PerspectiveCamera(FOV_HIP, window.innerWidth / window.innerHeight, NEAR, FAR)
  }

  toggleMode() {
    this.mode = this.mode === 'FPP' ? 'TPP' : 'FPP'
    this.onModeChange?.(this.mode)
  }

  /** Watch a car from behind; `followChase` keeps the view on it. */
  startChase(yaw: number, body: RAPIER.RigidBody) {
    this.chase = { body, idle: 0 }
    this.ads = false
    this.yaw = yaw
    this.pitch = -0.15
  }

  endChase() {
    this.chase = null
  }

  /** Turn back to look along the car once the mouse has been still for a while. */
  followChase(yaw: number, dt: number, moving: boolean) {
    if (!this.chase || !moving || this.chase.idle < CHASE_RETURN_DELAY) return
    this.yaw += wrapAngle(yaw - this.yaw) * (1 - Math.exp(-2.5 * dt))
    this.pitch += (-0.15 - this.pitch) * (1 - Math.exp(-2.5 * dt))
  }

  startDeathView() {
    this.watchedYaw = null
    this.deathTime = 0
    this.ads = false
  }

  endDeathView() {
    this.deathTime = null
    this.watchedYaw = null
    this.pitch = 0
  }

  shake(amount: number) {
    this.shakeAmount = Math.min(0.5, this.shakeAmount + amount)
  }

  /**
   * Update yaw/pitch from mouse, then place the camera.
   *
   * @param playerPos capsule center
   * @param playerYawOut if provided, gets the camera yaw written into it so the
   *                     player movement basis matches camera orientation
   */
  update(
    input: InputManager,
    playerPos: Vector3,
    dt: number,
    physics: PhysicsSystem,
    playerBody?: RAPIER.RigidBody,
    eyeAnchor?: Vector3,
  ) {
    // Ease ADS factor toward target each frame, then derive FOV + sensitivity.
    const adsTarget = this.ads ? 1 : 0
    this.adsFactor += (adsTarget - this.adsFactor) * Math.min(1, ADS_LERP * dt)
    const wasScoped = this.scoped !== null
    this.scoped = this.ads && this.adsFactor > SCOPE_AT_EYE ? this.scope : null
    const zoom = this.scoped ? SCOPES[this.scoped].zoom : 1
    this.three.fov = this.scoped ? magnifiedFov(zoom) : MathUtils.lerp(FOV_HIP, FOV_ADS, this.adsFactor)
    this.three.updateProjectionMatrix()
    const sensMul = settings.sensitivity * (this.scoped ? SCOPE_SENS / zoom : MathUtils.lerp(1, ADS_SENS_MULTIPLIER, this.adsFactor))

    const md = input.readMouseDelta()
    if (this.deathTime !== null) {
      this.deathTime += dt
      if (this.watchedYaw !== null) {
        this.yaw += wrapAngle(this.watchedYaw - this.yaw) * (1 - Math.exp(-6 * dt))
        this.placeWatchView(playerPos, physics, playerBody)
        return
      }
      this.placeDeathView(playerPos, this.deathTime, physics, playerBody)
      return
    }
    this.yaw -= md.x * MOUSE_SENSITIVITY * sensMul
    this.pitch -= md.y * MOUSE_SENSITIVITY * sensMul
    this.pitch = MathUtils.clamp(this.pitch, -PITCH_LIMIT, PITCH_LIMIT)

    // Shake decays exponentially.
    this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * this.shakeAmount * dt)
    // Magnified like everything else, it would be too much.
    const shakeX = ((Math.random() - 0.5) * this.shakeAmount) / zoom
    const shakeY = ((Math.random() - 0.5) * this.shakeAmount) / zoom

    if (this.chase) {
      this.chase.idle = md.x || md.y ? 0 : this.chase.idle + dt
      const pivot = _anchor.copy(playerPos)
      pivot.y += CHASE_HEIGHT
      const back = _back.set(0, 0, 1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
      const free = physics.spherecast(pivot, back, this.tppShapecastRadius, CHASE_DISTANCE, this.chase.body)
      this.three.position.copy(pivot).addScaledVector(back, Math.max(0.5, free - 0.05))
      this.three.rotation.set(this.pitch + shakeY, this.yaw + shakeX, 0, 'YXZ')
      return
    }

    // FPP: prefer the character's head-bone world position if provided. Falls
    // back to a fixed offset above the capsule for the placeholder case.
    const eye = _v
    if (eyeAnchor) eye.copy(eyeAnchor)
    else eye.copy(playerPos).add(this.eyeOffset)

    if (this.mode === 'TPP' && wasScoped !== (this.scoped !== null)) this.keepAim(eye, physics, playerBody)
    if (this.mode === 'FPP' || this.scoped) {
      this.three.position.copy(eye)
      this.three.rotation.order = 'YXZ'
      this.three.rotation.set(this.pitch + shakeY, this.yaw + shakeX, 0)
      return
    }
    // For TPP keep the eye derived from capsule + offset (shoulder anchor reads
    // a stable position, not a head bone that's bobbing with the walk anim).
    eye.copy(playerPos).add(this.eyeOffset)

    // TPP: anchor at shoulder, push camera back along -forward, shapecast to avoid walls.
    const forward = _forward.set(0, 0, -1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
    const right = _right.copy(forward).cross(_up.set(0, 1, 0)).normalize()
    const anchor = _anchor.copy(eye)
      .addScaledVector(right, this.shoulderOffset.x)
      .addScaledVector(_up.set(0, 1, 0), this.shoulderOffset.y)

    // Cast from anchor backwards.
    const backDir = _back.copy(forward).multiplyScalar(-1)
    const toi = physics.spherecast(
      anchor,
      backDir,
      this.tppShapecastRadius,
      this.tppDistance,
      playerBody,
    )
    const dist = Math.max(0.4, toi - 0.05)

    this.three.position.copy(anchor).addScaledVector(backDir, dist)
    this.three.rotation.order = 'YXZ'
    this.three.rotation.set(this.pitch + shakeY, this.yaw + shakeX, 0)
  }

  /**
   * The view is about to jump between the shoulder and the eye. Turn it so that
   * what was in the middle of the screen stays there.
   */
  private keepAim(eye: Vector3, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody) {
    if (!this.scoped) {
      this.yaw -= this.scopeTurn.yaw
      this.pitch -= this.scopeTurn.pitch
      return
    }
    // The camera is still where it was in the last picture.
    const direction = this.getForward(_forward)
    const distance = physics.raycast(this.three.position, direction, FAR, playerBody)?.toi ?? FAR
    const to = _anchor.copy(this.three.position).addScaledVector(direction, distance).sub(eye)
    // Something right next to the player would turn the view too far.
    const isClose = to.length() < 3
    const yaw = isClose ? 0 : wrapAngle(Math.atan2(-to.x, -to.z) - this.yaw)
    const pitch = isClose ? 0 : Math.atan2(to.y, Math.hypot(to.x, to.z)) - this.pitch
    this.scopeTurn = { yaw, pitch }
    this.yaw += yaw
    this.pitch += pitch
  }

  /** Look over the shoulder of someone still playing. */
  private placeWatchView(theirPos: Vector3, physics: PhysicsSystem, theirBody?: RAPIER.RigidBody) {
    const pivot = _anchor.copy(theirPos)
    pivot.y += 0.75
    const back = _back.set(0, 0, 1).applyEuler(_e.set(-0.2, this.yaw, 0, 'YXZ'))
    const free = physics.spherecast(pivot, back, this.tppShapecastRadius, this.watchDistance, theirBody)
    this.three.position.copy(pivot).addScaledVector(back, Math.max(0.3, free - 0.05))
    this.three.rotation.set(-0.2, this.yaw, 0, 'YXZ')
  }

  private placeDeathView(playerPos: Vector3, time: number, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody) {
    const yaw = this.yaw + time * DEATH_VIEW_TURN_SPEED
    const pullBack = 1 - Math.exp(-3 * time)
    const pitch = MathUtils.lerp(this.pitch, DEATH_VIEW_PITCH, pullBack)
    const pivot = _anchor.copy(playerPos)
    pivot.y += MathUtils.lerp(this.eyeOffset.y, -0.4, pullBack)
    const back = _back.set(0, 0, 1).applyEuler(_e.set(pitch, yaw, 0, 'YXZ'))
    const reach = MathUtils.lerp(0.4, DEATH_VIEW_DISTANCE, pullBack)
    const free = physics.spherecast(pivot, back, this.tppShapecastRadius, reach, playerBody)
    this.three.position.copy(pivot).addScaledVector(back, Math.max(0.3, free - 0.05))
    // Looking a little lower lifts the body clear of the message below it.
    this.three.rotation.set(pitch - 0.2 * pullBack, yaw, 0, 'YXZ')
  }

  /** Camera-forward unit vector, identical across modes. */
  getForward(out = new Vector3()): Vector3 {
    return out.set(0, 0, -1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
  }

  /** Origin + direction of the gameplay raycast. Always camera-forward from camera position. */
  getCrosshairRay(): { origin: Vector3; dir: Vector3 } {
    const origin = new Vector3().copy(this.three.position)
    const dir = this.getForward()
    return { origin, dir }
  }
}

// reusable scratch
const _v = new Vector3()
const _forward = new Vector3()
const _right = new Vector3()
const _up = new Vector3()
const _anchor = new Vector3()
const _back = new Vector3()
const _e = new Euler(0, 0, 0, 'YXZ')
