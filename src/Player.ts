import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3, Mesh, CapsuleGeometry, MeshStandardMaterial } from 'three'
import type { PhysicsSystem } from './PhysicsSystem'
import type { InputManager } from './InputManager'
import type { CameraRig } from './Camera'
import { ZONE_TEAM, type Combatant, type Team } from './ai/DamageSystem'
import type { Blow } from './character/Ragdoll'
import type { LedgePose } from './character/ThirdPersonCharacter'
import { lerp } from './common/math'
import { dlog } from './debug/log'
import { hasHeadroom, updateCrouch } from './player/crouch'
import { settings } from './settings'
import { headShift, LeanKeys, stepLean } from './player/lean'
import { LyingBody, Prone } from './player/prone'
import { Slide } from './player/slide'
import { ObstacleClimb } from './player/climb'
import { eyesAt } from './player/climbMotion'
import { PlayerMode, releaseLedge, tryGrabLedge, updateClimbing, updateHanging } from './player/ledge'
import { findGroundGap, followGround } from './player/ground'
import {
  AIR_ACCEL,
  CAPSULE_HALF_HEIGHT,
  CAPSULE_RADIUS,
  COYOTE_TIME,
  CROUCH_SPEED_SCALE,
  EYE_HEIGHT_FRACTION,
  FRICTION,
  GROUND_NORMAL_Y_MIN,
  GROUND_ACCEL,
  JUMP_BUFFER_TIME,
  JUMP_TAP_SPEED,
  JUMP_VELOCITY,
  MAX_FALL_SPEED,
  PLAYER_GRAVITY_SCALE,
  PLAYER_MAX_HP,
  PRONE_AIM_SPEED,
  PRONE_LEAN_SHARE,
  PRONE_RADIUS,
  PRONE_SPEED,
  RUN_SPEED,
  STEP_MAX_HEIGHT,
  STEP_SMOOTH_MIN_SPEED,
  STEP_SMOOTH_RATE,
  WALK_SPEED,
} from './player/movementConstants'

const _hVel = new Vector3()
const _wishDir = new Vector3()
const _temp = new Vector3()
const _ahead = new Vector3()

/** Part of the damage a vest takes. */
const ARMOR_SHARE = 0.5
export const MAX_ARMOR = 60

/** What a vest with `armor` points left takes of some damage. */
export const takenByVest = (armor: number, amount: number, fromTeam: Team) =>
  fromTeam === ZONE_TEAM ? 0 : Math.min(armor, amount * ARMOR_SHARE)

/**
 * Quake-style player movement on a Rapier capsule.
 *
 *   - Rigidbody is dynamic with locked rotations; we own velocity directly.
 *   - Movement basis comes from the camera yaw, NOT a physics rotation.
 *   - PM_Accelerate: clamp(wishspeed - currentSpeed, 0, accel*dt) projected onto wishDir.
 *   - Air control: same accel formula with no friction → strafe-jumping emerges.
 *   - On the ground, gravity is off and `followGround` sets the height, so the
 *     player stands still on slopes and walks up steps. In the air Rapier takes over.
 */
export class Player implements Combatant {
  readonly body: RAPIER.RigidBody
  readonly collider: RAPIER.Collider
  readonly position = new Vector3()
  /** `position` blended between physics steps, for the camera and character. */
  readonly renderPosition = new Vector3()
  private readonly previousPosition = new Vector3()
  readonly velocity = new Vector3()
  grounded = false
  /** In the air because of a jump, as opposed to a fall or a step down. */
  jumping = false
  private coyoteTimer = 0
  private jumpBuffer = 0
  /** On steps the body goes up and down abruptly. The reported height trails it
   *  by this much, so the camera and character glide. Negative = below the body. */
  private stepSmoothOffset = 0
  /** How far down a step the body is going in the current physics step. */
  private stepDown = 0

