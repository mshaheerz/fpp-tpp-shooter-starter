import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3, type Object3D } from 'three'
import { ZONE_TEAM, type Combatant, type DamageSystem, type Team } from '../ai/DamageSystem'
import { StepTracker } from '../audio/StepTracker'
import type { Blow } from '../character/Ragdoll'
import { getCharacterDefinition } from '../character/characterRegistry'
import { disposeSkeletons } from '../character/rigHelpers'
import { ThirdPersonCharacter, type LedgePose } from '../character/ThirdPersonCharacter'
import { lerp, wrapAngle } from '../common/math'
import type { PhysicsSystem } from '../PhysicsSystem'
import { MAX_ARMOR, takenByVest } from '../Player'
import { keepsGun } from '../player/climbMotion'
import { headShift } from '../player/lean'
import { LyingBody, type Lying } from '../player/prone'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, EYE_HEIGHT_FRACTION, PLAYER_MAX_HP, PRONE_HALF_HEIGHT } from '../player/movementConstants'
import type { Scene } from '../Scene'
import type { VehiclePose } from '../vehicle/Vehicle'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import type { TorchPose } from '../weather/TorchBeams'
import { WeaponRenderer } from '../weapon/WeaponRenderer'
import { POSE_FLAGS, type PersonPose } from './messages'
import { Timeline } from './Timeline'
import { lerpVehicle } from './lerpVehicle'

/** Seconds behind that others are shown. */
const DELAY = 0.11
/** Farther apart (m) than this, two poses aren't a movement but a new place. */
const JUMP = 8
/** Without news for this long (s) they stop. */
const STALE = 0.4
/** What bullets hit of a head that leans out from behind something (m). */
const HEAD_RADIUS = 0.17

export interface RemotePlayerDeps {
  physics: PhysicsSystem
  scene: Scene
  damage: DamageSystem
  onStep: (who: RemotePlayer, speed: number) => void
}

/** Someone who plays on another computer: their soldier, and what bullets hit. */
export class RemotePlayer implements Combatant {
  readonly id: string
  readonly isHuman = true
  readonly maxHp = PLAYER_MAX_HP
  hp = PLAYER_MAX_HP
  armor = 0
  /** False until they have loaded the map, too. */
  alive = false
  /** Set on the computer that keeps their health; see `Player.shelter`. */
  shelter?: (amount: number) => number

  readonly position = new Vector3()
  readonly velocity = new Vector3()
  yaw = 0
  private lean = 0
  readonly headShift = new Vector3()
  bodyTop = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
  /** The car they drive, where it is now. */
  car: [id: number, pose: VehiclePose] | null = null

  readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly head: RAPIER.Collider
  private readonly lyingBody: LyingBody
  private lying: Lying | null = null
  private readonly character: ThirdPersonCharacter
  private readonly weapons = new WeaponRenderer()
  private weapon: WeaponId | null = null
  private readonly poses = new Timeline<PersonPose>(DELAY)
  private readonly steps = new StepTracker()
  private pose: PersonPose | null = null
  /** What they hold on to, with the time in it blended like their place. */
  private ledge: LedgePose | undefined
  private pitch = 0
  /** They just died; the body falls once it can be seen. */
  private falls: { blow?: Blow } | null = null

  constructor(private deps: RemotePlayerDeps, readonly playerId: number, readonly name: string, private soldier: string, public team: Team) {
    this.id = `p${playerId}`
    const { physics, scene, damage } = deps
    const { body, collider } = physics.createCapsule({ x: 0, y: -50 - playerId * 3, z: 0 }, CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS)
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    // Bullets hit it, but nothing bumps into it: it can't be pushed out of the way.
    collider.setSolverGroups(0)
    collider.setEnabled(false)
    // A capsule, like all of a character. Only there while they lean out of the other one.
    this.head = physics.world.createCollider(RAPIER.ColliderDesc.capsule(0.03, HEAD_RADIUS).setSolverGroups(0), body)
    this.head.setEnabled(false)
    this.lyingBody = new LyingBody(physics, body)
    this.body = body
    this.collider = collider
    this.position.copy(body.translation() as Vector3)
    this.character = new ThirdPersonCharacter(physics)
    this.character.object.visible = false
    scene.add(this.character.object)
    damage.register(this)
    damage.registerCollider(collider.handle, this)
    damage.registerCollider(this.head.handle, this)
    damage.registerCollider(this.lyingBody.collider.handle, this)
  }

