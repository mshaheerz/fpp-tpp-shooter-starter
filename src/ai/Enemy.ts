import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3, type Bone, Object3D } from 'three'
import type { TorchPose } from '../weather/TorchBeams'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { CharacterRig, CharacterPool } from './CharacterPool'
import type { Combatant, Team } from './DamageSystem'
import type { NavGrid } from './NavGrid'
import { StepTracker } from '../audio/StepTracker'
import { Ragdoll, type Blow } from '../character/Ragdoll'
import { pickGroundMove, type GroundMove } from '../character/groundMove'
import { LEG_YAW_LERP_RATE } from '../character/locomotionConstants'
import { disposeSkeletons } from '../character/rigHelpers'
import { clamp, lerp, wrapAngle } from '../common/math'
import { CROUCHED_TOP, FALL_OUT_Y, RUN_SPEED } from '../player/movementConstants'
import { findCover, hidesBody, pathLength, type CoverSpot } from './cover'
import { attachEnemyGun, type EnemyGun } from './EnemyWeapon'
import {
  ACCELERATION,
  ADVANCE_TIME,
  AIM_ERROR_BASE,
  AIM_ERROR_SETTLED,
  AIM_SETTLE_TIME,
  ALERT_VISION_RANGE,
  ATTACK_RANGE,
  BACK_OFF_RANGE,
  BURST_MAX,
  BURST_MIN,
  BURST_PAUSE_MAX,
  BURST_PAUSE_MIN,
  CHASE_SPEED,
  CLOSE_FIGHT_RANGE,
  CLOSE_SENSE_RANGE,
  CORPSE_TIME,
  COVER_RETRY_TIME,
  DODGE_ACCURACY,
  PRONE_ACCURACY,
  PRONE_VISIBILITY,
  ENEMY_DAMAGE,
  ENEMY_FULL_HALF,
  ENEMY_HALF_HEIGHT,
  ENEMY_MAX_HP,
  ENEMY_RADIUS,
  ENGAGE_RANGE,
  FIRE_INTERVAL,
  GIVE_UP_TIME,
  GOOD_AIM_RANGE,
  HIDE_MAX,
  HIDE_MIN,
  LOOK_INTERVAL,
  LOW_MAG,
  MAG_SIZE,
  NOTICE_TIME_FAR,
  NOTICE_TIME_NEAR,
  PATROL_SPEED,
  PEEKS_PER_SPOT,
  PEEK_MAX,
  PEEK_MIN,
  PERSONAL_SPACE,
  PINNED_TIME,
  RELOAD_TIME,
  REPATH_INTERVAL,
  RUN_ACCURACY,
  SEARCH_SPEED,
  STRAFE_SPEED,
  SUPPRESS_TIME,
  VISION_HALF_ANGLE,
  VISION_RANGE,
  distXZ,
  sight,
} from './enemyConstants'

/**
 * - patrol: walk between points, stopping to look around
 * - search: go to where the player was last seen or heard, and look nearby
 * - combat: the player has been spotted
 */
export type EnemyAiState = 'patrol' | 'search' | 'combat' | 'dead'

/**
 * How an enemy in combat fights:
 * - open: no cover; advance, or circle the target up close
 * - toCover: run to a place to hide
 * - hide: down behind cover, waiting or reloading
 * - peek: up from cover, shooting
 * - flank: run around the target to its side
 */
export type Tactic = 'open' | 'toCover' | 'hide' | 'peek' | 'flank'

/** Position, body yaw, velocity over the ground, `POSE_FLAGS`, and the turn and tilt of the head. */
export type EnemyPose = [x: number, y: number, z: number, yaw: number, vx: number, vz: number, flags: number, lookYaw: number, lookPitch: number]
const POSE_FLAGS = { crouching: 1, ready: 2, peeking: 4 }

/** Things the rest of the game reacts to with sound and effects. */
export interface EnemyEvents {
  onFire: (muzzle: Vector3, dir: Vector3, hit: boolean, target: Combatant, shooter: Enemy) => void
  onReload: (position: Vector3, stage: 'start' | 'end', enemy: Enemy) => void
  onStep: (position: Vector3, speed: number) => void
  onDeath: (enemy: Enemy) => void
}

export interface EnemyContext {
  nav: NavGrid
  /** Everyone this enemy would shoot. */
  foes: readonly Combatant[]
  dealDamage: (target: Combatant, dmg: number) => void
  events: EnemyEvents
  /** Called when this enemy spots someone, to warn others. */
  callOut: (enemy: Enemy, target: Combatant) => void
  /** Places teammates hide or are running to. */
  takenSpots: (enemy: Enemy) => Vector3[]
  /** Whether enough teammates keep the target busy for this one to go around. */
  mayFlank: (enemy: Enemy) => boolean
  /** Whether it is this enemy's turn to go and look for a target that hid. */
  mayAdvance: (enemy: Enemy) => boolean
  /** Where to go next instead of the usual patrol. */
  destination?: (enemy: Enemy) => Vector3 | null
  /** Where to run at once, whatever else is going on; null when safe. */
  refuge?: (enemy: Enemy) => Vector3 | null
}

const _toTarget = new Vector3()
const _eye = new Vector3()
const _muzzle = new Vector3()
const _aimDir = new Vector3()
const _point = new Vector3()
const _threat = new Vector3()
const DOWN = new Vector3(0, -1, 0)

/** Ground between these (upward part of the normal) counts as a slope to walk on. */
const SLOPE_NORMAL_Y_MIN = 0.7
const SLOPE_NORMAL_Y_MAX = 0.999
/** How far (m) below the feet a slope is still followed instead of falling. */
const SLOPE_REACH = 0.35

/** Distance (m) at which a path point counts as reached. */
const ARRIVE_DISTANCE = 0.35
/** Aim points above the target's centre, as a share of its `bodyTop`. */
const CHEST = 0.27
const HEAD = 0.71
/** Lower than this (m), from the middle to the top, a person is lying down. */
const PRONE_TOP = 0.35
/** Seconds the gun stays raised after a shot, so bursts don't lower it. */
const FIRE_POSE_TIME = FIRE_INTERVAL + 0.15
const FLINCH_TIME = 0.35
const FLINCH_ANGLE = 0.4
/** Farther than this (m) from the player, the model and its movement are rougher. */
const FULL_DETAIL_RANGE = 50
/** Closer than this (m) to the player, the feet follow slopes and steps. */
const FOOT_DETAIL_RANGE = 25
const FAR_ANIMATION_STEP = 1 / 15
/** Farther than this (m) a soldier is a few pixels in the haze and isn't drawn. */
const DRAW_RANGE = 200
/** Farther than this (m) the rifle is too small to make out. */
const GUN_DRAW_RANGE = 90
/** Farther than this (m) the small parts of a gun don't show. */
const FULL_GUN_RANGE = 12
/** Height (m) of the hips of a body on the ground. */
const LYING_HEIGHT = 0.12
/** Seconds between checks that a moving enemy is getting somewhere. */
const STUCK_CHECK_TIME = 1

