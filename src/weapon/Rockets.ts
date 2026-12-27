import { CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Vector3 } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Combatant } from '../ai/DamageSystem'
import type { SpriteFxSystem } from '../particle/SpriteFxSystem'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'

const SPEED = 55
/** The shell of a tank. */
export const SHELL_SPEED = 120
/** Seconds until a rocket that hits nothing blows up. */
const LIFE = 5
/** Metres between puffs of smoke. */
const PUFF_SPACING = 0.9

const FORWARD = new Vector3(0, 0, 1)
const body = new CylinderGeometry(0.035, 0.035, 0.42, 10).rotateX(Math.PI / 2)
const flame = new CylinderGeometry(0.05, 0.01, 0.3, 10).rotateX(Math.PI / 2).translate(0, 0, -0.34)
const steel = new MeshStandardMaterial({ color: 0x4c5438, roughness: 0.6, metalness: 0.3 })
const fire = new MeshBasicMaterial({ color: 0xffc46b })

interface Rocket {
  object: Group
  /** Where it is; `object` starts at the muzzle and joins this line. */
  at: Vector3
  direction: Vector3
  /** From the line of flight to the muzzle, fading out. */
  offset: Vector3
  age: number
  sincePuff: number
  owner: Combatant
  speed: number
  ownBody?: RAPIER.RigidBody
}

export interface RocketDeps {
  scene: Scene
  physics: PhysicsSystem
  smoke: () => SpriteFxSystem | null
  explode: (at: Vector3, by: Combatant) => void
}

/** Rockets in the air. They fly along the line of sight and blow up on the first thing they meet. */
export class Rockets {
  private flying: Rocket[] = []

  constructor(private deps: RocketDeps) {}

  /** `from` is where the line of sight starts, `muzzle` where the rocket is seen to leave. */
  launch(from: Vector3, direction: Vector3, muzzle: Vector3, owner: Combatant, ownBody?: RAPIER.RigidBody, speed = SPEED) {
    const object = new Group()
    object.add(new Mesh(body, steel), new Mesh(flame, fire))
    object.quaternion.setFromUnitVectors(FORWARD, direction)
    object.position.copy(muzzle)
    this.deps.scene.add(object)
    this.flying.push({
      object, at: from.clone(), direction: direction.clone(), offset: muzzle.clone().sub(from), age: 0, sincePuff: 0, owner, speed, ownBody,
    })
  }

  update(dt: number) {
    if (dt <= 0) return
    this.flying = this.flying.filter((rocket) => this.fly(rocket, dt))
  }

  private fly(rocket: Rocket, dt: number): boolean {
    const { at, direction, object, offset } = rocket
    const step = rocket.speed * dt
    const hit = this.deps.physics.raycast(at, direction, step + 0.2, rocket.ownBody)
    rocket.age += dt
    if (hit || rocket.age > LIFE) {
      // A little in front of the surface, which would otherwise shelter everyone.
      if (hit) at.set(hit.point.x, hit.point.y, hit.point.z).addScaledVector(direction, -0.25)
      object.removeFromParent()
      this.deps.explode(at, rocket.owner)
      return false
    }
    at.addScaledVector(direction, step)
    offset.multiplyScalar(Math.exp(-5 * dt))
    object.position.copy(at).add(offset)
    rocket.sincePuff += step
    if (rocket.sincePuff >= PUFF_SPACING) {
      rocket.sincePuff = 0
      this.deps.smoke()?.spawn(object.position, {
        count: 1, life: [0.5, 1.1], speed: [0.1, 0.4], size: [0.16, 0.28], grow: 3, spread: 0.6, opacity: 0.45, gravity: -0.1, drag: 1.5,
      })
    }
    return true
  }

  clear() {
    for (const { object } of this.flying) object.removeFromParent()
    this.flying = []
  }
}
