import { Vector3 } from 'three'
import { distXZ } from '../ai/enemyConstants'
import { carBlow, type Combatant, type DamageSystem } from '../ai/DamageSystem'
import type { NavGrid } from '../ai/NavGrid'
import type AudioManager from '../audio/AudioManager'
import type { CameraRig } from '../Camera'
import { clamp } from '../common/math'
import type { InputManager } from '../InputManager'
import type { MapLayout } from '../maps/layoutTypes'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import { FALL_OUT_Y } from '../player/movementConstants'
import type { Scene } from '../Scene'
import { OPEN_MAP_PLAY_AREA } from '../maps/mapScenes'
import { loadCarModel } from './carModels'
import { Vehicle, VEHICLE_HEALTH, VEHICLE_KINDS, type VehiclePose } from './Vehicle'

const COUNT = 9
/** How far apart they stand (m), and how close the first one is to the player. */
const GAP = 55
const FIRST_REACH = 35
const ENTER_REACH = 1.6
/** Cars at fixed places are back this long (s) after they blew up, and mend this much per second. */
const CAR_BACK = 6
const MENDING = 15
const CLEAR_OF_PLAYER = 4
/** Slower than this (m/s) doesn't hurt anyone. */
const HARMLESS_SPEED = 4
const DAMAGE_PER_SPEED = 9
/** Seconds before the same person can be hit again. */
const HIT_AGAIN = 0.7
/** A change of speed (m/s) within one step that counts as a crash. */
const CRASH_JOLT = 3.5
const CRASH_DAMAGE = 7
/** Part of the damage to the driver that the car takes instead. */
const SHELTER = 0.5
const SMOKE_BELOW = 0.4
/** Speed (m/s) to the side and up of someone thrown out of a car. */
const THROW_OUT = [3, 3.5]
/** Another player's engine is heard within this (m). */
const ENGINE_RANGE = 70

/** Connects the cars to those of the other players in an online match. */
export interface GarageLink {
  /** Whether this computer keeps the health of the cars. */
  isHost: boolean
  /** The player wants to get in; `board` lets them. */
  askToDrive: (id: number) => void
  onLeft: (vehicle: Vehicle) => void
  onWorn: (id: number, damage: number) => void
  onDestroyed: (id: number) => void
}

/** What another computer needs to put up the same car. */
export type CarState = [id: number, kind: number, health: number, taken: 0 | 1, pose: VehiclePose]

export interface GarageDeps {
  physics: PhysicsSystem
  scene: Scene
  player: Player
  cam: CameraRig
  damage: DamageSystem
  audio: AudioManager
  smoke: SpriteFxSystem | null
  /** A car blew up here. */
  explode: (at: Vector3, by?: Combatant) => void
  /** Show or hide the player's body and weapon. */
  showPlayer: (visible: boolean) => void
}

const _place = new Vector3()
const _seat = new Vector3()
const UP = new Vector3(0, 1, 0)

/** The cars on large maps: where they stand, driving them, and what they run into. */
export class Garage {
  private vehicles: Vehicle[] = []
  private loading: Promise<void>[] = []
  private readonly recentlyHit = new Map<Combatant, number>()
  private smokeTimer = 0
  /** Fixed places for cars, by id, with the seconds until a car that blew up is back there. */
  private stands: Array<{ floor: Vector3; yaw: number; back: number }> = []
  /** The car the player drives. */
  driving: Vehicle | null = null
  /** Set during an online match. */
  link: GarageLink | null = null

  constructor(private deps: GarageDeps) {
    deps.player.shelter = (amount) => {
      if (!this.driving) return 0
      const taken = amount * SHELTER
      this.wear(this.driving, taken)
      return taken
    }
  }

  /** Where the cars are, for the map. */
  get places(): Vector3[] {
    return this.vehicles.filter((vehicle) => vehicle !== this.driving && !vehicle.isTaken).map(({ object }) => object.position)
  }

  /** The car the player could get into. */
  get reachable(): Vehicle | null {
    const { player } = this.deps
    if (this.driving || !player.alive || player.mode !== 'normal') return null
    return this.vehicles.find((vehicle) => !vehicle.isTaken && vehicle.isTouching(player.position, ENTER_REACH, 1)) ?? null
  }

  // ── Placing ───────────────────────────────────────────────────────────────

