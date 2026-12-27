import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, Group, Mesh, Quaternion, Vector3, type Object3D } from 'three'
import { clamp } from '../common/math'
import type { SoftSpawn } from '../maps/layoutTypes'
import { bag } from '../maps/realistic/makers'
import { build, Shape } from '../maps/realistic/Shape'
import { SOFT_GROUPS, type PhysicsSystem } from '../PhysicsSystem'
import type { Pusher } from './PointCloth'

/** How a kind of thing gives way when it is hit. */
interface Give {
  /** Share by which it is pressed flat for each m/s of a hit. */
  perSpeed: number
  most: number
  /** How fast it goes back into shape, and how much it wobbles while it does. */
  spring: number
  damping: number
}

/** Half the length, height and depth (m) of a sandbag. */
const BAG = { half: new Vector3(0.29, 0.09, 0.18), mass: 18, give: { perSpeed: 0.07, most: 0.3, spring: 90, damping: 16 } }
/** Rubber bounces and wobbles; sand doesn't. */
const TYRE = { radius: 0.36, halfWidth: 0.1, mass: 9, give: { perSpeed: 0.05, most: 0.22, spring: 900, damping: 9 } }
/** Bullets that pass this close (m) to the middle hit it. */
const BULLET_REACH = 0.24
const BULLET_SPEED = 1.6
/** How fast (m/s) feet push it away for each metre that they are too close, and how fast at most. */
const KICK = { perMeter: 16, bag: 2.4, tyre: 4.5, up: 0.25 }

const _speed = new Vector3()
const _change = new Vector3()
const _turn = new Quaternion()
const _offset = new Vector3()

/** The model of a tyre, lying flat with its middle at the origin. */
export function shapeTyre(model: Object3D): Object3D {
  const own = model.clone(true)
  own.traverse((node) => { node.castShadow = node.receiveShadow = true })
  const bounds = new Box3().setFromObject(own, true)
  const size = bounds.getSize(new Vector3())
  const middle = bounds.getCenter(new Vector3())
  own.position.sub(middle)
  const holder = new Group().add(own)
  // The model stands, with its axle along x.
  holder.scale.set((TYRE.halfWidth * 2) / size.x, (TYRE.radius * 2) / size.y, (TYRE.radius * 2) / size.z)
  const flat = new Group().add(holder)
  flat.rotation.z = Math.PI / 2
  return new Group().add(flat)
}

let bagModel: Promise<Group> | null = null
const loadBag = () => bagModel ??= (async () => {
  const { x, y, z } = BAG.half
  const shape = new Shape()
  // Tied at one end.
  shape.add('sack', 0xe6d9b8, bag(x * 2, y * 2.1, z * 2))
  return build(shape, 1)
})()

/**
 * A sandbag or a tyre that lies around. The engine moves it like any solid thing,
 * and how it gives way is only drawn: a bag that the engine bends itself takes it
 * several milliseconds on every step.
 */
class Loose {
  readonly object = new Group()
  private readonly body: RAPIER.RigidBody
  private readonly give: Give
  /** How close (m) someone's side comes to its middle before it is pushed. */
  private readonly room: number
  private readonly topKick: number
  private readonly home: { at: Vector3; turn: Quaternion }
  private readonly from = new Vector3()
  private readonly to = new Vector3()
  private readonly fromTurn = new Quaternion()
  private readonly toTurn = new Quaternion()
  private readonly lastSpeed = new Vector3()
  /** Which of its own axes is pressed, how much, and how fast that changes. */
  private axis: 'x' | 'y' | 'z' = 'y'
  private pressed = 0
  private pressing = 0
  private isStill = false

