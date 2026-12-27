import { Mesh, MeshBasicMaterial, RingGeometry, Vector3, type InterleavedBufferAttribute, type Object3D } from 'three'
import { Line2 } from 'three/examples/jsm/lines/Line2.js'
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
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
  /** Seconds until its time is up. */
  left: number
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

  launch(id: ThrowableId, from: Vector3, velocity: Vector3, owner: Combatant, ownBody?: RAPIER.RigidBody, left = THROWABLES[id].fuse) {
    const object = createThrowableModel(id)
    object.position.copy(from)
    this.deps.scene.add(object)
    this.things.push({ id, object, at: from.clone(), velocity: velocity.clone(), isResting: false, left, age: 0, owner, ownBody })
  }

  update(dt: number) {
    if (dt <= 0) return
    const { physics, audio, onEnd } = this.deps
    this.things = this.things.filter((thing) => {
      thing.age += dt
      thing.left -= dt
      const blow = fly(thing, dt, physics, thing.age < CLEAR_TIME ? thing.ownBody : undefined)
      if (blow > LOUD_SPEED) audio.play('shell', { position: thing.at, volume: Math.min(5, 1.5 + blow * 0.4), rate: 0.55 })
      thing.object.position.copy(thing.at)
      if (!thing.isResting) {
        const turn = thing.velocity.length() * dt * 2.2
        thing.object.rotation.x += turn
        thing.object.rotation.z += turn * 0.6
      }
      if (thing.left > 0) return true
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

/** The line has this many pieces, each for so many seconds of the flight. */
const PIECES = 64
const STEP = 1 / 60
const STEPS_PER_PIECE = 2
/** The beginning (s) would be in front of the eye. */
const SKIPPED = 0.05
const RED = 0xff2a1c

/** A red line along the way that something would fly up to its first bounce, and a ring there. */
export class ThrowPath {
  readonly object = new Line2(new LineGeometry(), new LineMaterial({ color: RED, linewidth: 3, transparent: true, opacity: 0.9, depthWrite: false, fog: false, toneMapped: false }))
  private readonly ring = new Mesh(new RingGeometry(0.2, 0.3, 28), new MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.85, depthWrite: false, fog: false, toneMapped: false }))

  constructor(private physics: PhysicsSystem) {
    this.object.geometry.setPositions(new Float32Array((PIECES + 1) * 3))
    this.object.frustumCulled = false
    this.object.visible = false
    this.object.add(this.ring)
  }

  show(from: Vector3, velocity: Vector3, ownBody: RAPIER.RigidBody) {
    const flight: Flight = { at: from.clone(), velocity: velocity.clone(), isResting: false }
    fly(flight, SKIPPED, this.physics, ownBody)
    const { data } = this.object.geometry.getAttribute('instanceStart') as InterleavedBufferAttribute
    let pieces = 0
    let landed = false
    while (pieces < PIECES && !landed) {
      flight.at.toArray(data.array, pieces * 6)
      for (let i = 0; i < STEPS_PER_PIECE && !landed; i++) landed = fly(flight, STEP, this.physics, ownBody) > 0
      flight.at.toArray(data.array, pieces * 6 + 3)
      pieces++
    }
    data.needsUpdate = true
    this.object.geometry.instanceCount = pieces
    this.ring.visible = landed
    if (landed) {
      this.ring.scale.setScalar(Math.max(1, from.distanceTo(flight.at) * 0.1))
      this.ring.position.copy(flight.at)
      this.ring.lookAt(_step.copy(flight.at).add(_normal))
    }
    this.object.visible = true
  }

  hide() {
    this.object.visible = false
  }
}