  /** Park cars along the roads of a large map, one of them near `spawn`. */
  fill(nav: NavGrid, layout: MapLayout | null, playArea: number, spawn: Vector3) {
    this.clear()
    if (playArea < OPEN_MAP_PLAY_AREA) return
    // The physics engine only finds what was added after a step.
    this.deps.physics.step(0)
    const roads = (layout?.props ?? []).filter(({ asset }) => /roads\/.*\/road-straight\.glb$/.test(asset))
      .map(({ x, y, z, rotY = 0 }) => ({ place: new Vector3(x, y, z), yaw: rotY + Math.PI / 2 }))
      .sort(() => Math.random() - 0.5)
    const near = this.placeNear(nav, spawn)
    if (near) this.park(near, Math.random() * Math.PI * 2)
    for (const { place, yaw } of roads) {
      if (this.vehicles.length >= COUNT) break
      if (this.vehicles.some(({ position }) => distXZ(position, place) < GAP)) continue
      const floor = this.freeFloor(place)
      if (floor) this.park(floor, yaw)
    }
  }

  /** Park cars at fixed places, which always get a car again. */
  parkAt(places: ReadonlyArray<{ x: number; z: number; yaw: number }>) {
    this.clear()
    this.deps.physics.step(0)
    for (const { x, z, yaw } of places) {
      const floor = this.freeFloor(_place.set(x, 0, z))
      if (!floor) continue
      this.park(floor, yaw, this.stands.length)
      this.stands.push({ floor, yaw, back: CAR_BACK })
    }
  }

  private tendStands(dt: number) {
    this.stands.forEach((stand, id) => {
      const vehicle = this.find(id)
      if (vehicle) {
        vehicle.health = Math.min(VEHICLE_HEALTH, vehicle.health + MENDING * dt)
        return
      }
      stand.back -= dt
      if (stand.back > 0 || !this.freeFloor(stand.floor) || distXZ(stand.floor, this.deps.player.position) < CLEAR_OF_PLAYER) return
      this.park(stand.floor, stand.yaw, id)
      stand.back = CAR_BACK
    })
  }

  private placeNear(nav: NavGrid, spawn: Vector3): Vector3 | null {
    for (let tries = 0; tries < 60; tries++) {
      const angle = Math.random() * Math.PI * 2
      const off = FIRST_REACH * (0.3 + 0.7 * Math.random())
      _place.set(spawn.x + Math.cos(angle) * off, spawn.y, spawn.z + Math.sin(angle) * off)
      const place = nav.nearestWalkable(_place, 4)
      const floor = place && this.freeFloor(place)
      if (floor) return floor
    }
    return null
  }

  /** The ground at a place if it is level and nothing stands on it. */
  private freeFloor({ x, y, z }: Vector3): Vector3 | null {
    const { physics } = this.deps
    const ground = physics.raycast({ x, y: y + 2.5, z }, { x: 0, y: -1, z: 0 }, 5)
    if (!ground || ground.normal.y < 0.97) return null
    const floor = new Vector3(ground.point.x, ground.point.y, ground.point.z)
    const isTaken = physics.overlapBox({ x, y: floor.y + 1.4, z }, { x: 2.6, y: 0.9, z: 2.6 })
    return isTaken ? null : floor
  }

  private park(floor: Vector3, yaw: number, id = this.vehicles.length) {
    const kind = VEHICLE_KINDS[id % VEHICLE_KINDS.length]
    const vehicle = new Vehicle(this.deps.physics, kind, id, floor, yaw)
    this.vehicles.push(vehicle)
    this.deps.scene.add(vehicle.object)
    this.loading.push(loadCarModel(kind.model).then((model) => vehicle.setModel(model.clone()), (error) => console.warn('[vehicles] could not load', kind.model, error)))
    return vehicle
  }

  /** Resolves once the cars that were parked have their models. */
  async modelsReady() {
    await Promise.allSettled(this.loading)
    this.loading = []
  }

  clear() {
    this.leave()
    for (const vehicle of this.vehicles) vehicle.dispose()
    this.vehicles = []
    this.stands = []
    this.recentlyHit.clear()
  }

  // ── Online ────────────────────────────────────────────────────────────────

  find(id: number): Vehicle | undefined {
    return this.vehicles.find((vehicle) => vehicle.id === id)
  }

  get cars(): readonly Vehicle[] {
    return this.vehicles
  }

  get state(): CarState[] {
    return this.vehicles.map((vehicle) =>
      [vehicle.id, VEHICLE_KINDS.indexOf(vehicle.kind), vehicle.health, vehicle === this.driving || vehicle.isTaken ? 1 : 0, vehicle.pose])
  }

