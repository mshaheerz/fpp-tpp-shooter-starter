import { InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, RingGeometry, SphereGeometry, Vector3, type Object3D } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Combatant } from '../ai/DamageSystem'
import type AudioManager from '../audio/AudioManager'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import { createThrowableModel, THROWABLE_RADIUS, THROWABLES, type ThrowableId } from './throwables'

const GRAVITY = 9.81
/** Share of the speed left after a bounce: away from the surface, and along it. */
const BOUNCE = 0.34
const SLIDE = 0.62
/** Slower than this (m/s) on the ground, it lies still. */
const REST_SPEED = 0.5
/** Its owner can't be in the way for this long (s). */
const CLEAR_TIME = 0.4
/** Bounces softer than this (m/s) make no sound. */
const LOUD_SPEED = 1.5

/** Something in the air: where it is and how fast. */
interface Flight {
  at: Vector3
  velocity: Vector3
  isResting: boolean
}

const _step = new Vector3()
const _normal = new Vector3()

/** One step of flying, bouncing and lying still. Returns how hard (m/s) it hit something. */
function fly(flight: Flight, dt: number, physics: PhysicsSystem, ownBody?: RAPIER.RigidBody): number {
  if (flight.isResting) return 0
  const { at, velocity } = flight
  velocity.y -= GRAVITY * dt
  const speed = velocity.length()
  const length = speed * dt
  if (length < 1e-6) return 0
  const hit = physics.raycast(at, _step.copy(velocity).divideScalar(speed), length + THROWABLE_RADIUS, ownBody)
  if (!hit) {
    at.addScaledVector(velocity, dt)
    return 0
  }
  _normal.set(hit.normal.x, hit.normal.y, hit.normal.z)
  at.set(hit.point.x, hit.point.y, hit.point.z).addScaledVector(_normal, THROWABLE_RADIUS + 0.002)
  const into = -velocity.dot(_normal)
  if (into <= 0) return 0
  // Along the surface, and back off it.
  velocity.addScaledVector(_normal, into).multiplyScalar(SLIDE).addScaledVector(_normal, into * BOUNCE)
  if (_normal.y > 0.7 && velocity.length() < REST_SPEED) flight.isResting = true
  return into
}

interface Thing extends Flight {
  id: ThrowableId
  object: Object3D
  age: number
  owner: Combatant
  ownBody?: RAPIER.RigidBody
}

export interface ThrownDeps {
  scene: Scene
  physics: PhysicsSystem
  audio: AudioManager
  /** Its time is up. */
  onEnd: (id: ThrowableId, at: Vector3, by: Combatant) => void
}

/** Grenades and smoke grenades on their way. */
export class Thrown {
  private things: Thing[] = []

  constructor(private deps: ThrownDeps) {}

  launch(id: ThrowableId, from: Vector3, velocity: Vector3, owner: Combatant, ownBody?: RAPIER.RigidBody) {
    const object = createThrowableModel(id)
    object.position.copy(from)
    this.deps.scene.add(object)
    this.things.push({ id, object, at: from.clone(), velocity: velocity.clone(), isResting: false, age: 0, owner, ownBody })
  }

  update(dt: number) {
    if (dt <= 0) return
    const { physics, audio, onEnd } = this.deps
    this.things = this.things.filter((thing) => {
      thing.age += dt
      const blow = fly(thing, dt, physics, thing.age < CLEAR_TIME ? thing.ownBody : undefined)
      if (blow > LOUD_SPEED) audio.play('shell', { position: thing.at, volume: Math.min(5, 1.5 + blow * 0.4), rate: 0.55 })
      thing.object.position.copy(thing.at)
      if (!thing.isResting) {
        const turn = thing.velocity.length() * dt * 2.2
        thing.object.rotation.x += turn
        thing.object.rotation.z += turn * 0.6
      }
      if (thing.age < THROWABLES[thing.id].fuse) return true
      thing.object.removeFromParent()
      onEnd(thing.id, thing.at, thing.owner)
      return false
    })
  }

  clear() {
    for (const { object } of this.things) object.removeFromParent()
    this.things = []
  }
}

const DOTS = 40
const DOT_TIME = 0.045
const STEP = 1 / 60
const _matrix = new Matrix4()
const HIDDEN = new Matrix4().makeScale(0, 0, 0)

/** Dots along the way that something would fly up to its first bounce, and a ring there. */
export class ThrowPath {
  readonly object = new InstancedMesh(new SphereGeometry(0.022, 8, 6), new MeshBasicMaterial({ color: 0xd8fff4, transparent: true, opacity: 0.9, depthWrite: false }), DOTS)
  private readonly ring = new Mesh(new RingGeometry(0.22, 0.3, 28), new MeshBasicMaterial({ color: 0x3fe6c0, transparent: true, opacity: 0.8, depthWrite: false }))

  constructor(private physics: PhysicsSystem) {
    this.object.frustumCulled = false
    this.object.visible = false
    this.object.add(this.ring)
  }

  show(from: Vector3, velocity: Vector3, ownBody: RAPIER.RigidBody) {
    const flight: Flight = { at: from.clone(), velocity: velocity.clone(), isResting: false }
    let shown = 0
    let time = 0
    let landed = false
    while (shown < DOTS && !landed) {
      // The first few would be in front of the eye.
      if (time >= DOT_TIME * (shown + 2)) {
        // About as large on the screen wherever they are.
        const size = Math.max(0.7, from.distanceTo(flight.at) * 0.4)
        this.object.setMatrixAt(shown++, _matrix.makeScale(size, size, size).setPosition(flight.at))
      }
      landed = fly(flight, STEP, this.physics, ownBody) > 0
      time += STEP
    }
    for (let i = shown; i < DOTS; i++) this.object.setMatrixAt(i, HIDDEN)
    this.object.instanceMatrix.needsUpdate = true
    this.ring.visible = landed
    if (landed) {
      this.ring.scale.setScalar(Math.max(1, from.distanceTo(flight.at) * 0.14))
      this.ring.position.copy(flight.at)
      this.ring.lookAt(_step.copy(flight.at).add(_normal))
    }
    this.object.visible = true
  }

  hide() {
    this.object.visible = false
  }
}
