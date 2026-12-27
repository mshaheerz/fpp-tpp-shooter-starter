import { Frustum, Group, Matrix4, type Camera, type Object3D, Vector3 } from 'three'
import type { Combatant } from '../ai/DamageSystem'
import type { SoftSpawn } from '../maps/layoutTypes'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import { settings, watchSettings } from '../settings'
import type { Vehicle } from '../vehicle/Vehicle'
import { hang, type Hanging } from './HangingThings'
import { layDown, shapeTyre, type Loose } from './LooseThings'
import { STEP, type Pusher, type Wind } from './PointCloth'

const TYRE_MODEL = './assets/real/tyre.glb'
/** Cloth farther than this (m) from the eyes stands still, and so does what is out of the picture. */
const VISIBLE = 70
/** This close (m) it moves even behind the player, because its shadow may be in the picture. */
const CLOSE = 6
/** After a slow picture, don't try to catch up on more steps than this. */
const MAX_STEPS = 2
const PERSON_RADIUS = 0.34
/** From the middle of someone standing to the feet (m). */
const FEET = 0.9

const _frustum = new Frustum()
const _view = new Matrix4()
const _place = new Vector3()

/** What a car needs to have for pushing things away. */
type Car = Pick<Vehicle, 'position' | 'velocity' | 'kind' | 'placeBeside'>
type Person = Pick<Combatant, 'position' | 'velocity' | 'bodyTop' | 'alive'>

/**
 * Cloth, ropes and what lies around on the current map. All of it is only
 * for the eyes: it gives way to everyone, and each computer online moves its own.
 */
export class SoftThings {
  readonly object = new Group()
  private hanging: Hanging[] = []
  private loose: Loose[] = []
  private time = 0
  private rest = 0
  private strength = 1
  private isOn = settings.softThings
  private readonly pushers: Pusher[] = []
  /** Increases with every map, so that a slow download can't put things on the next one. */
  private turn = 0

  constructor(private readonly physics: PhysicsSystem, private readonly scene: Scene) {
    scene.add(this.object)
    physics.afterStep.add((dt) => {
      if (!this.isOn) return
      for (const thing of this.loose) {
        thing.afterStep(dt)
        thing.kick(this.pushers)
      }
    })
    watchSettings(({ softThings }) => {
      if (softThings === this.isOn) return
      this.isOn = softThings
      for (const thing of this.loose) thing.setEnabled(softThings)
    })
  }

  /** Gusts that travel over the map. */
  private readonly wind: Wind = (x, y, z, out) => {
    const { time, strength } = this
    const gust = 0.62 + 0.3 * Math.sin(time * 0.7 - x * 0.09) + 0.2 * Math.sin(time * 1.9 + z * 0.2 - x * 0.3)
    const speed = 4.2 * strength * gust
    out[0] = speed
    out[1] = 0.7 * Math.sin(time * 2.6 - x * 1.7 + y * 2.1) * strength
    out[2] = speed * 0.35 + 1.9 * Math.sin(time * 4.1 - x * 2.3 + y * 1.3 + z * 0.8) * strength
  }

  /** Swap in what is on the next map. */
  async setMap(spawns: SoftSpawn[] = []) {
    const turn = ++this.turn
    this.clear()
    if (!spawns.length) return
    let tyre: Object3D | null = null
    if (spawns.some(({ kind }) => kind === 'tyre' || kind === 'swing')) {
      tyre = await this.scene.loadModel(TYRE_MODEL)
      if (turn !== this.turn) return
    }
    const makeTyre = () => shapeTyre(tyre!)
    for (const spawn of spawns) {
      const hanging = hang(spawn, this.wind, makeTyre)
      if (hanging.length) {
        this.hanging.push(...hanging)
        this.object.add(...hanging.map(({ object }) => object))
        continue
      }
      const loose = await layDown(this.physics, spawn, makeTyre)
      if (!loose) continue
      if (turn !== this.turn) return loose.dispose()
      loose.setEnabled(this.isOn)
      this.loose.push(loose)
      this.object.add(loose.object)
    }
  }

  /** Put everything back that was kicked away, for a new session. */
  reset() {
    for (const thing of this.loose) thing.reset()
  }

  private clear() {
    for (const thing of this.hanging) thing.dispose()
    for (const thing of this.loose) thing.dispose()
    this.hanging = []
    this.loose = []
    this.object.clear()
  }

  /** `strength` of the wind is 1 on a usual day. */
  update(dt: number, camera: Camera, people: Iterable<Person>, cars: Iterable<Car>, strength: number) {
    if (!this.isOn || dt <= 0 || (!this.hanging.length && !this.loose.length)) return
    this.strength = strength
    this.rest += dt
    const steps = Math.min(MAX_STEPS, Math.floor(this.rest / STEP))
    this.rest = steps === MAX_STEPS ? 0 : this.rest - steps * STEP
    this.gather(people, cars)
    const eyes = camera.position
    _frustum.setFromProjectionMatrix(_view.copy(camera.matrixWorld).invert().premultiply(camera.projectionMatrix))
    for (const thing of this.hanging) {
      const distance = thing.reach.center.distanceTo(eyes)
      if (distance > VISIBLE || (distance > thing.reach.radius + CLOSE && !_frustum.intersectsSphere(thing.reach))) continue
      thing.meet(this.pushers)
      const { time } = this
      for (let i = 0; i < steps; i++) {
        this.time += STEP
        thing.step(this.wind)
      }
      this.time = time
      thing.draw(this.rest / STEP)
    }
    this.time += steps * STEP
    for (const thing of this.loose) thing.draw(this.physics.alpha)
  }

  private gather(people: Iterable<Person>, cars: Iterable<Car>) {
    this.pushers.length = 0
    for (const { position, velocity, bodyTop, alive } of people) {
      if (alive) this.pushers.push({ x: position.x, z: position.z, vx: velocity.x, vz: velocity.z, bottom: position.y - FEET, top: position.y + bodyTop + 0.08, radius: PERSON_RADIUS })
    }
    // Round ones in a row, from the back of the car to its front.
    for (const car of cars) {
      const { half: [wide, high, long] } = car.kind
      const speed = car.velocity.length()
      const rest = long - wide
      const count = Math.ceil(rest / wide) + 1
      for (let i = 0; i < count; i++) {
        const { x, y, z } = car.placeBeside(0, 0, -rest + (2 * rest * i) / (count - 1), _place)
        this.pushers.push({ x, z, bottom: y - high - 0.3, top: y + high, radius: wide, speed })
      }
    }
  }

  /** A bullet that flew `length` metres. */
  shoot(from: Vector3, direction: Vector3, length: number) {
    if (this.isOn) for (const thing of [...this.hanging, ...this.loose]) thing.shoot(from, direction, length)
  }

  /** `speedAt` gives the speed (m/s) by the distance from an explosion. */
  blast(center: Vector3, speedAt: (distance: number) => number) {
    if (this.isOn) for (const thing of [...this.hanging, ...this.loose]) thing.blast(center, speedAt)
  }
}
