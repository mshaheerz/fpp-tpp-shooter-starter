import RAPIER from '@dimforge/rapier3d-compat'
import type { BufferGeometry, Matrix4 } from 'three'
import { Vector3 } from 'three'
import { dlog } from './debug/log'

/**
 * What bumps into what: the groups something is in, and those it touches. The
 * map, props and cars are in all of them, so only these need any.
 */
const groups = (memberships: number, filter: number) => (memberships << 16 | filter) >>> 0
const MAP = 1
const BODY = 2
const CHARACTER = 4
const LOOSE = 8
const SOFT = 16
/** The parts of dead bodies. The living walk through them. */
export const BODY_GROUPS = groups(BODY, MAP | BODY | SOFT)
/** Things that lie around and only touch the map, like a dropped gun. */
export const LOOSE_GROUPS = groups(LOOSE, MAP)
/** Sandbags and tyres. The living kick them away without touching them, which would slow them down. */
export const SOFT_GROUPS = groups(SOFT, MAP | BODY | SOFT)
/** Cars also only throw them out of the way. */
export const VEHICLE_GROUPS = groups(0xffff, 0xffff & ~SOFT)
const CHARACTER_GROUPS = groups(CHARACTER, 0xffff)
/** For looking and shooting: everything but dead bodies, what they dropped, and soft things. */
export const SOLID = groups(0xffff, 0xffff & ~(BODY | LOOSE | SOFT))

export interface HitInfo {
  point: { x: number; y: number; z: number }
  normal: { x: number; y: number; z: number }
  toi: number
  colliderHandle: number
}

/**
 * Thin wrapper over a Rapier 3D world.
 *
 * Conventions:
 *   - Y is up. 1 unit = 1 meter. Gravity = -9.81 m/s².
 *   - Static (map) colliders are Trimesh, no rigidbody.
 *   - Player capsule is a Dynamic rigidbody with locked rotations (gravity + impulses only).
 */
export class PhysicsSystem {
  readonly world: RAPIER.World
  readonly eventQueue: RAPIER.EventQueue

  /** Colliders that enemies look and shoot through, such as the car the player drives. */
  readonly seeThrough = new Set<number>()
  /** Colliders of vehicles, which take no marks of bullets because they drive away from under them. */
  readonly vehicles = new Set<number>()

  /** Called after every step with its length in seconds. */
  readonly afterStep = new Set<(dt: number) => void>()
  /** How far the picture is between the last two steps, from 0 to 1. */
  alpha = 1

  /** Map mesh-userdata pointer → THREE matrix; useful for hit lookups (filled later). */
  private constructor() {
    this.world = new RAPIER.World({ x: 0, y: -9.81, z: 0 })
    // Newer versions start at 2 cm, and then the front of a step stops the player before they can go up.
    this.world.integrationParameters.normalizedPredictionDistance = 0.002
    this.eventQueue = new RAPIER.EventQueue(true)
  }

  static async init(): Promise<PhysicsSystem> {
    await RAPIER.init()
    const sys = new PhysicsSystem()
    dlog('[physics] ready')
    return sys
  }