/** Capsule while crouching: as high as a crouched body, with the feet where they were. */
const CROUCH_HALF_HEIGHT = CROUCHED_TOP / 2 - ENEMY_RADIUS
const CROUCH_OFFSET = CROUCHED_TOP / 2 - ENEMY_FULL_HALF
/** Longest path (m) worked out at once; farther places are walked to in stages. */
const LONGEST_PATH = 90
const STAGE = 40
/** Candidates checked for being in view, nearest first. */
const MAX_LOOKS = 3
/** What bots can't see through besides walls: smoke. */
let isHidden: (from: Vector3, to: Vector3) => boolean = () => false
export function hideFromBots(test: typeof isHidden) {
  isHidden = test
}

/** Below this health they keep their head down longer. */
const WOUNDED_HP = 35

const NAMES = ['Ash', 'Cole', 'Dax', 'Finn', 'Gray', 'Hugo', 'Ivo', 'Jett', 'Knox', 'Lars', 'Mace', 'Nico']

const randomBetween = (min: number, max: number) => min + Math.random() * (max - min)

let _enemySeq = 0

export class Enemy implements Combatant {
  readonly id: string
  readonly name: string
  team: Team
  maxHp = ENEMY_MAX_HP
  hp = ENEMY_MAX_HP
  alive = true
  /** Patrol toward the player instead of guarding a territory. */
  hunting = false

  readonly body: RAPIER.RigidBody
  private readonly collider: RAPIER.Collider
  readonly rig: CharacterRig
  readonly muzzle: Object3D
  private readonly gun: EnemyGun

  readonly position = new Vector3()
  private readonly previousPosition = new Vector3()
  /** `position` between the last two physics steps, where the model is drawn. */
  readonly renderPosition = new Vector3()
  /** Horizontal velocity the enemy wants, and the smoothed one it has. */
  private readonly wishVelocity = new Vector3()
  readonly velocity = new Vector3()
  private onSlope = false
  /** How far (m) the feet are off the slope they stand on. */
  private feetGap = 0
  /** Direction the body faces. */
  private yaw = Math.random() * Math.PI * 2
  private previousYaw = this.yaw
  /** How far the head and chest are turned from `yaw`. */
  private lookYaw = 0
  private lookPitch = 0
  private legYaw = 0
  private move: GroundMove = { state: 'idle', speed: 0, legYaw: 0 }
  private readonly steps = new StepTracker()
  /** Time since the pose was last updated. Starts at random to spread the work over frames. */
  private poseAge = Math.random() * FAR_ANIMATION_STEP
  /** Where another computer says this enemy is; null when it is simulated here. */
  private led: Vector3 | null = null
  /** What the model belongs to while it is taken out for being too far away. */
  private hiddenFrom: Object3D | null = null

  aiState: EnemyAiState = 'patrol'
  private deadTimer = 0
  /** The dead body, unless it falls by the death clip. */
  private ragdoll: Ragdoll | null = null

  private path: Vector3[] = []
  private pathIndex = 0
  private repathTimer = 0
  private stuckTimer = 0
  private readonly stuckFrom = new Vector3()
  /** Seconds left standing and looking around. */
  private pauseTimer = randomBetween(0, 2)
  private pauseClock = 0

  /** Who it fights, or is about to notice. */
  target: Combatant | null = null
  private seesTarget = false
  private lookTimer = Math.random() * LOOK_INTERVAL
  /** 0 is unaware; at 1 the enemy has recognised the player. */
  private awareness = 0
  private unseenTime = 0
  private readonly lastSeen = new Vector3()
  /** Spots still to check while searching. */
  private searchesLeft = 0

  private alertTimer = 0
  private fireCooldown = 0
  private burstShotsLeft = BURST_MIN
  private firePoseTimer = 0
  private flinchTimer = 0
  private flinchSide = 1
  private strafeTimer = 0
  private strafeDir = 0

  tactic: Tactic = 'open'
  cover: CoverSpot | null = null
  /** Seconds left in the current tactic, or in the open until looking for cover. */
  private tacticTimer = 0
  private peeksLeft = 0
  private crouching = false
  private roundsLeft = MAG_SIZE
  private reloadTimer = 0

  private readonly territoryCenter = new Vector3()
  private territoryRadius = 0
  private route: Vector3[] = []
  private routeIndex = 0

  /** Fired once when this enemy dies, whatever the cause. */
  onDeath?: (e: Enemy) => void

  constructor(
    private physics: PhysicsSystem,
    pool: CharacterPool,
    spawn: Vector3,
    team: Team = 'red',
    /** Who it is on the computer that simulates it. */
    identity?: { id: string; name: string },
  ) {
    this.name = identity?.name ?? NAMES[_enemySeq % NAMES.length]
    this.id = identity?.id ?? `enemy_${_enemySeq++}`
    this.team = team

    const created = physics.createCapsule(
      { x: spawn.x, y: spawn.y, z: spawn.z },
      ENEMY_HALF_HEIGHT,
      ENEMY_RADIUS,
    )
    this.body = created.body
    this.collider = created.collider
    this.position.copy(spawn)
    this.previousPosition.copy(spawn)
    this.renderPosition.copy(spawn)

    this.rig = pool.spawnRig()
    // Someone may be killed before the first picture, and the body falls from where the model is.
    this.rig.object.position.copy(spawn).y += this.rig.feetOffset - ENEMY_FULL_HALF
    this.gun = attachEnemyGun(this.rig.rightHand)
    this.muzzle = this.gun.muzzle
    this.territoryCenter.copy(spawn)
  }

  setTerritory(center: Vector3, radius: number) {
    this.territoryCenter.copy(center)
    this.territoryRadius = Math.max(0, radius)
  }

  /** Turn to `yaw` at once, e.g. the direction set in a map layout. */
  face(yaw: number) {
    this.yaw = this.previousYaw = this.rig.object.rotation.y = yaw
  }

  /** Walk these points in a loop instead of wandering around the territory. */
  setPatrolRoute(points: Vector3[]) {
    this.route = points
    // Enemies that share a route start at different points on it.
    this.routeIndex = Math.floor(Math.random() * points.length)
  }

  /** Direction the body faces, as a camera yaw. */
  get facing(): number { return this.yaw + Math.PI }
  get colliderHandle(): number { return this.collider.handle }
  get bodyTop(): number { return this.crouching ? CROUCHED_TOP - ENEMY_FULL_HALF : ENEMY_FULL_HALF }
  getPosition(out: Vector3): Vector3 { return out.copy(this.position) }
  headPosition(out: Vector3): Vector3 | null { return this.rig.legIK.headPosition(out) }