  async load() {
    try {
      await this.character.load(getCharacterDefinition(this.soldier, 'player'))
    } catch (error) {
      console.warn('[online] using placeholder humanoid for', this.name, error)
    }
    await this.weapons.preload()
    this.hold('ak47')
  }

  // ── Combatant ─────────────────────────────────────────────────────────────

  getPosition(out: Vector3): Vector3 {
    return out.copy(this.position)
  }

  headPosition(out: Vector3): Vector3 | null {
    return this.character.getHeadMiddle(out)
  }

  takeDamage(amount: number, fromTeam: Team, _source?: Combatant, blow?: Blow): boolean {
    if (!this.alive || amount <= 0) return false
    if (fromTeam !== ZONE_TEAM) amount -= this.shelter?.(amount) ?? 0
    const absorbed = takenByVest(this.armor, amount, fromTeam)
    this.setHealth(Math.max(0, this.hp - (amount - absorbed)), this.armor - absorbed, blow)
    return !this.alive
  }

  setHealth(hp: number, armor: number, blow?: Blow) {
    this.hp = hp
    this.armor = armor
    if (hp > 0 || !this.alive) return
    this.alive = false
    this.collider.setEnabled(false)
    this.head.setEnabled(false)
    this.lyingBody.place(null, 0)
    this.falls = { blow }
  }

  give(armor: number) {
    this.armor = Math.min(MAX_ARMOR, armor)
  }

  /** Start a new life. */
  spawn(at: Vector3, yaw: number, hp = PLAYER_MAX_HP, armor = 0) {
    this.poses.clear()
    this.pose = null
    this.car = null
    this.hp = hp
    this.armor = armor
    this.alive = true
    this.yaw = yaw
    this.position.copy(at)
    this.velocity.set(0, 0, 0)
    this.falls = null
    this.leanOut(0)
    this.lie(null)
    this.body.setTranslation(at, true)
    this.collider.setEnabled(true)
    this.character.revive()
    this.hold(this.weapon ?? 'ak47')
  }

  /** What is seen of them. */
  get figure(): Object3D {
    return this.character.object
  }

