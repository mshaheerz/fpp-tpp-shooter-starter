import { Vector3 } from 'three'
import { distXZ } from '../ai/enemyConstants'
import { carBlow, type Combatant, type DamageSystem } from '../ai/DamageSystem'
import type { NavGrid } from '../ai/NavGrid'
import type AudioManager from '../audio/AudioManager'
import type { CameraRig } from '../Camera'
import { clamp } from '../common/math'
import type { InputManager } from '../InputManager'
import type { MapLayout } from '../maps/layoutTypes'
import type { Stand } from '../maps/raceTrack'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Player } from '../Player'
import { FALL_OUT_Y } from '../player/movementConstants'
import type { Scene } from '../Scene'
import { OPEN_MAP_PLAY_AREA } from '../maps/mapScenes'
import { Gunner, type GunnerDeps } from './Gunner'
import { VEHICLE_KINDS, type VehicleKind } from './kinds'
import { Vehicle, type VehiclePose } from './Vehicle'
import { createVehicleModel } from './vehicleModel'

/** Which kinds are parked first on a map without room for all; the first one stands near the player. */
const PARKED = ['suv', 'tank', 'sports', 'armoured', 'pickup', 'race', 'truck', 'sedan', 'van']
  .map((model) => VEHICLE_KINDS.findIndex((kind) => kind.model === model))
/** Room (m) left free beside a parked one, ahead of it, and ahead of the barrel of a tank. */
const ROOM_BESIDE = 0.9
const ROOM_AHEAD = 0.4
const ROOM_BARREL = 2
/** How far apart they stand (m), and how close the first one is to the player. */
const GAP = 55
const FIRST_REACH = 35
const ENTER_REACH = 1.6
/** Cars at fixed places are back this long (s) after they blew up, and mend this much per second. */
const CAR_BACK = 6
const MENDING = 15
const CLEAR_OF_PLAYER = 5
/** Slower than this (m/s) doesn't hurt anyone. */
const HARMLESS_SPEED = 4
const DAMAGE_PER_SPEED = 9
/** Seconds before the same person can be hit again. */
const HIT_AGAIN = 0.7
/** A change of speed (m/s) within one step that counts as a crash. */
const CRASH_JOLT = 3.5
const CRASH_DAMAGE = 7
/** Heavier ones (kg) take less harm from a crash. */
const CRASH_MASS = 2000
/** An explosion at its side does this much damage, and none from this far (m) on. */
const BLAST_DAMAGE = 360
const BLAST_REACH = 5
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

export interface GarageDeps extends Pick<GunnerDeps, 'fireShell' | 'fireGun'> {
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
  private readonly recentlyHit = new Map<Combatant, number>()
  private smokeTimer = 0
  /** Fixed places for cars, by id, with the seconds until a car that blew up is back there. */
  private stands: Array<{ kind: VehicleKind; floor: Vector3; yaw: number; back: number }> = []
  /** The car the player drives. */
  driving: Vehicle | null = null
  /** Set during an online match. */
  link: GarageLink | null = null
  readonly gunner: Gunner

  constructor(private deps: GarageDeps) {
    this.gunner = new Gunner(deps)
    deps.player.shelter = (amount) => (this.driving ? this.shelter(this.driving, amount) : 0)
  }

  /** What a vehicle keeps from its driver of some damage, and suffers itself. */
  shelter(vehicle: Vehicle, amount: number): number {
    const taken = amount * vehicle.kind.shelter
    this.wear(vehicle, taken * vehicle.kind.armour)
    return taken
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
    // The second one, a tank, stands at the closest road.
    const closest = roads.reduce((best, { place }, i) => (distXZ(place, spawn) < distXZ(roads[best].place, spawn) ? i : best), 0)
    if (roads.length > 0) roads.unshift(...roads.splice(closest, 1))
    const yaw = Math.random() * Math.PI * 2
    const near = this.placeNear(nav, spawn, yaw)
    if (near) this.park(near, yaw)
    for (const { place, yaw } of roads) {
      if (this.vehicles.length >= PARKED.length) break
      if (this.vehicles.some(({ position }) => distXZ(position, place) < GAP)) continue
      const floor = this.freeFloor(place, yaw, this.nextKind)
      if (floor) this.park(floor, yaw)
    }
  }

  /** Park cars at fixed places, which always get a car again. */
  parkAt(places: readonly Stand[]) {
    this.clear()
    this.deps.physics.step(0)
    for (const { vehicle, x, z, yaw } of places) {
      const kind = VEHICLE_KINDS.find(({ model }) => model === vehicle)
      if (!kind) continue
      const floor = this.freeFloor(_place.set(x, 0, z), yaw, kind)
      if (!floor) continue
      this.park(floor, yaw, this.stands.length, kind)
      this.stands.push({ kind, floor, yaw, back: CAR_BACK })
    }
  }

  private tendStands(dt: number) {
    this.stands.forEach((stand, id) => {
      const vehicle = this.find(id)
      if (vehicle) {
        if (vehicle.health > 0) vehicle.health = Math.min(vehicle.kind.health, vehicle.health + MENDING * dt)
        return
      }
      stand.back -= dt
      if (stand.back > 0 || !this.freeFloor(stand.floor, stand.yaw, stand.kind) || distXZ(stand.floor, this.deps.player.position) < CLEAR_OF_PLAYER) return
      this.park(stand.floor, stand.yaw, id, stand.kind)
      stand.back = CAR_BACK
    })
  }