  // ── Combatant (health / team) ──────────────────────────────────────────────
  readonly id = 'player'
  readonly name = 'You'
  readonly isHuman = true
  team: Team = 'blue'
  maxHp = PLAYER_MAX_HP
  hp = PLAYER_MAX_HP
  alive = true
  /** Points left on the vest, which takes part of the damage. */
  armor = 0
  readonly maxArmor = MAX_ARMOR
  /** How much of some damage is taken by what the player sits in. */
  shelter?: (amount: number) => number
  /** Fired when damaged (HUD flash / damage indicator). */
  onDamaged?: (amount: number, source: Combatant | undefined, fromTeam: Team) => void
  /** Fired the frame the player dies. */
  onDeath?: (blow?: Blow) => void
  /** Fired when the player starts a new life or round. */
  onRespawn?: () => void
  /** Rapier collider handle of the capsule — registered with the DamageSystem
   *  so enemy bullets that hit it route to the player. */
  get colliderHandle(): number {
    return this.collider.handle
  }

  /** The same for the back and legs while lying down. */
  get lyingHandle(): number {
    return this.lyingBody.collider.handle
  }

  // ── Live-tunable capsule dimensions ────────────────────────────────────────
  // `standingHalfHeight`/`radius` are the player's configured standing size.
  // `currentHalfHeight` is what the collider is actually set to right now (it
  // dips toward the crouch size while crouching). All in metres.
  standingHalfHeight = CAPSULE_HALF_HEIGHT
  radius = CAPSULE_RADIUS
  currentHalfHeight = CAPSULE_HALF_HEIGHT
  /** Eye offset above capsule center as a fraction of the full half-extent. */
  eyeHeightFraction = EYE_HEIGHT_FRACTION

  // ── Crouch state ────────────────────────────────────────────────────────────
  crouching = false
  /** 0 = fully standing, 1 = fully crouched. Eased for smooth camera/visual. */
  crouchT = 0
  readonly slide = new Slide()
  readonly prone = new Prone()
  private readonly lyingBody: LyingBody

  // ── Lean ────────────────────────────────────────────────────────────────────
  /** How far the player leans out: 1 is all the way to the right, -1 to the left. */
  lean = 0
  private readonly leanKeys = new LeanKeys()
  /** Which way the player wants to lean. */
  wantedLean = 0
  /** `lean` blended between physics steps. */
  renderLean = 0
  private previousLean = 0
  /** Where the lean takes the head, seen from above. */
  readonly headShift = new Vector3()
  /** Yaw-only forward direction the player wants to travel (in world XZ). */
  readonly moveDir = new Vector3()
  /** Visible capsule mesh, swappable / hideable. */
  readonly debugMesh: Mesh

  // Ledge grab / climb state.
  mode: PlayerMode = 'normal'
  /** Outward-facing wall normal at the grabbed ledge (horizontal, length 1). */
  readonly ledgeWallNormal = new Vector3()
  /** Point on the wall face, at the height of its top. */
  readonly ledgeAnchor = new Vector3()
  readonly ledgeError = new Vector3()
  /** Yaw the character should hold while hanging (facing the wall). */
  ledgeYaw = 0
  /** Movement along the ledge this step: 1 is left, -1 is right. */
  ledgeShimmyDir: -1 | 0 | 1 = 0
  /** Seconds into the climb clip while climbing, or spent holding W on a ledge. */
  ledgeTimer = 0
  regrabCooldown = 0
  /** Getting onto, over or through something. */
  readonly climb = new ObstacleClimb()

  constructor(readonly physics: PhysicsSystem, spawn = new Vector3(0, 5, 0)) {
    const { body, collider } = physics.createCapsule(
      { x: spawn.x, y: spawn.y, z: spawn.z },
      CAPSULE_HALF_HEIGHT,
      CAPSULE_RADIUS,
    )
    this.body = body
    this.collider = collider
    this.lyingBody = new LyingBody(physics, body)
    this.position.copy(spawn)
    body.setGravityScale(PLAYER_GRAVITY_SCALE, true)

    // Visual placeholder; hidden in FPP at runtime.
    const geom = new CapsuleGeometry(CAPSULE_RADIUS, CAPSULE_HALF_HEIGHT * 2, 6, 12)
    const mat = new MeshStandardMaterial({ color: 0xcc6622, roughness: 0.7 })
    this.debugMesh = new Mesh(geom, mat)
    this.debugMesh.castShadow = true
  }

