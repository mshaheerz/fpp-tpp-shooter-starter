import RAPIER from '@dimforge/rapier3d-compat'
import { Vector3, Object3D } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { CharacterRig, CharacterPool } from './CharacterPool'
import type { Combatant, Team } from './DamageSystem'
import type { NavGrid } from './NavGrid'
import { StepTracker } from '../audio/StepTracker'
import { pickGroundMove, type GroundMove } from '../character/groundMove'
import { LEG_YAW_LERP_RATE } from '../character/locomotionConstants'
import { clamp, lerp, wrapAngle } from '../common/math'
import { FALL_OUT_Y, RUN_SPEED } from '../player/movementConstants'
import { attachEnemyGun } from './EnemyWeapon'
import {
  ACCELERATION,
  AIM_ERROR_BASE,
  AIM_ERROR_SETTLED,
  AIM_SETTLE_TIME,
  ATTACK_RANGE,
  BACK_OFF_RANGE,
  BURST_MAX,
  BURST_MIN,
  BURST_PAUSE_MAX,
  BURST_PAUSE_MIN,
  CHASE_SPEED,
  CLOSE_SENSE_RANGE,
  CORPSE_TIME,
  DODGE_ACCURACY,
  ENEMY_DAMAGE,
  ENEMY_FULL_HALF,
  ENEMY_HALF_HEIGHT,
  ENEMY_MAX_HP,
  ENEMY_RADIUS,
  ENGAGE_RANGE,
  FIRE_INTERVAL,
  GIVE_UP_TIME,
  LOOK_INTERVAL,
  NOTICE_TIME_FAR,
  NOTICE_TIME_NEAR,
  PATROL_SPEED,
  PERSONAL_SPACE,
  REPATH_INTERVAL,
  RUN_ACCURACY,
  SEARCH_SPEED,
  STRAFE_SPEED,
  VISION_HALF_ANGLE,
  VISION_RANGE,
  distXZ,
} from './enemyConstants'

/**
 * - patrol: walk between points, stopping to look around
 * - search: go to where the player was last seen or heard, and look nearby
 * - combat: the player has been spotted
 */
export type EnemyAiState = 'patrol' | 'search' | 'combat' | 'dead'

/** Things the rest of the game reacts to with sound and effects. */
export interface EnemyEvents {
  onFire: (muzzle: Vector3, dir: Vector3, hit: boolean) => void
  onStep: (position: Vector3, speed: number) => void
  onDeath: (enemy: Enemy) => void
}

export interface EnemyContext {
  nav: NavGrid
  target: Combatant
  targetPos: Vector3
  /** From the target's centre to the top of its head (m); less when it crouches. */
  targetHalfHeight: number
  /** How fast the target moves (m/s); a moving target is harder to hit. */
  targetSpeed: number
  dealDamage: (dmg: number) => void
  events: EnemyEvents
  /** Called when this enemy spots the player, to warn others. */
  callOut: (enemy: Enemy, seenAt: Vector3) => void
}

const _toTarget = new Vector3()
const _eye = new Vector3()
const _muzzle = new Vector3()
const _aimDir = new Vector3()
const _point = new Vector3()
const DOWN = new Vector3(0, -1, 0)

/** Ground between these (upward part of the normal) counts as a slope to walk on. */
const SLOPE_NORMAL_Y_MIN = 0.7
const SLOPE_NORMAL_Y_MAX = 0.999
/** How far (m) below the feet a slope is still followed instead of falling. */
const SLOPE_REACH = 0.35