  /**
   * Dynamic capsule for the player. Rotations are locked so the capsule never
   * tips over — yaw is read from the camera, not from physics.
   *
   * Returns both the body and its collider so callers can resize the capsule at
   * runtime (crouch, live height tuning) via `collider.setHalfHeight()` /
   * `collider.setRadius()`.
   */
  createCapsule(
    pos: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number,
  ): { body: RAPIER.RigidBody; collider: RAPIER.Collider } {
    const desc = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(pos.x, pos.y, pos.z)
      .lockRotations()
      .setLinearDamping(0)
      .setCanSleep(false)
      // Fast falls and sprints could otherwise skip through thin map surfaces.
      .setCcdEnabled(true)
    const body = this.world.createRigidBody(desc)
    // Zero friction against everything, or rubbing along walls slows jumps.
    const colliderDesc = RAPIER.ColliderDesc.capsule(halfHeight, radius)
      .setFriction(0)
      .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Min)
      .setCollisionGroups(CHARACTER_GROUPS)
      .setRestitution(0)
    const collider = this.world.createCollider(colliderDesc, body)
    return { body, collider }
  }

  /**
   * Static trimesh collider built from a Three.js BufferGeometry, with the mesh's
   * world matrix baked into the vertex positions (so we don't need a rigidbody pose).
   */
  createTrimeshCollider(geom: BufferGeometry, matrixWorld: Matrix4): RAPIER.Collider | null {
    const posAttr = geom.getAttribute('position')
    if (!posAttr) return null
    const idxAttr = geom.getIndex()
    const verts = new Float32Array(posAttr.count * 3)
    const v = new Vector3()
    for (let i = 0; i < posAttr.count; i++) {
      v.set(posAttr.getX(i), posAttr.getY(i), posAttr.getZ(i)).applyMatrix4(matrixWorld)
      verts[i * 3 + 0] = v.x
      verts[i * 3 + 1] = v.y
      verts[i * 3 + 2] = v.z
    }
    let indices: Uint32Array
    if (idxAttr) {
      indices = new Uint32Array(idxAttr.count)
      for (let i = 0; i < idxAttr.count; i++) indices[i] = idxAttr.getX(i)
    } else {
      indices = new Uint32Array(posAttr.count)
      for (let i = 0; i < posAttr.count; i++) indices[i] = i
    }
    return this.createTrimesh(verts, indices)
  }

  /** Static map collider from triangles in world coordinates. */
  createTrimesh(vertices: Float32Array, indices: Uint32Array): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices).setFriction(0.4).setRestitution(0)
    return this.world.createCollider(desc)
  }

  /**
   * Casts a ray. `excludeBody` lets the player ignore self-collisions for the
   * crosshair shot. Returns null if nothing was hit within `maxToi`.
   */
  raycast(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    maxToi = 200,
    excludeBody?: RAPIER.RigidBody,
    accepts?: (collider: RAPIER.Collider) => boolean,
  ): HitInfo | null {
    const ray = new RAPIER.Ray(origin, dir)
    const hit = this.world.castRayAndGetNormal(
      ray,
      maxToi,
      true,
      undefined,
      SOLID,
      undefined,
      excludeBody,
      accepts,
    )
    if (!hit) return null
    const p = ray.pointAt(hit.timeOfImpact)
    return {
      point: { x: p.x, y: p.y, z: p.z },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
      toi: hit.timeOfImpact,
      colliderHandle: hit.collider.handle,
    }
  }

  /** Whether a collider is part of a character, which are the only capsules. */
  isCharacter(colliderHandle: number): boolean {
    return this.world.getCollider(colliderHandle)?.shapeType() === RAPIER.ShapeType.Capsule
  }

  /** Like `raycast`, but passes through characters, which are the only capsules. */
  raycastMap(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    maxToi: number,
  ): HitInfo | null {
    return this.raycast(origin, dir, maxToi, undefined, (collider) =>
      collider.shapeType() !== RAPIER.ShapeType.Capsule && !this.seeThrough.has(collider.handle))
  }

  /**
   * Shapecast a sphere along `dir` from `origin`. Used by the TPP camera to
   * back off when it would clip through a wall.
   */
  spherecast(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    radius: number,
    maxToi: number,
    excludeBody?: RAPIER.RigidBody,
  ): number {
    const shape = new RAPIER.Ball(radius)
    const hit = this.world.castShape(
      origin,
      { x: 0, y: 0, z: 0, w: 1 },
      dir,
      shape,
      0, // targetDist
      maxToi,
      true,
      undefined,
      SOLID,
      undefined,
      excludeBody,
    )
    return hit ? hit.time_of_impact : maxToi
  }

  /** Move a sphere along `dir` and return the first collider it touches that `accepts` allows. */
  sweepSphere(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    radius: number,
    maxToi: number,
    excludeBody: RAPIER.RigidBody,
    accepts: (colliderHandle: number) => boolean,
  ): HitInfo | null {
    const hit = this.world.castShape(
      origin,
      { x: 0, y: 0, z: 0, w: 1 },
      dir,
      new RAPIER.Ball(radius),
      0, // targetDist
      maxToi,
      true,
      undefined,
      SOLID,
      undefined,
      excludeBody,
      (collider) => accepts(collider.handle),
    )
    if (!hit) return null
    const { x, y, z } = hit.witness1
    return {
      point: { x, y, z },
      normal: { x: hit.normal1.x, y: hit.normal1.y, z: hit.normal1.z },
      toi: hit.time_of_impact,
      colliderHandle: hit.collider.handle,
    }
  }

  /**
   * True if any collider overlaps an axis-aligned box centered at `center` with
   * the given half-extents. Used by the nav grid to mark cells blocked by static
   * map geometry. `exclude` skips a body (e.g. the player capsule).
   */
  overlapBox(
    center: { x: number; y: number; z: number },
    half: { x: number; y: number; z: number },
    exclude?: RAPIER.RigidBody,
    yaw = 0,
  ): boolean {
    const shape = new RAPIER.Cuboid(half.x, half.y, half.z)
    const hit = this.world.intersectionWithShape(
      center,
      { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
      shape,
      undefined,
      SOLID,
      undefined,
      exclude,
    )
    return hit !== null
  }

  /**
   * Move an upright capsule along `dir` (length 1) until it touches something.
   * The normal points from what it touched to the capsule.
   */
  sweepCapsule(
    origin: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number,
    maxToi: number,
    excludeBody?: RAPIER.RigidBody,
  ): { toi: number; normal: { x: number; y: number; z: number } } | null {
    const hit = this.world.castShape(
      origin,
      { x: 0, y: 0, z: 0, w: 1 },
      dir,
      new RAPIER.Capsule(halfHeight, radius),
      0, // targetDist
      maxToi,
      true,
      undefined,
      SOLID,
      undefined,
      excludeBody,
    )
    if (!hit) return null
    // The capsule is upright, so its own normal is already in world directions.
    const { x, y, z } = hit.normal2
    const sign = x * dir.x + y * dir.y + z * dir.z > 0 ? -1 : 1
    return { toi: hit.time_of_impact, normal: { x: x * sign, y: y * sign, z: z * sign } }
  }

  /** True if an upright capsule at `center` touches any map surface. */
  overlapCapsule(
    center: { x: number; y: number; z: number },
    halfHeight: number,
    radius: number,
    exclude?: RAPIER.RigidBody,
  ): boolean {
    const shape = new RAPIER.Capsule(halfHeight, radius)
    const upright = { x: 0, y: 0, z: 0, w: 1 }
    return this.world.intersectionWithShape(center, upright, shape, undefined, SOLID, undefined, exclude) !== null
  }

  step(_dt: number) {
    this.world.step(this.eventQueue)
    for (const listener of this.afterStep) listener(this.world.timestep)
  }
}