  // ── Capsule sizing API (used by the debugger + crouch) ──────────────────────

  /** Full standing height of the player in metres (top of head to feet). */
  get standingHeight(): number {
    return (this.standingHalfHeight + this.radius) * 2
  }

  /** Current full height in metres (shrinks while crouching). */
  get currentHeight(): number {
    return (this.currentHalfHeight + this.currentRadius) * 2
  }

  /** The radius now: smaller while lying down. */
  get currentRadius(): number {
    return lerp(this.radius, PRONE_RADIUS, this.prone.share)
  }

  /**
   * Set the standing (uncrouched) height in metres. The radius is preserved, so
   * `halfHeight = height/2 - radius` and is clamped so the capsule never inverts.
   * Re-applies the collider size immediately if not mid-crouch.
   */
  setStandingHeight(height: number) {
    const half = Math.max(0.05, height / 2 - this.radius)
    this.standingHalfHeight = half
    // If we're standing (not mid-crouch), the live half-height should follow
    // the new standing value immediately.
    if (this.crouchT < 0.001) this.currentHalfHeight = half
    this.applyCapsuleSize()
  }

  /** Set the capsule radius in metres (clamped to a sane minimum). */
  setRadius(radius: number) {
    this.radius = Math.max(0.1, radius)
    this.applyCapsuleSize()
  }

  /**
   * Push `currentHalfHeight` to the collider and rebuild the visual capsule so
   * the debug mesh matches the physics shape. Called whenever dimensions change.
   */
  applyCapsuleSize() {
    try {
      this.collider.setHalfHeight(this.currentHalfHeight)
      this.collider.setRadius(this.currentRadius)
    } catch {}
    // Rebuild the placeholder geometry to match (cheap; only on size change).
    const geom = new CapsuleGeometry(this.currentRadius, this.currentHalfHeight * 2, 6, 12)
    this.debugMesh.geometry.dispose()
    this.debugMesh.geometry = geom
  }

  /** Blend the last two physics steps; `alpha` is how far we are into the next one. */
  interpolate(alpha: number) {
    this.renderPosition.lerpVectors(this.previousPosition, this.position, alpha)
    this.renderLean = this.previousLean + (this.lean - this.previousLean) * alpha
    this.climb.interpolate(alpha)
  }

