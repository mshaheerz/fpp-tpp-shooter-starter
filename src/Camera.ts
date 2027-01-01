import { PerspectiveCamera, Vector3, MathUtils, Euler } from 'three'
import type { InputManager } from './InputManager'
import { smooth, wrapAngle } from './common/math'
import { LEAN_REACH } from './player/movementConstants'
import { settings } from './settings'
import { SCOPES, type SightId, type ScopeView } from './weapon/scopes'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { PhysicsSystem } from './PhysicsSystem'

export type CameraMode = 'FPP' | 'TPP'

const PITCH_LIMIT = Math.PI / 2 - 0.01
const MOUSE_SENSITIVITY = 0.0022

// A larger near plane gives distant surfaces enough depth precision not to flicker.
export const NEAR = 0.05
export const CAMERA_FAR = 400

export const FOV_HIP = 75
export const FOV_ADS = 55
const ADS_LERP = 10 // 1/s — how fast FOV reaches the target (higher = snappier)
const ADS_SENS_MULTIPLIER = 0.5
/** Seconds to bring a scope up to the eye, and to take it down again. */
const SCOPE_RAISE = 0.28
const SCOPE_LOWER = 0.2
/** Seconds the view takes from behind the shoulder to the eye. */
const GLIDE = 0.32
/** By this share of that time it has gone forward past the shoulder. The rest is sideways to the eye, while the gun comes up. */
const AT_HEAD = 0.6
/** Things closer (m) than this in front of the eye don't turn the view on the way. */
const MIN_AIM_DISTANCE = 3
/** Mouse speed through a scope, compared with one that moves the picture as fast as without. */
const SCOPE_SENS = 0.75
/** How much further the view turns than the phone. */
const GYRO_GAIN = 2
/** How far (radians) the view tilts when the player leans out. */
const LEAN_TILT = 0.12
/** Leaning in third person, the camera is this much (m) farther out than the head, on the side of the lean. */
const LEAN_CAMERA = 0.4
const magnifiedFov = (fov: number, zoom: number) => MathUtils.radToDeg(2 * Math.atan(Math.tan(MathUtils.degToRad(fov) / 2) / zoom))
/** `value` after moving toward 1 or 0, which takes `up` or `down` seconds from end to end. */
const approach = (value: number, on: boolean, up: number, down: number, dt: number) => MathUtils.clamp(value + (on ? dt / up : -dt / down), 0, 1)

/** Room (m) the view over the shoulder needs on all sides, so that it never sees into a wall. */
const SHOULDER_ROOM = 0.12
/** It stops this far (m) short of touching a wall, or it couldn't move along it. */
const WALL_GAP = 0.02
/** After a wall beside the player ends, the view goes back out at this speed (m/s). */
const SHOULDER_RETURN = 1.2
/** With the view closer (m) than this to the middle of the head, the head would fill the picture. */
const HEAD_SIZE = 0.3

/** Behind someone lying down, the camera is this much (m) higher, to see over the body. */
const PRONE_RISE = 0.32

/** The view after dying: pulls out behind the body, then slowly circles it. */
const DEATH_VIEW_DISTANCE = 3.4
const DEATH_VIEW_PITCH = -0.5
const DEATH_VIEW_TURN_SPEED = 0.18

/** The view while watching someone else: behind them, unless the mouse turned it lately (s). */
const WATCH_PITCH = -0.2
const WATCH_PITCH_LIMIT = 1.2
const WATCH_RETURN_DELAY = 1.5