  /** Put up the cars of the computer that runs the match. */
  copy(cars: CarState[]) {
    this.clear()
    for (const [id, , health, taken, pose] of cars) {
      const vehicle = this.park(new Vector3(pose[0], pose[1], pose[2]), 0, id)
      vehicle.health = health
      vehicle.follow(pose)
      this.setTaken(vehicle, taken === 1)
    }
  }

  /** Someone else got into a car or out of it. */
  setTaken(vehicle: Vehicle, isTaken: boolean) {
    vehicle.isTaken = isTaken
    // Bots and bullets reach the driver, not the car around them.
    if (isTaken) this.deps.physics.seeThrough.add(vehicle.collider.handle)
    else this.deps.physics.seeThrough.delete(vehicle.collider.handle)
  }

  /** Blow up a car that was destroyed on the computer that runs the match. */
  blowUp(id: number) {
    const vehicle = this.find(id)
    if (vehicle) this.destroy(vehicle)
  }

  // ── Driving ───────────────────────────────────────────────────────────────

  /** Get in or out. Returns false if there is no car to get into. */
  toggle(): boolean {
    if (this.driving) {
      this.leave()
      return true
    }
    const vehicle = this.reachable
    if (!vehicle) return false
    if (this.link) this.link.askToDrive(vehicle.id)
    else this.board(vehicle)
    return true
  }

  board(vehicle: Vehicle) {
    const { player, cam, physics } = this.deps
    this.driving = vehicle
    vehicle.release()
    vehicle.body.wakeUp()
    player.board()
    // Enemies see and hit the driver, not the car around it.
    physics.seeThrough.add(vehicle.collider.handle)
    cam.startChase(vehicle.cameraYaw, vehicle.body)
    this.deps.showPlayer(false)
  }

  /** Get out on a side that is free. */
  leave() {
    const vehicle = this.driving
    if (!vehicle) return
    const { player, cam, physics } = this.deps
    const [w, h, l] = vehicle.kind.half
    const feet = player.capsuleBottomOffset - h + 0.15
    const sides: Array<[number, number, number]> = [[w + 0.7, feet, 0], [-w - 0.7, feet, 0], [0, feet, -l - 0.7], [0, feet, l + 0.7]]
    const free = sides.find(([x, y, z]) => {
      vehicle.placeBeside(x, y, z, _place)
      return !physics.overlapCapsule(_place, player.currentHalfHeight, player.currentRadius, player.body)
    })
    // With no side free, onto the roof.
    if (!free) _place.copy(vehicle.position).addScaledVector(UP, h + player.capsuleBottomOffset + 0.2)
    this.driving = null
    physics.seeThrough.delete(vehicle.collider.handle)
    cam.endChase()
    player.alight(_place)
    this.deps.showPlayer(true)
    this.deps.audio.setLoop('engine', 0)
    this.link?.onLeft(vehicle)
  }

  update(dt: number, input: InputManager, foes: readonly Combatant[]) {
    const { player } = this.deps
    for (const [someone, left] of this.recentlyHit) {
      if (left <= dt) this.recentlyHit.delete(someone)
      else this.recentlyHit.set(someone, left - dt)
    }
    this.tendStands(dt)
    for (const vehicle of [...this.vehicles]) {
      const isDriven = vehicle === this.driving
      vehicle.update(dt, isDriven ? readControls(input) : null)
      if (isDriven) player.ride(vehicle.placeBeside(0.35, 0.1, 0.1, _seat), vehicle.velocity)
      // Online, everyone deals with the car they drive.
      if (Math.abs(vehicle.speed) > HARMLESS_SPEED && (isDriven || !this.link)) this.runOver(vehicle, foes)
      if (vehicle.jolt > CRASH_JOLT) this.crash(vehicle)
      if (this.link?.isHost === false) continue
      if (vehicle.health <= 0 || vehicle.position.y < FALL_OUT_Y) this.destroy(vehicle)
    }
  }

  private runOver(vehicle: Vehicle, foes: readonly Combatant[]) {
    const { player, damage, audio } = this.deps
    for (const foe of foes) {
      if (!foe.alive || this.recentlyHit.has(foe) || !vehicle.isTouching(foe.position, 0.5, 0.8)) continue
      this.recentlyHit.set(foe, HIT_AGAIN)
      damage.applyDamage(foe, Math.round(Math.abs(vehicle.speed) * DAMAGE_PER_SPEED), player.team, player, carBlow(vehicle.velocity))
      audio.play('bodyHit', { position: foe.position, volume: 2.5, rate: 0.8 })
    }
  }