  update(dt: number, input: InputManager, camera: CameraRig) {
    this.previousPosition.copy(this.position)
    this.previousLean = this.lean
    this.ledgeShimmyDir = 0
    if (this.regrabCooldown > 0) {
      this.regrabCooldown = Math.max(0, this.regrabCooldown - dt)
    }

    if (this.climb.update(this, dt) || updateClimbing(this, dt) || updateHanging(this, input, dt)) {
      this.jumping = false
      // Pressed just before the end, Space counts for what comes next.
      this.jumpBuffer = input.wasPressedInStep('Space') ? JUMP_BUFFER_TIME : Math.max(0, this.jumpBuffer - dt)
      this.slide.stop()
      this.prone.reset()
      this.lyingBody.place(null, 0)
      this.standStraight()
      return
    }

    // NORMAL movement.
    // 1) Read current state from the physics body.
    const t = this.body.translation()
    const v = this.body.linvel()
    this.position.set(t.x, t.y, t.z)
    this.velocity.set(v.x, v.y, v.z)

    this.slide.update(input, this.velocity, this.grounded, this.coyoteTimer, dt)
    const feet = this.capsuleBottomOffset
    this.prone.update(this, input, camera.yaw, this.coyoteTimer, dt)
    if (this.prone.active) camera.yaw = this.prone.limitYaw(camera.yaw)
    // Crouch: hold Ctrl/C to lower the capsule. Standing back up requires
    // headroom — if something is directly above, stay crouched until it clears.
    updateCrouch(this, input, t, dt, feet)
    this.lyingBody.place(this.prone.share > 0.6 ? this.prone : null, this.capsuleBottomOffset)

    // 2) Ground check.
    const wasGrounded = this.grounded
    // The ground is still close on the first ticks of a jump.
    const takingOff = this.jumping && this.velocity.y > 0.5
    // Going down steps, the feet can briefly be further from the ground.
    this.grounded = !takingOff && findGroundGap(this, wasGrounded ? STEP_MAX_HEIGHT : undefined) !== null
    if (this.grounded) this.jumping = false
    this.stepSmoothOffset += this.stepDown
    this.stepDown = 0

    // Update coyote timer and jump buffer timers
    if (this.grounded) {
      this.coyoteTimer = 0
    } else {
      this.coyoteTimer += dt
    }
    if (input.wasPressedInStep('Space')) this.jumpBuffer = JUMP_BUFFER_TIME
    this.jumpBuffer = Math.max(0, this.jumpBuffer - dt)

    // 3) Build wish-direction in world space from camera yaw.
    const fwd = camera.yaw
    const sinY = Math.sin(fwd)
    const cosY = Math.cos(fwd)
    let wx = 0,
      wz = 0
    if (input.isDown('KeyW')) {
      wx -= sinY
      wz -= cosY
    }
    if (input.isDown('KeyS')) {
      wx += sinY
      wz += cosY
    }
    if (input.isDown('KeyA')) {
      wx -= cosY
      wz += sinY
    }
    if (input.isDown('KeyD')) {
      wx += cosY
      wz -= sinY
    }
    if (input.stick && !input.muted) {
      const { x, y } = input.stick
      wx = cosY * x - sinY * y
      wz = -sinY * x - cosY * y
    }
    const wLen = Math.hypot(wx, wz)
    if (wLen > 0) {
      wx /= wLen
      wz /= wLen
    }
    _wishDir.set(wx, 0, wz)
    this.moveDir.copy(_wishDir)

    const sprinting = input.isDown('ShiftLeft') || input.isDown('ShiftRight')
    // Crouching disables sprint too — you can't run while ducked.
    let wishSpeed = (sprinting && !this.crouching ? RUN_SPEED : WALK_SPEED) * (wLen > 0 ? 1 : 0)
    if (this.prone.active) wishSpeed = wLen > 0 ? (this.holdsAim(input, camera) ? PRONE_AIM_SPEED : PRONE_SPEED) : 0
    else if (this.crouching) wishSpeed *= CROUCH_SPEED_SCALE

    const canLean = this.grounded && !this.slide.active && wishSpeed < RUN_SPEED
    // Running or jumping ends it.
    if (!canLean) this.leanKeys.drop()
    const wanted = this.leanKeys.read(input, settings.leanButton, dt)
    this.wantedLean = canLean ? wanted : 0
    this.lean = stepLean(this.lean, this.wantedLean * (this.prone.active ? PRONE_LEAN_SHARE : 1), this.eyePosition, camera.yaw, this.physics, this.body, dt)
    headShift(this.headShift, camera.yaw, this.lean)

    _hVel.set(this.velocity.x, 0, this.velocity.z)

    if (this.slide.active) {
      this.slide.drive(_hVel)
    } else if (this.grounded) {
      // Friction (only when grounded).
      const speed = _hVel.length()
      if (speed > 0) {
        const drop = Math.max(speed, 1.0) * FRICTION * dt
        const newSpeed = Math.max(0, speed - drop)
        _hVel.multiplyScalar(newSpeed / speed)
      }
      this.accelerate(_hVel, _wishDir, wishSpeed, GROUND_ACCEL, dt)
      this.prone.pushForward(_hVel)
    } else {
      // Air control: weaker accel, no friction.
      this.accelerate(_hVel, _wishDir, wishSpeed, AIR_ACCEL, dt)
    }

    // Jump (consume buffer): allow within coyote window after leaving ground.
    // Crouching suppresses the jump (you must stand first), but a slide can end in one.
    const canJump = !this.crouching || (this.slide.active && hasHeadroom(this, this.body.translation()))
    if (canJump && !this.jumping && this.jumpBuffer > 0 && this.coyoteTimer <= COYOTE_TIME) {
      // In front of something to climb, Space climbs it. Going backwards or sideways along it, it is a jump.
      _ahead.set(-sinY, 0, -cosY)
      const goesAhead = wLen === 0 || _wishDir.dot(_ahead) > 0.5
      if (!this.slide.active && goesAhead && this.climb.tryStart(this, wLen > 0 ? _wishDir : _ahead)) {
        this.jumpBuffer = 0
        this.stepSmoothOffset = 0
        return
      }
      if (this.slide.active) this.slide.leap(_hVel)
      this.velocity.y = JUMP_VELOCITY
      this.grounded = false
      this.jumping = true
      this.jumpBuffer = 0
    }

    // 4) Commit horizontal velocity back to the body; let gravity handle vy.
    // Variable jump height: if player released jump early, clamp upward vel
    if (this.jumping && !input.isDown('Space')) {
      this.velocity.y = Math.min(this.velocity.y, JUMP_VELOCITY * JUMP_TAP_SPEED)
    }
    // Clamp fall speed
    if (this.velocity.y < MAX_FALL_SPEED) this.velocity.y = MAX_FALL_SPEED
    // On the ground, go up or down with it instead of leaving that to gravity,
    // which would drag the player down every slope.
    const climb = this.grounded ? followGround(this, _hVel.x * dt, _hVel.z * dt) : null
    this.body.setGravityScale(climb === null ? PLAYER_GRAVITY_SCALE : 0, true)
    if (climb === null) {
      this.body.setLinvel({ x: _hVel.x, y: this.velocity.y, z: _hVel.z }, true)
    } else {
      // Up before moving sideways, to clear the edge of a step; down while moving.
      if (climb > 0) {
        const { x, y, z } = this.body.translation()
        this.body.setTranslation({ x, y: y + climb, z }, true)
      }
      this.body.setLinvel({ x: _hVel.x, y: Math.min(0, climb) / dt, z: _hVel.z }, true)
      if (wasGrounded) this.velocity.y = 0
      this.smoothStep(climb, dt)
    }

    // Decay the step-smoothing offset toward 0. Exponential catch-up with a
    // velocity floor, so it ends.
    if (this.stepSmoothOffset !== 0) {
      const mag = Math.abs(this.stepSmoothOffset)
      const decay = Math.max(mag * STEP_SMOOTH_RATE, STEP_SMOOTH_MIN_SPEED) * dt
      if (decay >= mag) this.stepSmoothOffset = 0
      else this.stepSmoothOffset += Math.sign(-this.stepSmoothOffset) * decay
    }

    // `this.position` is the RENDERED position (body translation + visual lag).
    // Collision/ground logic reads body.translation() directly, so this Y trail
    // is cosmetic only.
    const ft = this.body.translation()
    this.position.set(ft.x, ft.y + this.stepSmoothOffset, ft.z)

    // Visual mesh follows the smoothed render position.
    this.debugMesh.position.set(ft.x, this.position.y, ft.z)

    // 5) Ledge grab detection. Only while airborne (so the player can't grab
    // a chest-high ledge while already standing on the ground), and not for a
    // brief moment after releasing a ledge (so dropping off doesn't
    // immediately re-grab). What someone jumps at can be climbed on the way up
    // already; hanging on to an edge comes once they no longer rise fast.
    if (!this.grounded && !this.prone.active && this.regrabCooldown <= 0 && !input.isDown('KeyS')) {
      const hangs = this.velocity.y <= 1.5 && tryGrabLedge(this, t, _wishDir)
      if (!hangs && _wishDir.lengthSq() > 0.01) this.climb.tryStart(this, _wishDir)
    }
  }