  /** The torch on their gun, while it is on and can be seen. */
  get torch(): TorchPose | null {
    if (!this.alive || !this.character.object.visible || !this.has(POSE_FLAGS.torch)) return null
    const { yaw, pitch } = this
    return { at: this.muzzle(new Vector3()), direction: new Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)) }
  }

  // ── What they do ──────────────────────────────────────────────────────────

  receive(at: number, pose: PersonPose) {
    this.poses.add(at, pose)
  }

  act(clip: string, speed: number) {
    this.character.animator.playArmAction(clip, speed)
  }

  muzzle(out: Vector3): Vector3 {
    return this.weapons.getMuzzleWorld(out)
  }

  /** They fired what they hold. */
  fired() {
    const bolt = this.weapon && WEAPONS[this.weapon].bolt
    if (bolt) this.weapons.workBolt(bolt.time, bolt.delay)
  }

  /** Go where they are now; call every physics step. */
  step(dt: number) {
    this.advance()
    this.body.setNextKinematicTranslation(this.position)
    const speed = Math.hypot(this.velocity.x, this.velocity.z)
    const walks = this.alive && !this.car && !this.ledge && this.has(POSE_FLAGS.grounded) && !this.has(POSE_FLAGS.sliding)
    if (this.steps.update(speed, walks && !this.lying, dt)) this.deps.onStep(this, speed * (this.has(POSE_FLAGS.crouching) ? 0.4 : 1))
  }

  private has(flag: number): boolean {
    return ((this.pose?.f ?? POSE_FLAGS.grounded) & flag) !== 0
  }

  private advance() {
    const sample = this.poses.sample()
    if (!sample) return
    const { from, to, overdue } = sample
    const jumps = Math.hypot(to.p[0] - from.p[0], to.p[1] - from.p[1], to.p[2] - from.p[2]) > JUMP
    const t = jumps ? 1 : sample.t
    // What doesn't blend changes halfway.
    this.pose = t < 0.5 ? from : to
    this.ledge = this.pose.ledge && { ...this.pose.ledge }
    if (this.ledge && from.ledge?.climb && to.ledge?.climb && !jumps && to.ledge.time > from.ledge.time) this.ledge.time = lerp(from.ledge.time, to.ledge.time, t)
    this.position.set(lerp(from.p[0], to.p[0], t), lerp(from.p[1], to.p[1], t), lerp(from.p[2], to.p[2], t))
    this.velocity.set(lerp(from.v[0], to.v[0], t), lerp(from.v[1], to.v[1], t), lerp(from.v[2], to.v[2], t))
    if (overdue > STALE) this.velocity.set(0, 0, 0)
    this.yaw = from.yaw + wrapAngle(to.yaw - from.yaw) * t
    this.pitch = lerp(from.pitch, to.pitch, t)
    this.leanOut(lerp(from.lean ?? 0, to.lean ?? 0, t))
    const { car, b } = this.pose
    this.car = !car ? null : from.car && to.car && from.car[0] === to.car[0] ? [car[0], lerpVehicle(from.car[1], to.car[1], t)] : car
    if (Math.abs(this.bodyTop - b) > 0.005) {
      this.bodyTop = b
      // Lying down, it gets thinner, too.
      const radius = Math.min(CAPSULE_RADIUS, b - PRONE_HALF_HEIGHT)
      this.collider.setRadius(radius)
      this.collider.setHalfHeight(b - radius)
    }
    const { lie } = this.pose
    this.lie(!lie ? null : from.lie && to.lie
      ? { yaw: from.lie[0] + wrapAngle(to.lie[0] - from.lie[0]) * t, slope: lerp(from.lie[1], to.lie[1], t) }
      : { yaw: lie[0], slope: lie[1] })
  }

  private lie(lying: Lying | null) {
    this.lying = lying
    this.lyingBody.place(this.alive ? lying : null, this.bodyTop)
  }

  private leanOut(lean: number) {
    this.lean = lean
    headShift(this.headShift, this.yaw, lean)
    const out = this.alive && Math.abs(lean) > 0.1
    if (out !== this.head.isEnabled()) this.head.setEnabled(out)
    if (out) this.head.setTranslationWrtParent({ x: this.headShift.x, y: this.bodyTop * EYE_HEIGHT_FRACTION, z: this.headShift.z })
  }

  /** Move the soldier; call every frame. */
  animate(dt: number) {
    const { character, weapons, pose } = this
    this.advance()
    const shown = pose !== null && !this.car
    character.object.visible = shown
    if (!shown) return
    if (!this.alive) {
      // In a car there is no body to see until they are out of it.
      if (this.falls) character.die(this.position, this.bodyTop, { velocity: this.velocity, held: weapons.getCurrentObject(), ...this.falls })
      this.falls = null
      character.updateDead(this.position, this.bodyTop, dt)
      return
    }
    if (pose.w !== this.weapon) this.hold(pose.w)
    weapons.setScope(pose.w, pose.s ?? null)
    const { ledge } = this
    const holdsGun = !ledge || (!!ledge.climb && keepsGun(ledge.climb))
    character.animator.setArmPose(ledge ? null : pose.arms)
    const throws = pose.arms?.startsWith('throw') ?? false
    weapons.setVisible(holdsGun && !throws)
    weapons.update(dt)
    character.update(
      this.position, this.velocity, this.has(POSE_FLAGS.grounded), this.has(POSE_FLAGS.jumping), this.yaw, dt,
      ledge, this.bodyTop, this.has(POSE_FLAGS.crouching), { lean: this.lean, sliding: this.has(POSE_FLAGS.sliding), lying: this.lying, aiming: this.has(POSE_FLAGS.aiming) },
    )
    if (!ledge) character.applySpineAim(this.pitch)
    if (holdsGun && !throws) character.holdWeapon(weapons.getCurrentObject(), weapons.getCurrentId())
  }

  private hold(id: WeaponId) {
    this.weapon = id
    this.character.useAnimationSet(WEAPONS[id].stance)
    void this.weapons.equip(id, this.character.rightHand)
  }

  dispose() {
    this.deps.damage.unregister(this)
    this.character.endFall()
    this.character.object.removeFromParent()
    disposeSkeletons(this.character.object)
    try { this.deps.physics.world.removeRigidBody(this.body) } catch { /* already gone */ }
  }
}
