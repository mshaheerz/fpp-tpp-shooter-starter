import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3 } from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { ZONE_TEAM, type Combatant, type DamageSystem, type Team } from '../ai/DamageSystem'
import { StepTracker } from '../audio/StepTracker'
import { loadCharacterAssets, type CharacterAssets } from '../character/characterAssets'
import { getCharacterDefinition } from '../character/characterRegistry'
import { ThirdPersonCharacter } from '../character/ThirdPersonCharacter'
import { lerp, wrapAngle } from '../common/math'
import type { PhysicsSystem } from '../PhysicsSystem'
import { MAX_ARMOR, takenByVest } from '../Player'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, PLAYER_MAX_HP } from '../player/movementConstants'
import type { Scene } from '../Scene'
import type { VehiclePose } from '../vehicle/Vehicle'
import type { WeaponId } from '../weapon/WeaponData'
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

const loadedSoldiers = new Map<string, Promise<CharacterAssets>>()

function soldierAssets(id: string): Promise<CharacterAssets> {
  const definition = getCharacterDefinition(id, 'player')
  let assets = loadedSoldiers.get(definition.id)
  if (!assets) {
    assets = loadCharacterAssets(definition)
    assets.catch(() => loadedSoldiers.delete(definition.id))
    loadedSoldiers.set(definition.id, assets)
  }
  return assets
}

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
  bodyTop = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
  /** The car they drive, where it is now. */
  car: [id: number, pose: VehiclePose] | null = null

  readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  private readonly character: ThirdPersonCharacter
  private readonly weapons = new WeaponRenderer()
  private weapon: WeaponId | null = null
  private readonly poses = new Timeline<PersonPose>(DELAY)
  private readonly steps = new StepTracker()
  private pose: PersonPose | null = null
  private pitch = 0

  constructor(private deps: RemotePlayerDeps, readonly playerId: number, readonly name: string, private soldier: string, public team: Team) {
    this.id = `p${playerId}`
    const { physics, scene, damage } = deps
    const { body, collider } = physics.createCapsule({ x: 0, y: -50 - playerId * 3, z: 0 }, CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS)
    body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    // Bullets hit it, but nothing bumps into it: it can't be pushed out of the way.
    collider.setSolverGroups(0)
    collider.setEnabled(false)
    this.body = body
    this.collider = collider
    this.position.copy(body.translation() as Vector3)
    this.character = new ThirdPersonCharacter(physics)
    this.character.object.visible = false
    scene.add(this.character.object)
    damage.register(this)
    damage.registerCollider(collider.handle, this)
  }

  async load() {
    try {
      const assets = await soldierAssets(this.soldier)
      await this.character.load(getCharacterDefinition(this.soldier, 'player'), { ...assets, baseRoot: cloneSkeleton(assets.baseRoot) })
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

  takeDamage(amount: number, fromTeam: Team): boolean {
    if (!this.alive || amount <= 0) return false
    if (fromTeam !== ZONE_TEAM) amount -= this.shelter?.(amount) ?? 0
    const absorbed = takenByVest(this.armor, amount, fromTeam)
    this.setHealth(Math.max(0, this.hp - (amount - absorbed)), this.armor - absorbed)
    return !this.alive
  }

  setHealth(hp: number, armor: number) {
    this.hp = hp
    this.armor = armor
    if (hp > 0 || !this.alive) return
    this.alive = false
    this.collider.setEnabled(false)
    this.character.die()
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
    this.body.setTranslation(at, true)
    this.collider.setEnabled(true)
    this.character.revive()
    this.hold(this.weapon ?? 'ak47')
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

  /** Go where they are now; call every physics step. */
  step(dt: number) {
    this.advance()
    this.body.setNextKinematicTranslation(this.position)
    const speed = Math.hypot(this.velocity.x, this.velocity.z)
    const walks = this.alive && !this.car && !this.pose?.ledge && this.has(POSE_FLAGS.grounded)
    if (this.steps.update(speed, walks, dt)) this.deps.onStep(this, speed * (this.has(POSE_FLAGS.crouching) ? 0.4 : 1))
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
    this.position.set(lerp(from.p[0], to.p[0], t), lerp(from.p[1], to.p[1], t), lerp(from.p[2], to.p[2], t))
    this.velocity.set(lerp(from.v[0], to.v[0], t), lerp(from.v[1], to.v[1], t), lerp(from.v[2], to.v[2], t))
    if (overdue > STALE) this.velocity.set(0, 0, 0)
    this.yaw = from.yaw + wrapAngle(to.yaw - from.yaw) * t
    this.pitch = lerp(from.pitch, to.pitch, t)
    const { car, b } = this.pose
    this.car = !car ? null : from.car && to.car && from.car[0] === to.car[0] ? [car[0], lerpVehicle(from.car[1], to.car[1], t)] : car
    if (Math.abs(this.bodyTop - b) > 0.005) {
      this.bodyTop = b
      this.collider.setHalfHeight(Math.max(0.05, b - CAPSULE_RADIUS))
    }
  }

  /** Move the soldier; call every frame. */
  animate(dt: number) {
    const { character, weapons, pose } = this
    this.advance()
    const shown = pose !== null && !this.car
    character.object.visible = shown
    if (!shown) return
    if (!this.alive) {
      character.updateDead(this.position, this.bodyTop, dt)
      return
    }
    if (pose.w !== this.weapon) this.hold(pose.w)
    character.animator.setArmPose(pose.ledge ? null : pose.arms)
    weapons.setVisible(!pose.ledge)
    character.update(
      this.position, this.velocity, this.has(POSE_FLAGS.grounded), this.has(POSE_FLAGS.jumping), this.yaw, dt,
      pose.ledge, this.bodyTop, this.has(POSE_FLAGS.crouching),
    )
    if (!pose.ledge) character.applySpineAim(this.pitch)
  }

  private hold(id: WeaponId) {
    this.weapon = id
    this.character.useAnimationSet(id === 'ak47' ? 'rifle' : id)
    void this.weapons.equip(id, this.character.rightHand)
  }

  dispose() {
    this.deps.damage.unregister(this)
    this.character.object.removeFromParent()
    try { this.deps.physics.world.removeRigidBody(this.body) } catch { /* already gone */ }
  }
}