  /** Whether the gun is kept on a target, which leaves only the legs to crawl with. */
  private holdsAim(input: InputManager, camera: CameraRig) {
    return camera.ads || input.lmb
  }

  /** Let the reported height trail behind on steps, but not on even slopes. */
  private smoothStep(climb: number, dt: number) {
    const t = this.body.translation()
    const feet = { x: t.x, y: t.y - this.capsuleBottomOffset + 0.3, z: t.z }
    const below = this.physics.raycast(feet, { x: 0, y: -1, z: 0 }, 0.5 + STEP_MAX_HEIGHT * 2, this.body)
    const even = below && below.normal.y >= GROUND_NORMAL_Y_MIN ? below.normal : { x: 0, y: 1, z: 0 }
    const slope = (-(even.x * _hVel.x + even.z * _hVel.z) * dt) / even.y
    const step = climb - slope
    if (Math.abs(step) < 0.01) return
    if (climb > 0) this.stepSmoothOffset -= step
    else this.stepDown = -step
  }

  /** Use instead of `update()` while dead: the body only falls to the ground. */
  updateDead(dt: number) {
    this.slide.stop()
    this.lyingBody.place(null, 0)
    this.standStraight()
    this.previousPosition.copy(this.position)
    const gap = findGroundGap(this)
    const y = gap === null ? this.body.linvel().y : -Math.max(0, gap) / dt
    this.body.setGravityScale(gap === null ? PLAYER_GRAVITY_SCALE : 0, true)
    this.body.setLinvel({ x: 0, y, z: 0 }, true)
    const t = this.body.translation()
    this.position.set(t.x, t.y, t.z)
    this.velocity.set(0, y, 0)
  }