  // ── Damage ────────────────────────────────────────────────────────────────

  takeDamage(amount: number, _fromTeam: Team, source?: Combatant, blow?: Blow): boolean {
    if (!this.alive || amount <= 0) return false
    this.setHealth(Math.max(0, this.hp - amount), blow)
    if (!this.alive) return true
    if (source) this.underFire(source)
    return false
  }

  /** What a hit left; it flinches, or dies at 0. */
  setHealth(hp: number, blow?: Blow) {
    this.hp = hp
    if (hp <= 0) {
      this.die(blow)
      return
    }
    this.flinchTimer = FLINCH_TIME
    this.flinchSide = Math.random() < 0.5 ? -1 : 1
  }

  /** Bullets hit or pass close by: fight back, but get down first. */
  underFire(shooter: Combatant) {
    if (!this.alive || shooter.team === this.team) return
    const wasReady = this.aiState === 'combat'
    // Someone in plain view is a bigger worry than a stray shot from elsewhere.
    if (!wasReady || !this.seesTarget || !this.target?.alive) this.engage(shooter)
    if (this.tactic === 'peek') this.duck(PINNED_TIME)
    else if (this.tactic === 'hide') this.tacticTimer = Math.max(this.tacticTimer, PINNED_TIME)
    else if (this.tactic === 'flank' || this.tactic === 'open') this.tacticTimer = 0
  }

  private die(blow?: Blow) {
    if (!this.alive) return
    this.alive = false
    this.aiState = 'dead'
    this.deadTimer = 0
    this.fall(blow)
    this.wishVelocity.set(0, 0, 0)
    this.velocity.set(0, 0, 0)
    try {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      this.collider.setEnabled(false)
    } catch {}
    this.cover = null
    this.onDeath?.(this)
  }

  /** Limp to the ground; far away the death clip will do. */
  private fall(blow?: Blow) {
    const { object, animator, spineAim, legIK, handGrip, rightHand } = this.rig
    const { y } = this.body.linvel()
    this.ragdoll = this.hiddenFrom ? null : Ragdoll.start(this.physics, object, {
      velocity: this.velocity.clone().setY(this.led ? 0 : y),
      blow,
      held: rightHand.children.find((part) => part !== this.muzzle && !(part as Bone).isBone),
      undoPose: () => {
        handGrip.restore()
        spineAim.restore()
        legIK.restore()
      },
    })
    if (!this.ragdoll) animator.playDeath('death')
  }

  // ── Shown on other computers ──────────────────────────────────────────────

  get pose(): EnemyPose {
    const { x, y, z } = this.position
    const flags = (this.crouching ? POSE_FLAGS.crouching : 0)
      | (this.aiState === 'combat' && this.seesTarget ? POSE_FLAGS.ready : 0)
      | (this.tactic === 'peek' ? POSE_FLAGS.peeking : 0)
    return [x, y, z, this.yaw, this.velocity.x, this.velocity.z, flags, this.lookYaw, this.lookPitch]
  }