  private placeNear(nav: NavGrid, spawn: Vector3, yaw: number): Vector3 | null {
    for (let tries = 0; tries < 60; tries++) {
      const angle = Math.random() * Math.PI * 2
      const off = FIRST_REACH * (0.3 + 0.7 * Math.random())
      _place.set(spawn.x + Math.cos(angle) * off, spawn.y, spawn.z + Math.sin(angle) * off)
      const place = nav.nearestWalkable(_place, 4)
      const floor = place && this.freeFloor(place, yaw, this.nextKind)
      if (floor) return floor
    }
    return null
  }

  /** The ground at a place if it is level and nothing stands on it. */
  private freeFloor({ x, y, z }: Vector3, yaw: number, { half: [w, , l], cannon }: VehicleKind): Vector3 | null {
    const { physics } = this.deps
    const ground = physics.raycast({ x, y: y + 2.5, z }, { x: 0, y: -1, z: 0 }, 5)
    if (!ground || ground.normal.y < 0.97) return null
    const floor = new Vector3(ground.point.x, ground.point.y, ground.point.z)
    const isTaken = physics.overlapBox({ x, y: floor.y + 1.4, z }, { x: w + ROOM_BESIDE, y: 0.9, z: l + (cannon ? ROOM_BARREL : ROOM_AHEAD) }, undefined, yaw)
    return isTaken ? null : floor
  }

  private get nextKind(): VehicleKind {
    return VEHICLE_KINDS[PARKED[this.vehicles.length % PARKED.length]]
  }

  /** Without a kind, they take turns. */
  private park(floor: Vector3, yaw: number, id = this.vehicles.length, kind: VehicleKind = this.nextKind) {
    const vehicle = new Vehicle(this.deps.physics, kind, id, floor, yaw)
    this.vehicles.push(vehicle)
    this.deps.scene.add(vehicle.object)
    // Another colour after each round through the kinds.
    vehicle.setModel(createVehicleModel(kind, id / VEHICLE_KINDS.length))
    return vehicle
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
    for (const [id, kind, health, taken, pose] of cars) {
      const vehicle = this.park(new Vector3(pose[0], pose[1], pose[2]), 0, id, VEHICLE_KINDS[kind])
      vehicle.health = health
      vehicle.follow(pose)
      this.setTaken(vehicle, taken === 1)
    }
  }

  /** Someone else got into a car or out of it. */
  setTaken(vehicle: Vehicle, isTaken: boolean) {
    vehicle.isTaken = isTaken
    // Bots and bullets reach the driver, not the car around them.
    this.setSeeThrough(vehicle, isTaken)
  }

  private setSeeThrough({ colliders }: Vehicle, isSeeThrough: boolean) {
    const { seeThrough } = this.deps.physics
    for (const { handle } of colliders) {
      if (isSeeThrough) seeThrough.add(handle)
      else seeThrough.delete(handle)
    }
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
    const { player, cam } = this.deps
    this.driving = vehicle
    vehicle.release()
    vehicle.body.wakeUp()
    player.board()
    // Enemies see and hit the driver, not the car around it.
    this.setSeeThrough(vehicle, true)
    cam.startChase(vehicle.cameraYaw, vehicle.body, vehicle.kind.view)
    this.gunner.board(vehicle)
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
    this.setSeeThrough(vehicle, false)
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
      if (isDriven) this.gunner.update(dt, vehicle, input)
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
    this.wear(vehicle, force * CRASH_DAMAGE * Math.min(1, CRASH_MASS / vehicle.kind.mass))
    audio.play('hitMetal', { position: vehicle.position, volume: clamp(1.5 + force * 0.5, 0, 4), rate: 0.5 })
    audio.play('landing', { position: vehicle.position, volume: 2, rate: 0.7 })
    if (vehicle === this.driving) cam.shake(clamp(force * 0.04, 0.05, 0.3))
  }

  /** A bullet hit something; returns true if it was a car. */
  shoot(colliderHandle: number, damage: number): boolean {
    const vehicle = this.vehicles.find((other) => other.owns(colliderHandle))
    if (!vehicle) return false
    vehicle.wornBy = this.deps.player
    this.wear(vehicle, damage * vehicle.kind.armour)
    return true
  }

  /** Something exploded, and `source` gets the kills. */
  blast(center: Vector3, source: Combatant) {
    // The computer that runs the match sees the same explosion.
    if (this.link?.isHost === false) return
    for (const vehicle of this.vehicles) {
      const strength = 1 - vehicle.distanceTo(center) / BLAST_REACH
      if (strength <= 0) continue
      vehicle.wornBy = source
      this.wear(vehicle, BLAST_DAMAGE * strength)
    }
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
    for (const vehicle of this.vehicles) vehicle.interpolate(alpha, dt)
    const { heard, loudness } = this.nearestEngine()
    const speed = Math.abs(heard?.speed ?? 0)
    // Falls back at each change of gear.
    const gear = speed < 5 ? speed / 5 : 0.45 + 0.55 * (((speed - 5) % 5.5) / 5.5)
    audio.setLoop('engine', heard && dt > 0 ? (0.5 + 0.3 * gear) * loudness : 0, (0.75 + gear * 1.1) * (heard?.kind.pitch ?? 1))

    this.smokeTimer -= dt
    if (this.smokeTimer > 0) return
    this.smokeTimer = 0.09
    for (const vehicle of this.vehicles) {
      if (vehicle.health > vehicle.kind.health * SMOKE_BELOW) continue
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