  /** PM_Accelerate-style step: only add up to (wishspeed - dotvel) along wishDir. */
  private accelerate(vel: Vector3, wishDir: Vector3, wishSpeed: number, accel: number, dt: number) {
    if (wishSpeed <= 0) return
    const currentSpeed = vel.x * wishDir.x + vel.z * wishDir.z
    const addSpeed = wishSpeed - currentSpeed
    if (addSpeed <= 0) return
    let accelSpeed = accel * dt * wishSpeed
    if (accelSpeed > addSpeed) accelSpeed = addSpeed
    vel.x += wishDir.x * accelSpeed
    vel.z += wishDir.z * accelSpeed
  }

  /**
   * World eye position, derived from the *current* capsule (so it lowers while
   * crouching). Used as the FPP camera fallback when there's no head bone.
   */
  get eyePosition(): Vector3 {
    const fullHalf = this.capsuleBottomOffset
    return _temp.copy(this.position).setY(this.position.y + fullHalf * this.eyeHeightFraction)
  }

  /** Eye offset above the capsule center, in metres (tracks crouch). */
  get eyeOffsetY(): number {
    const standing = this.capsuleBottomOffset * this.eyeHeightFraction
    const { current, renderTime } = this.climb
    return current ? eyesAt(current, renderTime, standing) : standing
  }

  get bodyTop(): number {
    return this.capsuleBottomOffset
  }

  /** How the player holds on to what they climb, or undefined on their own feet. */
  get ledgePose(): LedgePose | undefined {
    const { mode, climb } = this
    if (mode === 'crossing' && climb.current) return { mode, yaw: this.ledgeYaw, shimmy: 0, time: climb.renderTime, climb: climb.current }
    return mode === 'hanging' || mode === 'climbing' ? { mode, yaw: this.ledgeYaw, shimmy: this.ledgeShimmyDir, time: this.ledgeTimer } : undefined
  }

  /** Distance from capsule center down to the feet, in metres (tracks crouch).
   *  Used by the TPP character to keep its feet planted while ducking. */
  get capsuleBottomOffset(): number {
    return this.currentHalfHeight + this.currentRadius
  }

  // ── Debug / external control helpers ────────────────────────────────────────

  /** Snapshot of internal game-feel timers, for the debugger readout. */
  get debugState() {
    return {
      grounded: this.grounded,
      mode: this.mode,
      crouching: this.crouching,
      coyoteTimer: this.coyoteTimer,
      jumpBuffer: this.jumpBuffer,
      standingHeight: this.standingHeight,
      currentHeight: this.currentHeight,
      radius: this.radius,
      eyeHeightFraction: this.eyeHeightFraction,
    }
  }