  private crash(vehicle: Vehicle) {
    const { audio, cam } = this.deps
    const force = vehicle.jolt - CRASH_JOLT
    this.wear(vehicle, force * CRASH_DAMAGE)
    audio.play('hitMetal', { position: vehicle.position, volume: clamp(1.5 + force * 0.5, 0, 4), rate: 0.5 })
    audio.play('landing', { position: vehicle.position, volume: 2, rate: 0.7 })
    if (vehicle === this.driving) cam.shake(clamp(force * 0.04, 0.05, 0.3))
  }

  /** A bullet hit something; returns true if it was a car. */
  shoot(colliderHandle: number, damage: number): boolean {
    const vehicle = this.vehicles.find(({ collider }) => collider.handle === colliderHandle)
    if (!vehicle) return false
    vehicle.wornBy = this.deps.player
    this.wear(vehicle, damage)
    return true
  }

  wear(vehicle: Vehicle, damage: number) {
    vehicle.health -= damage
    this.link?.onWorn(vehicle.id, damage)
    vehicle.body.wakeUp()
  }

  private destroy(vehicle: Vehicle) {
    if (vehicle === this.driving) {
      this.leave()
      this.throwOut(vehicle)
    }
    this.setTaken(vehicle, false)
    this.vehicles = this.vehicles.filter((other) => other !== vehicle)
    this.link?.onDestroyed(vehicle.id)
    const at = vehicle.position.clone()
    vehicle.dispose()
    if (at.y > FALL_OUT_Y) this.deps.explode(at, vehicle.wornBy ?? undefined)
  }

  /** The driver flies out of a car that blows up, on from how it moved. */
  private throwOut({ velocity, position }: Vehicle) {
    const { player } = this.deps
    _place.subVectors(player.position, position).setY(0)
    if (_place.lengthSq() > 0.01) _place.normalize().multiplyScalar(THROW_OUT[0])
    player.toss(_place.addScaledVector(velocity, 0.6).setY(Math.max(0, velocity.y) + THROW_OUT[1]))
  }

  /** The car whose engine is heard: the player's own, or the closest one someone else drives. */
  private nearestEngine(): { heard: Vehicle | null; loudness: number } {
    if (this.driving) return { heard: this.driving, loudness: 1 }
    let heard: Vehicle | null = null
    let nearest = ENGINE_RANGE
    for (const vehicle of this.vehicles) {
      if (!vehicle.isTaken) continue
      const distance = vehicle.position.distanceTo(this.deps.cam.three.position)
      if (distance < nearest) [heard, nearest] = [vehicle, distance]
    }
    return { heard, loudness: (1 - nearest / ENGINE_RANGE) ** 2 }
  }

  /** What follows the picture instead of the physics. */
  animate(dt: number, alpha: number) {
    const { audio, smoke } = this.deps
    for (const vehicle of this.vehicles) vehicle.interpolate(alpha)
    const { heard, loudness } = this.nearestEngine()
    const speed = Math.abs(heard?.speed ?? 0)
    // Falls back at each change of gear.
    const gear = speed < 5 ? speed / 5 : 0.45 + 0.55 * (((speed - 5) % 5.5) / 5.5)
    audio.setLoop('engine', heard && dt > 0 ? (0.5 + 0.3 * gear) * loudness : 0, 0.75 + gear * 1.1)

    this.smokeTimer -= dt
    if (this.smokeTimer > 0) return
    this.smokeTimer = 0.09
    for (const vehicle of this.vehicles) {
      if (vehicle.health > VEHICLE_HEALTH * SMOKE_BELOW) continue
      smoke?.spawn(vehicle.placeBeside(0, vehicle.kind.half[1] * 0.4, vehicle.kind.half[2] * 0.8, _place), {
        count: 1, life: [0.8, 1.5], speed: [0.5, 1.1], size: [0.5, 0.9], grow: 2.4, spread: 0.3, dir: UP, opacity: 0.55, gravity: -0.6, drag: 0.8,
      })
    }
  }
}

function readControls(input: InputManager) {
  const axis = (more: string, less: string) => Number(input.isDown(more)) - Number(input.isDown(less))
  return { throttle: axis('KeyW', 'KeyS'), steer: axis('KeyA', 'KeyD'), handbrake: input.isDown('Space') }
}