  constructor(private readonly physics: PhysicsSystem, { kind, x, y = 0, z, rotY = 0 }: SoftSpawn, model: Object3D) {
    const isBag = kind === 'bag'
    const { mass, give } = isBag ? BAG : TYRE
    this.give = give
    this.room = isBag ? 0.2 : 0.3
    this.topKick = isBag ? KICK.bag : KICK.tyre
    const half = isBag ? BAG.half.y : TYRE.halfWidth
    this.home = { at: new Vector3(x, y + half, z), turn: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), rotY) }
    this.object.add(model)
    const { world } = physics
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setLinearDamping(0.6).setAngularDamping(isBag ? 2.5 : 0.6)
      // Never pushes back: online, it may lie somewhere else for each player.
      .setDominanceGroup(-1))
    const edge = 0.04
    const shape = isBag
      ? RAPIER.ColliderDesc.roundCuboid(BAG.half.x - edge, BAG.half.y - edge, BAG.half.z - edge, edge)
      : RAPIER.ColliderDesc.roundCylinder(TYRE.halfWidth - edge, TYRE.radius - edge, edge)
    world.createCollider(shape.setMass(mass).setFriction(isBag ? 1 : 0.8).setRestitution(isBag ? 0 : 0.55).setCollisionGroups(SOFT_GROUPS), this.body)
    this.reset()
  }

  /** Put it back where the map has it. */
  reset() {
    const { at, turn } = this.home
    this.body.setTranslation(at, true)
    this.body.setRotation(turn, true)
    this.body.setLinvel({ x: 0, y: 0, z: 0 }, true)
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
    this.lastSpeed.set(0, 0, 0)
    this.from.copy(at)
    this.to.copy(at)
    this.fromTurn.copy(turn)
    this.toTurn.copy(turn)
    this.pressed = this.pressing = 0
    this.isStill = false
    this.draw(1)
  }

  setEnabled(isEnabled: boolean) {
    this.body.setEnabled(isEnabled)
  }

  /** Push it out of the way of whoever walks into it. */
  kick(pushers: readonly Pusher[]) {
    const { x, y, z } = this.to
    for (const pusher of pushers) {
      if (y < pusher.bottom - 0.05 || y > pusher.top) continue
      const [dx, dz] = [x - pusher.x, z - pusher.z]
      const flat = Math.hypot(dx, dz)
      const tooClose = pusher.radius + this.room - flat
      if (tooClose <= 0 || flat < 1e-4) continue
      const wanted = Math.min(this.topKick, tooClose * KICK.perMeter)
      const speed = this.body.linvel()
      const missing = wanted - (speed.x * dx + speed.z * dz) / flat
      if (missing <= 0) continue
      this.body.setLinvel({ x: speed.x + (dx / flat) * missing, y: speed.y + missing * KICK.up, z: speed.z + (dz / flat) * missing }, true)
    }
  }

  afterStep(dt: number) {
    if (this.body.isSleeping() && this.isStill) return
    this.from.copy(this.to)
    this.fromTurn.copy(this.toTurn)
    const [at, turn, speed] = [this.body.translation(), this.body.rotation(), this.body.linvel()]
    this.to.set(at.x, at.y, at.z)
    this.toTurn.set(turn.x, turn.y, turn.z, turn.w)
    _speed.set(speed.x, speed.y, speed.z)
    const hit = _change.subVectors(_speed, this.lastSpeed).length()
    this.lastSpeed.copy(_speed)
    // Falling changes the speed a little on every step; that is no hit.
    if (hit > 0.6) this.press(_change, hit)
    const { spring, damping } = this.give
    this.pressing += (-spring * this.pressed - damping * this.pressing) * dt
    this.pressed += this.pressing * dt
    this.isStill = this.body.isSleeping() && Math.abs(this.pressed) < 0.002
    if (this.isStill) this.pressed = this.pressing = 0
  }

  /** Flatten it along the one of its axes that the hit came from. */
  private press(change: Vector3, hit: number) {
    _change.copy(change).applyQuaternion(_turn.copy(this.toTurn).invert())
    const [x, y, z] = [Math.abs(_change.x), Math.abs(_change.y), Math.abs(_change.z)]
    this.axis = y >= x && y >= z ? 'y' : x > z ? 'x' : 'z'
    this.pressed = Math.max(this.pressed, clamp(hit * this.give.perSpeed, 0, this.give.most))
    this.pressing = 0
  }

  draw(alpha: number) {
    this.object.position.lerpVectors(this.from, this.to, alpha)
    this.object.quaternion.slerpQuaternions(this.fromTurn, this.toTurn, alpha)
    this.object.scale.setScalar(1 + this.pressed * 0.45)
    this.object.scale[this.axis] = 1 - this.pressed
  }

  shoot(from: Vector3, direction: Vector3, length: number) {
    const along = _offset.subVectors(this.to, from).dot(direction)
    if (along < 0 || along > length + BULLET_REACH) return
    const passed = _offset.copy(from).addScaledVector(direction, along)
    if (passed.distanceTo(this.to) > BULLET_REACH) return
    const push = this.body.mass() * BULLET_SPEED
    this.body.applyImpulseAtPoint({ x: direction.x * push, y: direction.y * push + push * 0.2, z: direction.z * push }, passed, true)
  }

  blast(center: Vector3, speedAt: (distance: number) => number) {
    _offset.subVectors(this.to, center)
    const speed = speedAt(_offset.length())
    if (speed <= 0) return
    _offset.y = Math.max(_offset.y, 0) + 0.5 * Math.hypot(_offset.x, _offset.z) + 0.2
    _offset.setLength(speed * this.body.mass())
    this.body.applyImpulse(_offset, true)
    const spin = speed * 0.12
    this.body.applyTorqueImpulse({ x: _offset.z * 0.02 * spin, y: 0, z: -_offset.x * 0.02 * spin }, true)
  }

  dispose() {
    this.physics.world.removeRigidBody(this.body)
  }
}
export type { Loose }

/** Null for things that hang. */
export async function layDown(physics: PhysicsSystem, spawn: SoftSpawn, makeTyre: () => Object3D): Promise<Loose | null> {
  if (spawn.kind === 'tyre') return new Loose(physics, spawn, makeTyre())
  if (spawn.kind !== 'bag') return null
  const model = (await loadBag()).clone(true)
  model.traverse((node) => { if ((node as Mesh).isMesh) node.castShadow = node.receiveShadow = true })
  return new Loose(physics, spawn, model)
}