  /** Hard teleport: set body position and zero velocity. */
  teleport(x: number, y: number, z: number) {
    this.body.setTranslation({ x, y, z }, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.position.set(x, y, z)
    this.previousPosition.copy(this.position)
    this.velocity.set(0, 0, 0)
  }

  /**
   * Set the body's linear velocity. Also writes `this.velocity` so the value
   * survives into the next `update()` (which reads body.linvel at the top).
   */
  setVelocity(x: number, y: number, z: number) {
    this.velocity.set(x, y, z)
    this.body.setLinvel({ x, y, z }, true)
  }

  /** Launch straight up at the given liftoff speed (m/s). */
  launch(vy: number) {
    const v = this.body.linvel()
    this.velocity.set(v.x, vy, v.z)
    this.body.setLinvel({ x: v.x, y: vy, z: v.z }, true)
    this.grounded = false
    this.jumping = true
  }

  /** Send the player flying. */
  toss(velocity: Vector3) {
    this.velocity.copy(velocity)
    this.body.setLinvel(velocity, true)
    this.grounded = false
  }

  // ── Combatant implementation ────────────────────────────────────────────────

  getPosition(out: Vector3): Vector3 {
    return out.copy(this.position)
  }

  takeDamage(amount: number, fromTeam: Team, source?: Combatant, blow?: Blow): boolean {
    if (!this.alive || amount <= 0) return false
    if (fromTeam !== ZONE_TEAM) amount -= this.shelter?.(amount) ?? 0
    const absorbed = takenByVest(this.armor, amount, fromTeam)
    return this.suffer(amount, Math.max(0, this.hp - (amount - absorbed)), this.armor - absorbed, fromTeam, source, blow)
  }

  /** Damage that leaves this much health and armour. Returns true if the player died. */
  suffer(amount: number, hp: number, armor: number, fromTeam: Team, source?: Combatant, blow?: Blow): boolean {
    this.armor = armor
    this.hp = hp
    this.onDamaged?.(amount, source, fromTeam)
    if (this.hp <= 0) {
      this.alive = false
      this.jumping = false
      this.climb.stop(this)
      releaseLedge(this)
      this.onDeath?.(blow)
      return true
    }
    return false
  }

  private standStraight() {
    this.lean = this.previousLean = this.renderLean = this.wantedLean = 0
    this.leanKeys.drop()
    this.headShift.set(0, 0, 0)
  }

  /** Up from lying at once, with room for it or not. */
  private standUp() {
    const feet = this.capsuleBottomOffset
    if (this.prone.share > 0) {
      this.prone.reset()
      this.crouchT = 0
      this.currentHalfHeight = this.standingHalfHeight
      this.applyCapsuleSize()
      const { x, y, z } = this.body.translation()
      this.body.setTranslation({ x, y: y + this.capsuleBottomOffset - feet, z }, true)
    }
    this.lyingBody.place(null, 0)
  }

  /** Get into a car: from now on `ride` says where the player is. */
  board() {
    this.climb.stop(this)
    releaseLedge(this)
    this.mode = 'driving'
    this.jumping = false
    this.crouching = false
    this.slide.stop()
    this.standUp()
    this.standStraight()
    this.stepSmoothOffset = 0
    this.body.setEnabled(false)
  }

  ride(seat: Vector3, velocity: Vector3) {
    this.previousPosition.copy(this.position)
    this.position.copy(seat)
    this.velocity.copy(velocity)
    this.grounded = true
  }

  /** Get out at `place`. */
  alight(place: Vector3) {
    this.mode = 'normal'
    this.body.setEnabled(true)
    this.velocity.set(0, 0, 0)
    this.placeAt(place)
  }

  /** Put the player on the map, keeping health and ammo, e.g. after falling out. */
  placeAt(pos: Vector3) {
    this.jumping = false
    this.slide.stop()
    this.standUp()
    this.standStraight()
    this.stepSmoothOffset = 0
    this.climb.stop(this)
    releaseLedge(this)
    this.teleport(pos.x, pos.y, pos.z)
  }

  /** Reset health + teleport to a spawn point for a new round. */
  respawn(pos: Vector3) {
    this.hp = this.maxHp
    this.armor = 0
    this.alive = true
    this.crouching = false
    this.crouchT = 0
    // Make sure velocity is zero
    try {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    } catch {}
    this.placeAt(pos)
    this.onRespawn?.()
    dlog(`[Player] Respawned at (${pos.x.toFixed(1)}, ${pos.y.toFixed(1)}, ${pos.z.toFixed(1)}) - HP: ${this.hp}/${this.maxHp}`)
  }
}

export const PLAYER_CAPSULE = {
  radius: CAPSULE_RADIUS,
  halfHeight: CAPSULE_HALF_HEIGHT,
}