/** Seconds that the mouse is still before the view turns back along the car. */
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
  /** How far the player leans out: 1 is all the way to the right, -1 to the left. */
  lean = 0
  /** Share of lying down, 0 to 1. */
  prone = 0
  /** Lowest and highest pitch the body allows, or null for any. */
  pitchRange: [min: number, max: number] | null = null
  /** Distance behind the shoulder in TPP while aiming over it. */
  tppAimDistance = 1.5
  /** Sphere radius used by the camera back-off shapecast. */
  private tppShapecastRadius = 0.18

  /** Vertical field of view (degrees) without aiming. */
  get hipFov(): number {
    return MathUtils.lerp(settings.thirdPersonView, settings.firstPersonView, this.mode === 'FPP' ? 1 : smooth(this.glide, 0, 1))
  }

  private shakeAmount = 0
  private shakeDecay = 6

  /** True while aiming — drives FOV zoom, sensitivity, spread, movement, anim. */
  ads = false
  /** Smoothly-interpolated 0..1 ADS factor (matches actual FOV). 1 = fully zoomed. */
  adsFactor = 0
  /** The scope on the weapon in the hands. */
  scope: SightId | null = null
  /** In third person, aiming is over the shoulder until the player opens the scope. */
  scopeOpen = false
  /** The scope the player looks through right now, with the eye at the glass. */
  scoped: SightId | null = null
  /** The way to the glass and back, or null with the gun at rest. */
  scopeView: ScopeView | null = null
  /** 0 behind the shoulder, 1 at the eye, which is where scopes are used in third person, too. */
  private glide = 0
  /** How much closer (m) to the head a wall beside the player keeps the view. */
  private pulledIn = 0
  /** In third person, walls have pushed the view right up to the head. */
  private isSqueezed = false
  /** Like `adsFactor`, for aiming without a scope. */
  private ironSight = 0

  /** Seconds since death, or null while alive. */
  private deathTime: number | null = null

  /** Set while driving: what the view must not be blocked by, and the time since the mouse last moved. */
  private chase: { body: RAPIER.RigidBody; view: { distance: number; height: number }; idle: number } | null = null

  /** Direction someone else looks whom this view follows after dying. */
  watchedYaw: number | null = null
  /** How far behind them; more when they drive. */
  watchDistance = DEATH_VIEW_DISTANCE
  /** Seconds since the mouse last turned that view. */
  private watchIdle = 0

  onModeChange?: (mode: CameraMode) => void

  constructor() {
    this.three = new PerspectiveCamera(FOV_HIP, window.innerWidth / window.innerHeight, NEAR, CAMERA_FAR)
  }

  toggleMode() {
    this.mode = this.mode === 'FPP' ? 'TPP' : 'FPP'
    this.scopeOpen = false
    this.onModeChange?.(this.mode)
  }

  /** Watch a car from behind; `followChase` keeps the view on it. */
  startChase(yaw: number, body: RAPIER.RigidBody, view: { distance: number; height: number }) {
    this.chase = { body, view, idle: 0 }
    this.dropScope()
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
    this.dropScope()
  }

  /** Look at someone else, who faces `yaw`, from now on. */
  startWatching(yaw: number) {
    this.watchedYaw = this.yaw = yaw
    this.pitch = WATCH_PITCH
    this.watchIdle = WATCH_RETURN_DELAY
  }

  endDeathView() {
    this.deathTime = null
    this.watchedYaw = null
    this.pitch = 0
  }

  stopAiming() {
    this.ads = false
    this.scopeOpen = false
  }

  /** Away from the scope at once. */
  private dropScope() {
    this.stopAiming()
    this.scoped = null
    this.scopeView = null
    this.glide = 0
  }

  /** The view is at the eye because of a scope, or on its way. */
  get nearsEye(): boolean {
    return this.glide > 0
  }

  /** 0 at rest, 1 with the eye behind the gun's own sights. */
  get atSights(): number {
    return this.ironSight
  }

  /** The view is too close to the player's head to show it. */
  get isAtHead(): boolean {
    return this.mode === 'FPP' || this.glide > AT_HEAD
  }

  /** The head would be in the way of the view. */
  get hidesHead(): boolean {
    return this.isAtHead || this.isSqueezed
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
    const glideBefore = this.glide
    const progress = this.moveScope(dt)
    const zoom = this.scopeView ? SCOPES[this.scopeView.id].zoom ** smooth(progress, 0.15, 1) : 1
    const overSights = this.isOverSights
    const usesScope = !overSights && (this.glide > 0 || this.wantsScope)
    // The gun comes up once the view is at the head.
    const sightTarget = usesScope || (overSights && !this.isAtHead) ? 0 : adsTarget
    this.ironSight += (sightTarget - this.ironSight) * Math.min(1, ADS_LERP * dt)
    this.three.fov = magnifiedFov(MathUtils.lerp(MathUtils.lerp(this.hipFov, FOV_HIP, progress), FOV_ADS, this.ironSight), zoom)
    this.three.updateProjectionMatrix()
    const sensMul = settings.sensitivity * (usesScope ? MathUtils.lerp(1, SCOPE_SENS * settings.scopeSensitivity, progress) / zoom : MathUtils.lerp(1, ADS_SENS_MULTIPLIER * settings.aimSensitivity, this.ironSight))

    const md = input.readMouseDelta()
    const tilt = input.readTilt()
    if (this.deathTime !== null) {
      this.deathTime += dt
      if (this.watchedYaw !== null) {
        this.turnWatchView(md, this.watchedYaw, dt)
        this.placeWatchView(playerPos, physics, playerBody)
        return
      }
      this.placeDeathView(playerPos, this.deathTime, physics, playerBody)
      return
    }
    this.yaw -= md.x * MOUSE_SENSITIVITY * sensMul
    this.pitch -= md.y * MOUSE_SENSITIVITY * sensMul * settings.verticalSensitivity
    if (!this.chase && (settings.gyro === 'always' || (settings.gyro === 'aiming' && this.ads))) {
      const turn = GYRO_GAIN * settings.gyroSensitivity * (usesScope ? MathUtils.lerp(1, settings.gyroScopeSensitivity, progress) / zoom : 1)
      this.yaw += tilt.yaw * turn
      this.pitch += tilt.pitch * turn
    }
    this.pitch = MathUtils.clamp(this.pitch, -PITCH_LIMIT, PITCH_LIMIT)
    if (this.pitchRange) this.pitch += (MathUtils.clamp(this.pitch, ...this.pitchRange) - this.pitch) * (1 - Math.exp(-14 * dt))

    // Shake decays exponentially.
    this.shakeAmount = Math.max(0, this.shakeAmount - this.shakeDecay * this.shakeAmount * dt)
    // Magnified like everything else, it would be too much.
    const shakeX = ((Math.random() - 0.5) * this.shakeAmount) / zoom
    const shakeY = ((Math.random() - 0.5) * this.shakeAmount) / zoom

    if (this.chase) {
      this.chase.idle = md.x || md.y ? 0 : this.chase.idle + dt
      const pivot = _anchor.copy(playerPos)
      pivot.y += this.chase.view.height
      const back = _back.set(0, 0, 1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
      const free = physics.spherecast(pivot, back, this.tppShapecastRadius, this.chase.view.distance, this.chase.body)
      this.three.position.copy(pivot).addScaledVector(back, Math.max(0.5, free - 0.05))
      this.three.rotation.set(this.pitch + shakeY, this.yaw + shakeX, 0, 'YXZ')
      return
    }

    // FPP: prefer the character's head-bone world position if provided. Falls
    // back to a fixed offset above the capsule for the placeholder case.
    const eye = _v
    if (eyeAnchor) eye.copy(eyeAnchor)
    else eye.copy(playerPos).add(this.eyeOffset)

    this.three.rotation.order = 'YXZ'
    if (this.mode === 'FPP') {
      this.three.position.copy(eye)
    } else {
      this.pulledIn = Math.max(0, this.pulledIn - SHOULDER_RETURN * dt)
      if (glideBefore !== this.glide) this.keepAim(glideBefore, eye, playerPos, physics, playerBody)
      this.placeBetween(this.three.position, this.glide, eye, playerPos, physics, playerBody)
      this.isSqueezed = this.three.position.distanceTo(_anchor.copy(playerPos).add(this.eyeOffset)) < HEAD_SIZE
    }
    // Over the shoulder the picture stays level.
    const lean = this.mode === 'FPP' ? 1 : smooth(this.glide, AT_HEAD - 0.1, 1)
    this.three.rotation.set(this.pitch + shakeY, this.yaw + shakeX, -LEAN_TILT * this.lean * lean)
  }

  /** In third person, the view goes to the sights of a gun without a scope, or comes back from there. */
  get isOverSights(): boolean {
    return this.mode === 'TPP' && this.scope === null && !this.scopeView && (this.glide > 0 || (this.ads && this.scopeOpen))
  }

  private get wantsScope(): boolean {
    return this.ads && this.scope !== null && (this.mode === 'FPP' || this.scopeOpen)
  }

  /** Go on toward the scope or back, and return how far along the raising of the gun is. */
  private moveScope(dt: number): number {
    const wants = this.wantsScope
    const before = this.scopeView?.progress ?? 0
    if (this.mode === 'FPP') this.glide = wants || before > 0 ? 1 : 0
    else {
      this.glide = approach(this.glide, this.ads && this.scopeOpen, GLIDE, GLIDE, dt)
      // The view stays beside the head until the gun is down.
      if (before > 0) this.glide = Math.max(this.glide, AT_HEAD + 0.001)
    }
    const progress = approach(before, wants && this.isAtHead, SCOPE_RAISE, SCOPE_LOWER, dt)
    const id = wants ? this.scope : this.scopeView?.id
    this.scopeView = id && progress > 0 ? { id, progress } : null
    this.scoped = wants && progress === 1 && this.glide === 1 ? this.scope : null
    return progress
  }

  /** Where the camera is in third person: over the shoulder, or `glide` of the way from there to the eye. */
  private placeBetween(out: Vector3, glide: number, eye: Vector3, playerPos: Vector3, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody): Vector3 {
    if (glide === 1) return out.copy(eye)
    // The shoulder follows the capsule: the head bone bobs with the walk.
    const forward = _forward.set(0, 0, -1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
    const right = _right.copy(forward).cross(_up.set(0, 1, 0)).normalize()
    const anchor = _anchor.copy(playerPos).add(this.eyeOffset)
    if (this.prone > 0) anchor.y += physics.spherecast(anchor, _up.set(0, 1, 0), this.tppShapecastRadius, PRONE_RISE * this.prone, playerBody)
    // Each way is checked for walls: a bullet fired from inside one would hit it.
    anchor.addScaledVector(right, this.shoulderSide(anchor, right, physics, playerBody))
    const up = _up.set(0, 1, 0)
    anchor.addScaledVector(up, this.freeWay(anchor, up, this.shoulderOffset.y, physics, playerBody))

    const backDir = _back.copy(forward).multiplyScalar(-1)
    const reach = MathUtils.lerp(settings.cameraDistance, this.tppAimDistance, this.ironSight)
    const back = this.freeWay(anchor, backDir, reach, physics, playerBody)
    out.copy(anchor).addScaledVector(backDir, back * (1 - smooth(glide, 0, AT_HEAD)))
    return out.lerp(eye, smooth(glide, AT_HEAD - 0.1, 1))
  }

  /** How far to the right of the head the shoulder view is. Leaning takes it out to that side. Walls keep it closer. */
  private shoulderSide(head: Vector3, right: Vector3, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody): number {
    const wanted = MathUtils.lerp(this.shoulderOffset.x, Math.sign(this.lean) * (LEAN_REACH + LEAN_CAMERA), Math.abs(this.lean))
    const side = Math.sign(wanted)
    const distance = Math.abs(wanted)
    const free = this.freeWay(head, _side.copy(right).multiplyScalar(side), distance, physics, playerBody)
    this.pulledIn = Math.max(this.pulledIn, distance - free)
    return side * Math.max(0, distance - this.pulledIn)
  }

  /** How far the view can go from `from` before it gets to a wall, up to `distance`. */
  private freeWay(from: Vector3, direction: Vector3, distance: number, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody): number {
    const free = physics.spherecast(from, direction, SHOULDER_ROOM, distance + WALL_GAP, playerBody)
    return Math.max(0, free - WALL_GAP)
  }

  /**
   * The view goes on between the shoulder and the eye. Turn it so that what is
   * in the middle of the screen stays there.
   */
  private keepAim(glideBefore: number, eye: Vector3, playerPos: Vector3, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody) {
    const from = this.placeBetween(_from, glideBefore, eye, playerPos, physics, playerBody)
    const direction = this.getForward(_forward)
    const seen = physics.raycast(from, direction, CAMERA_FAR, playerBody)?.toi ?? CAMERA_FAR
    const aim = _aim.copy(from).addScaledVector(direction, Math.max(seen, from.distanceTo(eye) + MIN_AIM_DISTANCE))
    // Turning also moves the camera around the shoulder, so get closer in a few steps.
    for (let i = 0; i < 3; i++) {
      const to = this.placeBetween(_to, this.glide, eye, playerPos, physics, playerBody).sub(aim).negate()
      this.yaw += wrapAngle(Math.atan2(-to.x, -to.z) - this.yaw)
      this.pitch = MathUtils.clamp(Math.atan2(to.y, Math.hypot(to.x, to.z)), -PITCH_LIMIT, PITCH_LIMIT)
    }
  }

  /** The mouse looks around; once it is still, the view goes back behind them. */
  private turnWatchView(mouse: { x: number; y: number }, theirYaw: number, dt: number) {
    this.watchIdle = mouse.x || mouse.y ? 0 : this.watchIdle + dt
    if (this.watchIdle < WATCH_RETURN_DELAY) {
      const turn = MOUSE_SENSITIVITY * settings.sensitivity
      this.yaw -= mouse.x * turn
      this.pitch = MathUtils.clamp(this.pitch - mouse.y * turn, -WATCH_PITCH_LIMIT, WATCH_PITCH_LIMIT)
      return
    }
    const share = 1 - Math.exp(-6 * dt)
    this.yaw += wrapAngle(theirYaw - this.yaw) * share
    this.pitch += (WATCH_PITCH - this.pitch) * share
  }

  /** Look over the shoulder of someone still playing. */
  private placeWatchView(theirPos: Vector3, physics: PhysicsSystem, theirBody?: RAPIER.RigidBody) {
    const pivot = _anchor.copy(theirPos)
    pivot.y += 0.75
    const back = _back.set(0, 0, 1).applyEuler(_e.set(this.pitch, this.yaw, 0, 'YXZ'))
    const free = physics.spherecast(pivot, back, this.tppShapecastRadius, this.watchDistance, theirBody)
    this.three.position.copy(pivot).addScaledVector(back, Math.max(0.3, free - 0.05))
    this.three.rotation.set(this.pitch, this.yaw, 0, 'YXZ')
  }

  private placeDeathView(playerPos: Vector3, time: number, physics: PhysicsSystem, playerBody?: RAPIER.RigidBody) {
    const yaw = this.yaw + time * DEATH_VIEW_TURN_SPEED
    const pullBack = 1 - Math.exp(-3 * time)
    const pitch = MathUtils.lerp(this.pitch, DEATH_VIEW_PITCH, pullBack)
    const pivot = _anchor.copy(playerPos)
    // The centre of a lying body is already close to the ground.
    pivot.y += MathUtils.lerp(this.eyeOffset.y, MathUtils.lerp(-0.4, 0.25, this.prone), pullBack)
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
const _side = new Vector3()
const _up = new Vector3()
const _anchor = new Vector3()
const _back = new Vector3()
const _from = new Vector3()
const _to = new Vector3()
const _aim = new Vector3()
const _e = new Euler(0, 0, 0, 'YXZ')