  /** Be where an enemy simulated on another computer is. From the first call on, nothing here moves it. */
  follow([x, y, z, yaw, vx, vz, flags, lookYaw, lookPitch]: EnemyPose) {
    if (!this.led) {
      this.led = new Vector3()
      // Bullets hit it, but nothing bumps into it: it can't be pushed out of the way.
      this.collider.setSolverGroups(0)
      this.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true)
    }
    this.led.set(x, y, z)
    if (!this.alive) return
    this.yaw = yaw
    this.velocity.set(vx, 0, vz)
    this.crouching = (flags & POSE_FLAGS.crouching) !== 0
    this.aiState = 'combat'
    this.seesTarget = (flags & POSE_FLAGS.ready) !== 0
    this.tactic = flags & POSE_FLAGS.peeking ? 'peek' : 'open'
    this.lookYaw = lookYaw
    this.lookPitch = lookPitch
  }

  /** Raise the gun for a shot. */
  showShot() {
    this.firePoseTimer = FIRE_POSE_TIME
  }

  showReload() {
    this.firePoseTimer = 0
    const { animator } = this.rig
    const clip = animator.getClip('reload_rifle')
    if (clip) animator.playArmAction('reload_rifle', clip.duration / RELOAD_TIME)
  }

  /** Whether a foot came down. */
  takesStep(dt: number): boolean {
    return this.alive && this.steps.update(Math.hypot(this.velocity.x, this.velocity.z), true, dt)
  }

  // ── Alerts ────────────────────────────────────────────────────────────────

  /** Go and check a position, e.g. after hearing a shot. */
  investigate(point: Vector3) {
    if (this.aiState !== 'patrol' && this.aiState !== 'search') return
    this.aiState = 'search'
    this.lastSeen.copy(point)
    this.searchesLeft = 3
    this.pauseTimer = 0
    this.path = []
  }

  /** Hold a position facing where a shot came from, instead of going to look. */
  guardAgainst(shooter: Combatant) {
    if (this.aiState !== 'patrol' && this.aiState !== 'search') return
    this.engage(shooter)
    this.unseenTime = SUPPRESS_TIME
  }

  private engage(target: Combatant) {
    this.target = target
    this.lastSeen.copy(target.position)
    this.unseenTime = 0
    this.awareness = 1
    if (this.aiState === 'combat') return
    this.aiState = 'combat'
    this.tactic = 'open'
    this.tacticTimer = 0
    this.repathTimer = 0
    this.pauseTimer = 0
    this.path = []
    this.alertTimer = 0
  }

  private returnToPatrol() {
    this.aiState = 'patrol'
    this.target = null
    this.leaveCover()
    this.awareness = 0
    this.path = []
    this.pauseTimer = randomBetween(1, 2.5)
    this.pauseClock = 0
  }

  // ── Senses ────────────────────────────────────────────────────────────────

  private sense(ctx: EnemyContext, dt: number) {
    if (this.target && !this.target.alive) {
      this.target = null
      this.seesTarget = false
      this.lookTimer = 0
      if (this.aiState !== 'patrol') this.returnToPatrol()
    }

    this.lookTimer -= dt
    if (this.lookTimer <= 0) {
      this.lookTimer = LOOK_INTERVAL
      const seen = this.lookForFoes(ctx.foes)
      this.seesTarget = seen !== null
      if (seen) this.target = seen
    }

    if (!this.seesTarget || !this.target) {
      this.awareness = Math.max(0, this.awareness - dt * 0.4)
      this.unseenTime += dt
      this.alertTimer = Math.max(0, this.alertTimer - dt)
      return
    }

    const distance = distXZ(this.position, this.target.position)
    this.awareness += dt / lerp(NOTICE_TIME_NEAR, NOTICE_TIME_FAR, Math.min(1, distance / (VISION_RANGE * sight)))
    if (this.awareness < 1) return
    const spotted = this.aiState !== 'combat'
    this.engage(this.target)
    this.alertTimer += dt
    if (spotted) ctx.callOut(this, this.target)
  }

  /** The foe in view to deal with: the current one, unless another is much closer. */
  private lookForFoes(foes: readonly Combatant[]): Combatant | null {
    const range = (this.aiState === 'combat' ? ALERT_VISION_RANGE : VISION_RANGE) * sight
    const priority = (foe: Combatant) => distXZ(this.position, foe.position) * (foe === this.target ? 0.5 : 1)
    const near = foes.filter((foe) => foe.alive && foe.team !== this.team && distXZ(this.position, foe.position) <= range)
    if (near.length > 1) near.sort((a, b) => priority(a) - priority(b))
    return near.slice(0, MAX_LOOKS).find((foe) => this.canSee(foe)) ?? null
  }

  private canSee(foe: Combatant): boolean {
    const { position: target } = foe
    _toTarget.subVectors(target, this.position)
    const distance = Math.hypot(_toTarget.x, _toTarget.z)
    if (isLying(foe) && this.aiState !== 'combat' && distance > VISION_RANGE * sight * PRONE_VISIBILITY) return false
    if (distance > CLOSE_SENSE_RANGE && this.aiState !== 'combat') {
      const offCentre = wrapAngle(Math.atan2(_toTarget.x, _toTarget.z) - this.yaw - this.lookYaw)
      if (Math.abs(offCentre) > VISION_HALF_ANGLE) return false
    }
    _eye.copy(this.position)
    _eye.y += this.crouching ? 0.05 : ENEMY_HALF_HEIGHT
    return [CHEST, HEAD].some((share) => !isHidden(_eye, aimPoint(_point, foe, share)) && this.isLineClear(_eye, _point))
  }

  /** True when nothing stands between `from` and the target's body around `to`. */
  private isLineClear(from: Vector3, to: Vector3): boolean {
    _aimDir.subVectors(to, from)
    const distance = _aimDir.length()
    _aimDir.normalize()
    const { seeThrough } = this.physics
    const hit = this.physics.raycast(from, _aimDir, distance, this.body, ({ handle }) => !seeThrough.has(handle))
    return !hit || hit.toi > distance - 0.5
  }

  // ── Decisions ─────────────────────────────────────────────────────────────

  think(ctx: EnemyContext, dt: number) {
    if (!this.alive) return
    this.fireCooldown -= dt
    this.firePoseTimer -= dt
    const refuge = ctx.refuge?.(this)
    if (!refuge) this.sense(ctx, dt)
    this.reload(ctx, dt)

    this.wishVelocity.set(0, 0, 0)
    if (refuge) this.runTo(ctx.nav, refuge, dt)
    else if (this.aiState === 'combat' && this.target) this.fight(ctx, this.target, dt)
    else if (this.pauseTimer > 0) this.lookAround(dt)
    else if (this.aiState === 'search') this.search(ctx.nav, dt)
    else this.patrol(ctx, dt)

    this.checkStuck(dt)
    if (this.takesStep(dt)) {
      ctx.events.onStep(this.position, Math.hypot(this.velocity.x, this.velocity.z))
    }
  }

  /** Stop and calm down, e.g. between rounds. */
  standDown(dt: number) {
    if (!this.alive) return
    this.wishVelocity.set(0, 0, 0)
    this.firePoseTimer = 0
    this.seesTarget = false
    if (this.aiState !== 'patrol') this.returnToPatrol()
    this.easeLook(0, 0, dt)
  }

  /** Step away from a teammate standing too close. */
  keepApart(other: Enemy) {
    const distance = distXZ(this.position, other.position)
    if (!this.alive || !other.alive || distance > PERSONAL_SPACE) return
    _point.subVectors(this.position, other.position).setY(0)
    if (distance > 0.01) this.wishVelocity.addScaledVector(_point, (PERSONAL_SPACE / distance - 1) * 1.2)
  }

  private lookAround(dt: number) {
    this.pauseTimer -= dt
    this.pauseClock += dt
    // Sweep to one side, then the other, holding briefly at each end.
    const sweep = clamp(Math.sin(this.pauseClock * 1.5) * 1.5, -1, 1)
    this.easeLook(sweep * 0.9, 0, dt, 3)
  }

  private patrol(ctx: EnemyContext, dt: number) {
    if (this.pathIndex >= this.path.length) {
      const destination = this.pickPatrolDestination(ctx)
      if (!destination || !this.setPathTo(ctx.nav, destination)) {
        this.pauseTimer = 1
        return
      }
    }
    // Hunters far from the player jog to catch up.
    const prey = this.hunting ? nearestFoe(this, ctx.foes) : null
    const hurrying = prey !== null && distXZ(this.position, prey.position) > 25
    if (this.followPath(hurrying || ctx.destination ? SEARCH_SPEED : PATROL_SPEED, dt)) return
    this.pauseTimer = this.hunting || ctx.destination ? randomBetween(0.5, 1.5) : randomBetween(1.5, 4)
    this.pauseClock = 0
  }

  private pickPatrolDestination({ nav, foes, destination }: EnemyContext): Vector3 | null {
    if (destination) return destination(this)
    if (this.route.length > 0) {
      this.routeIndex = (this.routeIndex + 1) % this.route.length
      return this.route[this.routeIndex]
    }
    const prey = this.hunting ? nearestFoe(this, foes) : null
    const center = prey ? prey.position : this.territoryCenter
    const radius = this.hunting ? 14 : this.territoryRadius
    if (radius <= 0) return nav.randomWalkable()
    // A few tries for a point far enough away to be worth the walk.
    let best: Vector3 | null = null
    for (let i = 0; i < 5; i++) {
      const point = pointNear(nav, center, radius)
      if (!point) continue
      if (!best || distXZ(point, this.position) > distXZ(best, this.position)) best = point
      if (distXZ(best, this.position) > radius * 0.6) break
    }
    return best ?? nav.randomWalkable()
  }

  /** Run to the last known position, then check a couple of spots around it. */
  private search(nav: NavGrid, dt: number) {
    if (this.pathIndex >= this.path.length) {
      if (this.searchesLeft <= 0) {
        this.returnToPatrol()
        return
      }
      const first = this.searchesLeft === 3
      this.searchesLeft--
      const spot = first ? this.lastSeen : pointNear(nav, this.lastSeen, 7)
      if (!spot || !this.setPathTo(nav, spot)) return
    }
    if (this.followPath(SEARCH_SPEED, dt)) return
    this.pauseTimer = randomBetween(1.2, 2.2)
    this.pauseClock = 0
  }

  /** Leave everything and run, e.g. from the edge of the safe zone. */
  private runTo(nav: NavGrid, place: Vector3, dt: number) {
    if (this.aiState !== 'patrol') this.returnToPatrol()
    this.seesTarget = false
    this.pauseTimer = 0
    if (this.pathIndex >= this.path.length && !this.setPathTo(nav, place)) return
    this.followPath(CHASE_SPEED, dt)
  }

  // ── Fighting ──────────────────────────────────────────────────────────────

  private fight(ctx: EnemyContext, target: Combatant, dt: number) {
    this.tacticTimer -= dt
    // For a moment it's obvious which way they went.
    if (this.unseenTime < 1) this.lastSeen.copy(target.position)
    if (this.tactic === 'open') this.fightInOpen(ctx, target, dt)
    else if (this.tactic === 'toCover') this.runToCover(ctx, target, dt)
    else if (this.tactic === 'hide') this.hide(ctx, target, dt)
    else if (this.tactic === 'peek') this.peek(ctx, target, dt)
    else this.flank(ctx, target, dt)
  }

  /** Look for the best way to go on: around the target, behind something, or as is. */
  private chooseTactic(ctx: EnemyContext, mayFlank = true) {
    const distance = distXZ(this.position, this.lastSeen)
    this.leaveCover()
    if (distance < CLOSE_FIGHT_RANGE && this.seesTarget) return
    if (mayFlank && ctx.mayFlank(this) && this.startFlank(ctx.nav)) return

    const search = {
      nav: ctx.nav,
      physics: this.physics,
      from: this.position,
      threat: _threat.copy(this.lastSeen).setY(this.lastSeen.y + ENEMY_HALF_HEIGHT),
      taken: ctx.takenSpots(this),
    }
    // From far away, get closer from one cover to the next.
    const isFar = distance > GOOD_AIM_RANGE * 1.4
    const spot = (isFar ? findCover({ ...search, gain: 3 }) : null) ?? findCover(search)
    if (!spot) return
    const direct = distXZ(this.position, spot.position)
    const path = ctx.nav.findPath(this.position, spot.position, direct * 1.6 + 4)
    if (!path) return
    this.cover = spot
    this.path = path
    this.pathIndex = 0
    this.tactic = 'toCover'
    this.tacticTimer = 1.5 + pathLength(this.position, path) / (CHASE_SPEED * 0.7)
    this.peeksLeft = isFar ? 1 : PEEKS_PER_SPOT
  }

  /** Back to fighting in the open, for now. */
  private leaveCover() {
    this.cover = null
    this.crouching = false
    this.tactic = 'open'
    this.tacticTimer = COVER_RETRY_TIME * randomBetween(0.7, 1.3)
    this.path = []
    this.pathIndex = 0
    this.repathTimer = 0
  }

  private fightInOpen(ctx: EnemyContext, target: Combatant, dt: number) {
    this.crouching = false
    // Someone going to look for a hidden target sees it through.
    if (this.tacticTimer <= 0 && this.unseenTime < ADVANCE_TIME) {
      this.chooseTactic(ctx)
      if (this.tactic !== 'open') return
    }
    if (!this.seesTarget) {
      this.pursue(ctx, dt)
      return
    }
    const distance = distXZ(this.position, target.position)
    if (distance > ENGAGE_RANGE) {
      this.chaseTo(ctx.nav, target.position, dt)
      this.shootOnTheMove(ctx, target, dt)
      return
    }
    this.path = []
    this.pathIndex = 0
    const toTarget = this.yawTo(target.position)
    this.circle(ctx.nav, toTarget, distance, dt)
    this.turnTo(toTarget, dt, 12)
    this.shoot(ctx, target, dt)
  }

  private runToCover(ctx: EnemyContext, target: Combatant, dt: number) {
    if (!this.cover || this.tacticTimer <= 0) {
      this.leaveCover()
      return
    }
    if (this.steerAlongPath(CHASE_SPEED)) {
      this.shootOnTheMove(ctx, target, dt)
      return
    }
    // Get out of sight first, unless already there with the target unaware.
    this.duck(randomBetween(0.3, 0.9))
  }

  private duck(seconds: number) {
    this.tactic = 'hide'
    this.tacticTimer = seconds * (this.hp < WOUNDED_HP ? 1.8 : 1)
  }

  private hide(ctx: EnemyContext, target: Combatant, dt: number) {
    const { cover } = this
    if (!cover) {
      this.leaveCover()
      return
    }
    this.crouching = true
    this.moveTo(cover.position, STRAFE_SPEED)
    this.turnTo(this.yawTo(this.lastSeen), dt, 8)
    this.easeLook(0, 0, dt)
    if (this.roundsLeft <= LOW_MAG) this.startReload(ctx)

    // The target came around: this place is no use any more.
    const distance = distXZ(this.position, this.lastSeen)
    const isInPlace = distXZ(this.position, cover.position) < 0.5
    if (this.seesTarget && isInPlace) {
      if (distance < CLOSE_FIGHT_RANGE * 1.4) {
        this.leaveCover()
        return
      }
      _threat.copy(target.position).setY(target.position.y + ENEMY_HALF_HEIGHT)
      if (!hidesBody(this.physics, cover.position, _threat)) {
        this.chooseTactic(ctx, false)
        return
      }
    }
    if (this.tacticTimer > 0 || this.reloadTimer > 0) return

    if (this.unseenTime > ADVANCE_TIME && ctx.mayAdvance(this)) {
      this.leaveCover()
      return
    }
    if (this.peeksLeft <= 0 && this.unseenTime < ADVANCE_TIME) {
      this.chooseTactic(ctx)
      return
    }
    this.peeksLeft--
    this.tactic = 'peek'
    this.tacticTimer = randomBetween(PEEK_MIN, PEEK_MAX)
    this.burstShotsLeft = Math.round(randomBetween(BURST_MIN, BURST_MAX))
    this.fireCooldown = Math.max(this.fireCooldown, 0.25)
  }

  private peek(ctx: EnemyContext, target: Combatant, dt: number) {
    const { cover } = this
    if (!cover) {
      this.leaveCover()
      return
    }
    this.crouching = false
    this.moveTo(cover.peek, STRAFE_SPEED)
    this.turnTo(this.yawTo(this.seesTarget ? target.position : this.lastSeen), dt, 10)
    if (this.seesTarget) {
      this.shoot(ctx, target, dt)
      if (distXZ(this.position, target.position) < CLOSE_FIGHT_RANGE) this.leaveCover()
    } else {
      this.easeLook(0, 0, dt)
      // Keep their head down.
      if (this.unseenTime > 0.5 && this.unseenTime < SUPPRESS_TIME && this.roundsLeft > LOW_MAG) this.tryFire(ctx, target)
    }
    if (this.tacticTimer <= 0 || this.roundsLeft <= 0) this.duck(randomBetween(HIDE_MIN, HIDE_MAX))
  }

  /** Plan a way around the target that ends at its side; false if there is none. */
  private startFlank(nav: NavGrid): boolean {
    const { lastSeen } = this
    const from = Math.atan2(this.position.x - lastSeen.x, this.position.z - lastSeen.z)
    const distance = distXZ(this.position, lastSeen)
    if (distance > 40) return false
    const around = (angle: number, radius: number) =>
      nav.nearestWalkable(_point.set(lastSeen.x + Math.sin(angle) * radius, lastSeen.y, lastSeen.z + Math.cos(angle) * radius), 4)
    const first = Math.random() < 0.5 ? 1 : -1
    for (const side of [first, -first]) {
      const middle = around(from + side * 0.8, Math.max(12, distance * 1.05))
      const end = around(from + side * randomBetween(1.4, 2), clamp(distance * 0.7, 8, 14))
      if (!middle || !end) continue
      const there = nav.findPath(this.position, middle, 50)
      const onward = there && nav.findPath(middle, end, 50)
      if (!onward) continue
      this.path = [...there, ...onward]
      this.pathIndex = 0
      this.tactic = 'flank'
      this.tacticTimer = 2 + pathLength(this.position, this.path) / (CHASE_SPEED * 0.8)
      return true
    }
    return false
  }

  private flank(ctx: EnemyContext, target: Combatant, dt: number) {
    const isClose = this.seesTarget && distXZ(this.position, target.position) < CLOSE_FIGHT_RANGE * 1.4
    if (isClose || this.tacticTimer <= 0 || !this.followPath(CHASE_SPEED, dt)) {
      // The target may have moved on without being seen from here.
      this.chooseTactic(ctx, false)
    }
  }

  private shootOnTheMove(ctx: EnemyContext, target: Combatant, dt: number) {
    const toTarget = this.yawTo(target.position)
    const moving = this.wishVelocity.lengthSq() > 0
    const heading = moving ? Math.atan2(this.wishVelocity.x, this.wishVelocity.z) : toTarget
    // Only aim while running if the way there roughly faces the target.
    const canAim = this.seesTarget && distXZ(this.position, target.position) <= ATTACK_RANGE
      && Math.abs(wrapAngle(heading - toTarget)) < 1.9
    this.turnTo(canAim ? toTarget : heading, dt, 9)
    if (canAim) this.shoot(ctx, target, dt)
    else this.easeLook(0, 0, dt)
  }

  private shoot(ctx: EnemyContext, target: Combatant, dt: number) {
    const distance = distXZ(this.position, target.position)
    const drop = this.position.y + ENEMY_HALF_HEIGHT * 0.6 - aimHeight(target, CHEST)
    this.easeLook(0, -Math.atan2(drop, Math.max(1, distance)), dt, 10)
    // Don't shoot sideways while still turning.
    if (distance <= ATTACK_RANGE && Math.abs(wrapAngle(this.yawTo(target.position) - this.yaw)) < 0.35) this.tryFire(ctx, target)
  }

  /** The target went out of sight: follow, and search if it stays hidden. */
  private pursue(ctx: EnemyContext, dt: number) {
    this.chaseTo(ctx.nav, this.lastSeen, dt)
    this.easeLook(0, 0, dt)
    if (this.wishVelocity.lengthSq() > 0) this.faceMovement(dt)
    const arrived = distXZ(this.position, this.lastSeen) < 1.2
    if ((arrived && this.unseenTime > 1.2) || this.unseenTime > GIVE_UP_TIME + ADVANCE_TIME) {
      this.aiState = 'patrol'
      this.investigate(this.lastSeen)
    }
  }

  /** Sidestep around the target at close range, with short stops to shoot. */
  private circle(nav: NavGrid, toTarget: number, distance: number, dt: number) {
    this.strafeTimer -= dt
    if (this.strafeTimer <= 0) {
      const moving = this.strafeDir !== 0
      this.strafeDir = moving && Math.random() < 0.6 ? 0 : Math.random() < 0.5 ? -1 : 1
      this.strafeTimer = this.strafeDir === 0 ? randomBetween(0.4, 1) : randomBetween(0.8, 1.8)
    }
    const back = distance < BACK_OFF_RANGE ? 1 : 0
    const sin = Math.sin(toTarget)
    const cos = Math.cos(toTarget)
    this.wishVelocity.set(cos * this.strafeDir - sin * back, 0, -sin * this.strafeDir - cos * back)
    if (this.wishVelocity.lengthSq() === 0) return
    this.wishVelocity.setLength(STRAFE_SPEED)

    if (nav.canStandAt(_point.copy(this.position).addScaledVector(this.wishVelocity, 0.6))) return
    this.wishVelocity.set(0, 0, 0)
    this.strafeDir *= -1
  }

  // ── Movement ──────────────────────────────────────────────────────────────

  private setPathTo(nav: NavGrid, destination: Vector3): boolean {
    this.path = nav.findPath(this.position, destination, LONGEST_PATH) ?? []
    this.pathIndex = 0
    if (this.path.length > 0) return true
    const distance = distXZ(this.position, destination)
    if (distance < STAGE) return false
    // Too far to plan in one go: head for a place on the way.
    _point.lerpVectors(this.position, destination, STAGE / distance)
    const stage = nav.nearestWalkable(_point, 12)
    this.path = (stage && nav.findPath(this.position, stage, LONGEST_PATH)) ?? []
    return this.path.length > 0
  }

  /** Step straight to a place nearby. */
  private moveTo(place: Vector3, speed: number) {
    const distance = distXZ(place, this.position)
    if (distance < 0.12) return
    this.wishVelocity.subVectors(place, this.position).setY(0).setLength(Math.min(speed, distance * 5))
  }

  private yawTo(place: Vector3): number {
    return Math.atan2(place.x - this.position.x, place.z - this.position.z)
  }

  /** Walk along the path facing forward; false once it ends. */
  private followPath(speed: number, dt: number): boolean {
    if (!this.steerAlongPath(speed)) return false
    this.easeLook(0, 0, dt)
    this.faceMovement(dt)
    return true
  }

  private chaseTo(nav: NavGrid, destination: Vector3, dt: number) {
    this.repathTimer -= dt
    if (this.repathTimer <= 0) {
      this.setPathTo(nav, destination)
      this.repathTimer = REPATH_INTERVAL
    }
    this.steerAlongPath(CHASE_SPEED)
  }

  private steerAlongPath(speed: number): boolean {
    while (this.pathIndex < this.path.length && distXZ(this.path[this.pathIndex], this.position) < ARRIVE_DISTANCE) {
      this.pathIndex++
    }
    if (this.pathIndex >= this.path.length) return false
    this.wishVelocity.subVectors(this.path[this.pathIndex], this.position).setY(0).setLength(speed)
    return true
  }

  /** Turn toward the walking direction, slowing down or stopping for sharp corners. */
  private faceMovement(dt: number) {
    const heading = Math.atan2(this.wishVelocity.x, this.wishVelocity.z)
    this.turnTo(heading, dt, 4)
    const off = Math.abs(wrapAngle(heading - this.yaw))
    this.wishVelocity.multiplyScalar(1 - clamp((off - 0.4) / 0.6, 0, 1))
  }

  private turnTo(targetYaw: number, dt: number, rate: number) {
    const turn = wrapAngle(targetYaw - this.yaw) * (1 - Math.exp(-rate * dt))
    this.yaw += clamp(turn, -rate * dt, rate * dt)
  }

  private easeLook(yaw: number, pitch: number, dt: number, rate = 5) {
    const t = 1 - Math.exp(-rate * dt)
    this.lookYaw += (yaw - this.lookYaw) * t
    this.lookPitch += (pitch - this.lookPitch) * t
  }

  /** Pick another way when walking against something. */
  private checkStuck(dt: number) {
    if (this.wishVelocity.lengthSq() < 0.5) {
      this.stuckTimer = 0
      this.stuckFrom.copy(this.position)
      return
    }
    this.stuckTimer += dt
    if (this.stuckTimer < STUCK_CHECK_TIME) return
    if (distXZ(this.position, this.stuckFrom) < 0.25) {
      this.path = []
      this.strafeDir *= -1
      if (this.tactic === 'toCover' || this.tactic === 'peek') this.leaveCover()
    }
    this.stuckTimer = 0
    this.stuckFrom.copy(this.position)
  }

  // ── Shooting ──────────────────────────────────────────────────────────────

  private tryFire(ctx: EnemyContext, target: Combatant) {
    if (this.fireCooldown > 0 || this.reloadTimer > 0) return
    if (this.roundsLeft <= 0) {
      this.startReload(ctx)
      return
    }
    if (this.burstShotsLeft <= 0) {
      this.burstShotsLeft = Math.round(randomBetween(BURST_MIN, BURST_MAX))
      this.fireCooldown = randomBetween(BURST_PAUSE_MIN, BURST_PAUSE_MAX)
      return
    }

    // The eyes may see over a wall that the gun is still behind.
    const muzzle = this.muzzle.getWorldPosition(_muzzle)
    let exposed = 0
    if (this.seesTarget) {
      if (this.isLineClear(muzzle, aimPoint(_point, target, CHEST))) exposed = 1
      else if (this.isLineClear(muzzle, aimPoint(_point, target, HEAD))) exposed = 0.35
      else return
    } else {
      _aimDir.subVectors(_point.copy(this.lastSeen).setY(this.lastSeen.y + 0.4), muzzle).normalize()
      // Not into the back of a teammate, or the wall right in front.
      const hit = this.physics.raycast(muzzle, _aimDir, 6, this.body)
      if (hit) return
    }
    const distance = distXZ(this.position, target.position)
    const settle = Math.min(1, this.alertTimer / AIM_SETTLE_TIME)
    const error = lerp(AIM_ERROR_BASE, AIM_ERROR_SETTLED, settle)
    _aimDir.x += (Math.random() - 0.5) * error
    _aimDir.y += (Math.random() - 0.5) * error
    _aimDir.z += (Math.random() - 0.5) * error
    _aimDir.normalize()

    const running = this.velocity.length() > SEARCH_SPEED
    const atRange = distance <= GOOD_AIM_RANGE
      ? lerp(0.7, 0.3, distance / GOOD_AIM_RANGE)
      : lerp(0.3, 0.1, Math.min(1, (distance - GOOD_AIM_RANGE) / (ATTACK_RANGE - GOOD_AIM_RANGE)))
    const targetSpeed = Math.hypot(target.velocity.x, target.velocity.z)
    const dodge = lerp(1, DODGE_ACCURACY, clamp(targetSpeed / RUN_SPEED, 0, 1))
    // Up close it makes no difference that they lie down.
    const flat = isLying(target) ? lerp(1, PRONE_ACCURACY, clamp(distance / GOOD_AIM_RANGE, 0, 1)) : 1
    const hitChance = atRange * exposed * (0.6 + 0.4 * settle) * (running ? RUN_ACCURACY : 1) * dodge * flat
    const hit = Math.random() < hitChance

    this.burstShotsLeft--
    this.roundsLeft--
    this.fireCooldown = FIRE_INTERVAL
    this.showShot()
    ctx.events.onFire(muzzle, _aimDir, hit, target, this)
    if (hit) ctx.dealDamage(target, ENEMY_DAMAGE)
  }

  private startReload(ctx: EnemyContext) {
    if (this.reloadTimer > 0) return
    this.reloadTimer = RELOAD_TIME
    this.showReload()
    ctx.events.onReload(this.position, 'start', this)
  }

  private reload(ctx: EnemyContext, dt: number) {
    if (this.reloadTimer <= 0) return
    this.reloadTimer -= dt
    if (this.reloadTimer > 0) return
    this.roundsLeft = MAG_SIZE
    ctx.events.onReload(this.position, 'end', this)
  }

  // ── Body and animation ────────────────────────────────────────────────────

  update(dt: number, playerPos: Vector3) {
    const t = this.led ?? this.body.translation()
    this.previousPosition.copy(this.position)
    this.previousYaw = this.yaw + this.legYaw
    this.position.set(t.x, t.y, t.z)
    // Out of the map; staying alive would keep the round from ending.
    if (!this.led && t.y < FALL_OUT_Y) this.die()

    if (!this.alive) this.deadTimer += dt
    if (this.led) {
      this.firePoseTimer -= dt
      if (this.alive) this.fitCapsule()
      this.body.setNextKinematicTranslation(this.led)
    } else if (this.alive) {
      this.fitCapsule()
      this.velocity.lerp(this.wishVelocity, 1 - Math.exp(-ACCELERATION * dt))
      this.body.setLinvel({ x: this.velocity.x, y: this.climbSpeed(), z: this.velocity.z }, true)
    } else {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
    this.poseAge += dt
    const distance = distXZ(this.position, playerPos)
    if (distance > FULL_DETAIL_RANGE && this.poseAge < FAR_ANIMATION_STEP) return
    this.animate(this.poseAge, distance < FOOT_DETAIL_RANGE)
    this.poseAge = 0
  }

  /** Lower the capsule's top while crouching, so bullets go over it. */
  private fitCapsule() {
    const halfHeight = this.crouching ? CROUCH_HALF_HEIGHT : ENEMY_HALF_HEIGHT
    if (Math.abs(this.collider.halfHeight() - halfHeight) < 1e-3) return
    this.collider.setHalfHeight(halfHeight)
    this.collider.setTranslationWrtParent({ x: 0, y: this.crouching ? CROUCH_OFFSET : 0, z: 0 })
  }

  /** Upward speed that keeps the body on a slope, instead of hopping down it or sliding off. */
  private climbSpeed(): number {
    const { y } = this.body.linvel()
    // Those who stand still don't need to look for the ground again.
    const isStill = this.velocity.lengthSq() < 0.0025
    if (isStill && this.onSlope && this.feetGap < 0.02) return 0
    if (isStill && !this.onSlope && Math.abs(y) < 0.02) return y
    const ground = this.physics.raycast(this.position, DOWN, ENEMY_FULL_HALF + SLOPE_REACH, this.body)
    const onSlope = !!ground && ground.normal.y > SLOPE_NORMAL_Y_MIN && ground.normal.y < SLOPE_NORMAL_Y_MAX
    if (onSlope !== this.onSlope) {
      this.onSlope = onSlope
      this.body.setGravityScale(onSlope ? 0 : 1, true)
    }
    if (!onSlope) return y
    const { normal, toi } = ground
    // On a slope a round-bottomed body touches the ground beside its middle.
    const gap = toi - ENEMY_FULL_HALF - ENEMY_RADIUS * (1 / normal.y - 1)
    this.feetGap = Math.abs(gap)
    const along = -(this.velocity.x * normal.x + this.velocity.z * normal.z) / normal.y
    return along - clamp(gap, -0.1, 0.3) * 8
  }

  private animate(dt: number, fitFeet: boolean) {
    if (this.ragdoll) return
    const { animator, spineAim, legIK, handGrip, object, feetOffset } = this.rig
    handGrip.restore()
    spineAim.restore()
    legIK.restore()
    if (!this.alive) {
      animator.update(dt)
      return
    }

    this.move = pickGroundMove(this.velocity, this.yaw, this.move.state, this.crouching)
    this.legYaw += (this.move.legYaw - this.legYaw) * (1 - Math.exp(-LEG_YAW_LERP_RATE * dt))
    animator.setLocomotion(this.move.state, this.move.speed)
    if (this.firePoseTimer > 0) animator.setArmPose('firing_rifle', 1.4)
    else {
      // The walk clip carries the rifle in one hand.
      const ready = this.aiState === 'combat' && this.seesTarget
      animator.setArmPose(ready || this.tactic === 'peek' || this.move.state === 'walk' ? 'aim_idle' : null)
    }
    animator.update(dt)

    // A hit knocks the upper body back for a moment.
    this.flinchTimer = Math.max(0, this.flinchTimer - dt)
    const flinch = Math.sin((this.flinchTimer / FLINCH_TIME) * Math.PI) * FLINCH_ANGLE
    object.rotation.y = this.yaw + this.legYaw
    if (fitFeet || this.crouching) {
      // `interpolate` places the model for drawing; the feet need its place in this step.
      const soleY = this.position.y - ENEMY_FULL_HALF
      object.position.copy(this.position).setY(soleY + feetOffset)
      legIK.apply({ physics: this.physics, soleY, planted: Math.abs(this.body.linvel().y) < 2, maxHeight: this.crouching ? CROUCHED_TOP : undefined }, dt)
    }
    spineAim.apply(
      object.rotation.y,
      this.lookPitch + flinch,
      this.lookYaw - this.legYaw + flinch * this.flinchSide,
    )
    handGrip.apply(this.gun.model, 'ak47', 1, 1 - animator.armActionShare)
  }

  /** Place the model between the last two physics steps, so movement is smooth
   *  on displays faster than the physics rate. */
  /** What is seen of them. */
  get figure(): Object3D {
    return this.rig.object
  }

  /** The torch on the gun, while it can be seen. */
  get torch(): TorchPose | null {
    if (!this.alive || this.hiddenFrom) return null
    const yaw = this.yaw + this.lookYaw
    return { at: this.muzzle.getWorldPosition(new Vector3()), direction: new Vector3(Math.sin(yaw), -0.06, Math.cos(yaw)).normalize() }
  }

  interpolate(alpha: number, playerPos: Vector3) {
    this.renderPosition.lerpVectors(this.previousPosition, this.position, alpha)
    this.setDetail(distXZ(this.position, playerPos))
    if (this.hiddenFrom) return
    const { object, feetOffset } = this.rig
    const sink = Math.max(0, this.deadTimer - CORPSE_TIME) * 0.4
    object.visible = sink < 0.8
    if (this.ragdoll) {
      this.ragdoll.pose(sink)
      // Those who watch look at the body, not at where it fell from.
      this.renderPosition.copy(this.ragdoll.position).y += ENEMY_FULL_HALF - LYING_HEIGHT
      return
    }
    object.position.copy(this.renderPosition)
    object.position.y += feetOffset - ENEMY_FULL_HALF - sink
    object.rotation.y = this.previousYaw + wrapAngle(this.yaw + this.legYaw - this.previousYaw) * alpha
  }

  private setDetail(distance: number) {
    const { object, setCoarse } = this.rig
    setCoarse(distance > FULL_DETAIL_RANGE)
    this.gun.setCoarse(distance > FULL_GUN_RANGE)
    for (const part of this.rig.rightHand.children) {
      if (part !== this.muzzle) part.visible = distance < GUN_DRAW_RANGE
    }
    // Out of the scene, since even invisible models have every bone updated.
    if (distance > DRAW_RANGE && object.parent) {
      this.hiddenFrom = object.parent
      object.removeFromParent()
    } else if (distance <= DRAW_RANGE && this.hiddenFrom) {
      this.hiddenFrom.add(object)
      this.hiddenFrom = null
    }
  }

  dispose() {
    this.ragdoll?.end(false)
    this.ragdoll = null
    try { this.physics.world.removeRigidBody(this.body) } catch {}
    this.rig.object.removeFromParent()
    disposeSkeletons(this.rig.object)
  }
}