/** Distance (m) at which a path point counts as reached. */
const ARRIVE_DISTANCE = 0.35
/** Aim points above the target's centre, as a share of `targetHalfHeight`. */
const CHEST = 0.27
const HEAD = 0.71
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
/** Seconds between checks that a moving enemy is getting somewhere. */
const STUCK_CHECK_TIME = 1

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

  readonly position = new Vector3()
  private readonly previousPosition = new Vector3()
  /** Horizontal velocity the enemy wants, and the smoothed one it has. */
  private readonly wishVelocity = new Vector3()
  private readonly velocity = new Vector3()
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
  /** What the model belongs to while it is taken out for being too far away. */
  private hiddenFrom: Object3D | null = null

  aiState: EnemyAiState = 'patrol'
  private deadTimer = 0

  private path: Vector3[] = []
  private pathIndex = 0
  private repathTimer = 0
  private stuckTimer = 0
  private readonly stuckFrom = new Vector3()
  /** Seconds left standing and looking around. */
  private pauseTimer = randomBetween(0, 2)
  private pauseClock = 0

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
  ) {
    this.name = NAMES[_enemySeq % NAMES.length]
    this.id = `enemy_${_enemySeq++}`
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

    this.rig = pool.spawnRig()
    this.muzzle = attachEnemyGun(this.rig.rightHand)
    this.territoryCenter.copy(spawn)
  }

  setTerritory(center: Vector3, radius: number) {
    this.territoryCenter.copy(center)
    this.territoryRadius = Math.max(0, radius)
  }

  /** Turn to `yaw` at once, e.g. the direction set in a map layout. */
  face(yaw: number) {
    this.yaw = this.previousYaw = yaw
  }

  /** Walk these points in a loop instead of wandering around the territory. */
  setPatrolRoute(points: Vector3[]) {
    this.route = points
    // Enemies that share a route start at different points on it.
    this.routeIndex = Math.floor(Math.random() * points.length)
  }

  get colliderHandle(): number { return this.collider.handle }
  getPosition(out: Vector3): Vector3 { return out.copy(this.position) }

  // ── Damage ────────────────────────────────────────────────────────────────

  takeDamage(amount: number, _fromTeam: Team, source?: Combatant): boolean {
    if (!this.alive || amount <= 0) return false
    this.hp = Math.max(0, this.hp - amount)
    if (this.hp <= 0) { this.die(); return true }
    this.flinchTimer = FLINCH_TIME
    this.flinchSide = Math.random() < 0.5 ? -1 : 1
    if (source) this.engage(source.getPosition(_point))
    return false
  }

  private die() {
    if (!this.alive) return
    this.alive = false
    this.aiState = 'dead'
    this.deadTimer = 0
    this.wishVelocity.set(0, 0, 0)
    this.velocity.set(0, 0, 0)
    try {
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      this.collider.setEnabled(false)
    } catch {}
    this.rig.animator.playDeath('death')
    this.onDeath?.(this)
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

  private engage(seenAt: Vector3) {
    this.lastSeen.copy(seenAt)
    this.unseenTime = 0
    this.awareness = 1
    if (this.aiState === 'combat') return
    this.aiState = 'combat'
    this.repathTimer = 0
    this.pauseTimer = 0
    this.path = []
    this.alertTimer = 0
  }

  private returnToPatrol() {
    this.aiState = 'patrol'
    this.awareness = 0
    this.path = []
    this.pauseTimer = randomBetween(1, 2.5)
    this.pauseClock = 0
  }

  // ── Senses ────────────────────────────────────────────────────────────────

  private sense(ctx: EnemyContext, dt: number) {
    if (!ctx.target.alive) {
      this.seesTarget = false
      if (this.aiState !== 'patrol') this.returnToPatrol()
      return
    }

    this.lookTimer -= dt
    if (this.lookTimer <= 0) {
      this.lookTimer = LOOK_INTERVAL
      this.seesTarget = this.canSee(ctx)
    }

    if (!this.seesTarget) {
      this.awareness = Math.max(0, this.awareness - dt * 0.4)
      this.unseenTime += dt
      this.alertTimer = Math.max(0, this.alertTimer - dt)
      return
    }

    const distance = distXZ(this.position, ctx.targetPos)
    this.awareness += dt / lerp(NOTICE_TIME_NEAR, NOTICE_TIME_FAR, Math.min(1, distance / VISION_RANGE))
    if (this.awareness < 1) return
    const spotted = this.aiState !== 'combat'
    this.engage(ctx.targetPos)
    this.alertTimer += dt
    if (spotted) ctx.callOut(this, ctx.targetPos)
  }

  private canSee({ targetPos: target, targetHalfHeight }: EnemyContext): boolean {
    _toTarget.subVectors(target, this.position)
    const distance = Math.hypot(_toTarget.x, _toTarget.z)
    if (distance > VISION_RANGE) return false
    if (distance > CLOSE_SENSE_RANGE && this.aiState !== 'combat') {
      const offCentre = wrapAngle(Math.atan2(_toTarget.x, _toTarget.z) - this.yaw - this.lookYaw)
      if (Math.abs(offCentre) > VISION_HALF_ANGLE) return false
    }
    _eye.copy(this.position)
    _eye.y += ENEMY_HALF_HEIGHT
    return [CHEST, HEAD].some((share) => this.isLineClear(_eye, _point.copy(target).setY(target.y + share * targetHalfHeight)))
  }

  /** True when nothing stands between `from` and the target's body around `to`. */
  private isLineClear(from: Vector3, to: Vector3): boolean {
    _aimDir.subVectors(to, from)
    const distance = _aimDir.length()
    _aimDir.normalize()
    const hit = this.physics.raycast(from, _aimDir, distance, this.body)
    return !hit || hit.toi > distance - 0.5
  }

  // ── Decisions ─────────────────────────────────────────────────────────────

  think(ctx: EnemyContext, dt: number) {
    if (!this.alive) return
    this.fireCooldown -= dt
    this.firePoseTimer -= dt
    this.sense(ctx, dt)

    this.wishVelocity.set(0, 0, 0)
    if (this.aiState === 'combat') this.fight(ctx, dt)
    else if (this.pauseTimer > 0) this.lookAround(dt)
    else if (this.aiState === 'search') this.search(ctx.nav, dt)
    else this.patrol(ctx, dt)

    this.checkStuck(dt)
    if (this.steps.update(Math.hypot(this.velocity.x, this.velocity.z), true, dt)) {
      ctx.events.onStep(this.position, Math.hypot(this.velocity.x, this.velocity.z))
    }
  }

  /** Stop and calm down, e.g. between rounds. */
  standDown(dt: number) {
    if (!this.alive) return
    this.wishVelocity.set(0, 0, 0)
    this.firePoseTimer = 0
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
    const hurrying = this.hunting && distXZ(this.position, ctx.targetPos) > 25
    if (this.followPath(hurrying ? SEARCH_SPEED : PATROL_SPEED, dt)) return
    this.pauseTimer = this.hunting ? randomBetween(0.5, 1.5) : randomBetween(1.5, 4)
    this.pauseClock = 0
  }

  private pickPatrolDestination({ nav, targetPos }: EnemyContext): Vector3 | null {
    if (this.route.length > 0) {
      this.routeIndex = (this.routeIndex + 1) % this.route.length
      return this.route[this.routeIndex]
    }
    const center = this.hunting ? targetPos : this.territoryCenter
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

  private fight(ctx: EnemyContext, dt: number) {
    if (!this.seesTarget) {
      this.pursue(ctx, dt)
      return
    }

    const distance = distXZ(this.position, ctx.targetPos)
    const toTarget = Math.atan2(ctx.targetPos.x - this.position.x, ctx.targetPos.z - this.position.z)
    if (distance > ENGAGE_RANGE) {
      this.chaseTo(ctx.nav, ctx.targetPos, dt)
      // Only aim while running if the way there roughly faces the player.
      const moving = this.wishVelocity.lengthSq() > 0
      const heading = moving ? Math.atan2(this.wishVelocity.x, this.wishVelocity.z) : toTarget
      const facesTarget = distance <= ATTACK_RANGE && Math.abs(wrapAngle(heading - toTarget)) < 1.9
      this.turnTo(facesTarget ? toTarget : heading, dt, 9)
      if (!facesTarget) {
        this.easeLook(0, 0, dt)
        return
      }
    } else {
      this.path = []
      this.pathIndex = 0
      this.circle(ctx.nav, toTarget, distance, dt)
      this.turnTo(toTarget, dt, 12)
    }

    const drop = this.position.y + ENEMY_HALF_HEIGHT * 0.6 - chestHeight(ctx)
    this.easeLook(0, -Math.atan2(drop, Math.max(1, distance)), dt, 10)
    // Don't shoot sideways while still turning.
    if (distance <= ATTACK_RANGE && Math.abs(wrapAngle(toTarget - this.yaw)) < 0.35) this.tryFire(ctx, distance)
  }

  /** The player went out of sight: follow, and search if they stay hidden. */
  private pursue(ctx: EnemyContext, dt: number) {
    // For a moment it's obvious which way they went.
    if (this.unseenTime < 1) this.lastSeen.copy(ctx.targetPos)
    this.chaseTo(ctx.nav, this.lastSeen, dt)
    this.easeLook(0, 0, dt)
    if (this.wishVelocity.lengthSq() > 0) this.faceMovement(dt)
    const arrived = distXZ(this.position, this.lastSeen) < 1.2
    if ((arrived && this.unseenTime > 1.2) || this.unseenTime > GIVE_UP_TIME) {
      this.aiState = 'patrol'
      this.investigate(this.lastSeen)
    }
  }

  /** Sidestep around the player at close range, with short stops to shoot. */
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
    this.path = nav.findPath(this.position, destination) ?? []
    this.pathIndex = 0
    return this.path.length > 0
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
    }
    this.stuckTimer = 0
    this.stuckFrom.copy(this.position)
  }

  // ── Shooting ──────────────────────────────────────────────────────────────

  private tryFire(ctx: EnemyContext, distance: number) {
    if (this.fireCooldown > 0) return
    if (this.burstShotsLeft <= 0) {
      this.burstShotsLeft = Math.round(randomBetween(BURST_MIN, BURST_MAX))
      this.fireCooldown = randomBetween(BURST_PAUSE_MIN, BURST_PAUSE_MAX)
      return
    }

    // The eyes may see over a wall that the gun is still behind.
    const muzzle = this.muzzle.getWorldPosition(_muzzle)
    if (!this.isLineClear(muzzle, _point.copy(ctx.targetPos).setY(chestHeight(ctx)))) return

    const settle = Math.min(1, this.alertTimer / AIM_SETTLE_TIME)
    const error = lerp(AIM_ERROR_BASE, AIM_ERROR_SETTLED, settle)
    _aimDir.x += (Math.random() - 0.5) * error
    _aimDir.y += (Math.random() - 0.5) * error
    _aimDir.z += (Math.random() - 0.5) * error
    _aimDir.normalize()

    const running = this.velocity.length() > SEARCH_SPEED
    const range = Math.min(1, distance / ATTACK_RANGE)
    const dodge = lerp(1, DODGE_ACCURACY, clamp(ctx.targetSpeed / RUN_SPEED, 0, 1))
    const hitChance = (0.7 - 0.4 * range) * (0.6 + 0.4 * settle) * (running ? RUN_ACCURACY : 1) * dodge
    const hit = Math.random() < hitChance

    this.burstShotsLeft--
    this.fireCooldown = FIRE_INTERVAL
    this.firePoseTimer = FIRE_POSE_TIME
    ctx.events.onFire(muzzle, _aimDir, hit)
    if (hit) ctx.dealDamage(ENEMY_DAMAGE)
  }

  // ── Body and animation ────────────────────────────────────────────────────

  update(dt: number, playerPos: Vector3) {
    const t = this.body.translation()
    this.previousPosition.copy(this.position)
    this.previousYaw = this.yaw + this.legYaw
    this.position.set(t.x, t.y, t.z)
    // Out of the map; staying alive would keep the round from ending.
    if (t.y < FALL_OUT_Y) this.die()

    if (this.alive) {
      this.velocity.lerp(this.wishVelocity, 1 - Math.exp(-ACCELERATION * dt))
      this.body.setLinvel({ x: this.velocity.x, y: this.climbSpeed(), z: this.velocity.z }, true)
    } else {
      this.deadTimer += dt
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    }
    this.poseAge += dt
    const distance = distXZ(this.position, playerPos)
    if (distance > FULL_DETAIL_RANGE && this.poseAge < FAR_ANIMATION_STEP) return
    this.animate(this.poseAge, distance < FOOT_DETAIL_RANGE)
    this.poseAge = 0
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
    const { animator, spineAim, legIK, object, feetOffset } = this.rig
    spineAim.restore()
    legIK.restore()
    if (!this.alive) {
      animator.update(dt)
      return
    }

    this.move = pickGroundMove(this.velocity, this.yaw, this.move.state)
    this.legYaw += (this.move.legYaw - this.legYaw) * (1 - Math.exp(-LEG_YAW_LERP_RATE * dt))
    animator.setLocomotion(this.move.state, this.move.speed)
    if (this.firePoseTimer > 0) animator.setArmPose('firing_rifle', 1.4)
    else {
      // The walk clip carries the rifle in one hand.
      const ready = this.aiState === 'combat' && this.seesTarget
      animator.setArmPose(ready || this.move.state === 'walk' ? 'aim_idle' : null)
    }
    animator.update(dt)

    // A hit knocks the upper body back for a moment.
    this.flinchTimer = Math.max(0, this.flinchTimer - dt)
    const flinch = Math.sin((this.flinchTimer / FLINCH_TIME) * Math.PI) * FLINCH_ANGLE
    object.rotation.y = this.yaw + this.legYaw
    if (fitFeet) {
      // `interpolate` places the model for drawing; the feet need its place in this step.
      const soleY = this.position.y - ENEMY_FULL_HALF
      object.position.copy(this.position).setY(soleY + feetOffset)
      legIK.apply({ physics: this.physics, soleY, planted: Math.abs(this.body.linvel().y) < 2 }, dt)
    }
    spineAim.apply(
      object.rotation.y,
      this.lookPitch + flinch,
      this.lookYaw - this.legYaw + flinch * this.flinchSide,
    )
  }

  /** Place the model between the last two physics steps, so movement is smooth
   *  on displays faster than the physics rate. */
  interpolate(alpha: number, playerPos: Vector3) {
    this.setDetail(distXZ(this.position, playerPos))
    if (this.hiddenFrom) return
    const { object, feetOffset } = this.rig
    const sink = Math.max(0, this.deadTimer - CORPSE_TIME) * 0.4
    object.visible = sink < 0.8
    object.position.lerpVectors(this.previousPosition, this.position, alpha)
    object.position.y += feetOffset - ENEMY_FULL_HALF - sink
    object.rotation.y = this.previousYaw + wrapAngle(this.yaw + this.legYaw - this.previousYaw) * alpha
  }

  private setDetail(distance: number) {
    const { object, setCoarse } = this.rig
    setCoarse(distance > FULL_DETAIL_RANGE)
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
    try { this.physics.world.removeRigidBody(this.body) } catch {}
    this.rig.object.removeFromParent()
  }
}

const chestHeight = ({ targetPos, targetHalfHeight }: EnemyContext) => targetPos.y + CHEST * targetHalfHeight

/** A random walkable point within `radius` of `center`. */
function pointNear(nav: NavGrid, center: Vector3, radius: number): Vector3 | null {
  const angle = Math.random() * Math.PI * 2
  const r = Math.sqrt(Math.random()) * radius
  _point.set(center.x + Math.cos(angle) * r, center.y, center.z + Math.sin(angle) * r)
  return nav.nearestWalkable(_point, 6)
}