const aimHeight = ({ position, bodyTop }: Combatant, share: number) => position.y + share * bodyTop

/** Whether `target` lies on the ground, which is lower than any crouch. */
const isLying = ({ bodyTop, isHuman }: Combatant) => isHuman === true && bodyTop < PRONE_TOP

/** The chest or the head of `target`. The head of someone who leans is out to the side. */
function aimPoint(out: Vector3, target: Combatant, share: number): Vector3 {
  out.copy(target.position).setY(aimHeight(target, share))
  return share === HEAD && target.headShift ? out.add(target.headShift) : out
}

function nearestFoe(enemy: Enemy, foes: readonly Combatant[]): Combatant | null {
  let nearest: Combatant | null = null
  for (const foe of foes) {
    if (!foe.alive || foe.team === enemy.team) continue
    if (!nearest || distXZ(foe.position, enemy.position) < distXZ(nearest.position, enemy.position)) nearest = foe
  }
  return nearest
}

/** A random walkable point within `radius` of `center`. */
function pointNear(nav: NavGrid, center: Vector3, radius: number): Vector3 | null {
  const angle = Math.random() * Math.PI * 2
  const r = Math.sqrt(Math.random()) * radius
  _point.set(center.x + Math.cos(angle) * r, center.y, center.z + Math.sin(angle) * r)
  return nav.nearestWalkable(_point, 6)
}
