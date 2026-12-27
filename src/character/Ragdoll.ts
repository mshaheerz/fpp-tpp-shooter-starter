import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import { clamp } from '../common/math'
import { BODY_GROUPS, LOOSE_GROUPS, type PhysicsSystem } from '../PhysicsSystem'
import { FALL_OUT_Y } from '../player/movementConstants'
import { bend, holdPose, hinge, letGo, socket, type Muscle } from './ragdollJoints'
import { findBoneByAnySuffix } from './rigHelpers'

/** What killed someone, for how the body falls. */
export interface Blow {
  /** Push on the body (kg·m/s). */
  push: Vector3
  /** Where it hit; without this it pushes the whole body. */
  at?: Vector3
  /** Through the head: every muscle lets go at once. */
  isHeadshot?: boolean
}

export interface Fall {
  /** How fast they were moving. */
  velocity: Vector3
  blow?: Blow
  /** The gun in their hand, which they drop. */
  held?: Object3D | null
  /** Bring the model back to its plain clip pose; the fall still begins from the pose that is shown. */
  undoPose?: () => void
}

/** Weight (kg) of everyone, spread over the parts like in a real body. */
export const BODY_MASS = 75
const GUN_MASS = 3.5

/** More than this many falling at once would slow the game down; the others use the death clip. */
const MAX_FALLING = 6
/** Slower than this (m/s) for `STILL_TIME` seconds, a body has come to rest and no longer costs anything. */
const STILL_SPEED = 0.12
const STILL_TIME = 0.4
const MIN_TIME = 1
/** Seconds after which it stops anyway, unless it is still falling. */
const MAX_TIME = 6
const FALLING_SPEED = 2
/** Seconds until the muscles have let go. */
const LIMP_TIME = 0.55
/** Slower than this (m/s) the hips lie on the ground. */
const DOWN_SPEED = 0.8
const MAX_START_SPEED = 25
/** Fastest that a body begins to turn over (radians/s). */
const MAX_SPIN = 5
/** Strongest push on a body, whatever another computer says. */
const MAX_PUSH = BODY_MASS * 14
/** How much of a hit goes into the part that was hit; the rest moves the whole body. */
const HIT_SHARE = 0.55
/** Leg length (m) of the body that the thicknesses below belong to. */
const USUAL_LEG = 0.86

type PartName = 'pelvis' | 'chest' | 'head' | `${Side}${'UpperArm' | 'Forearm' | 'Thigh' | 'Shin'}`
type Side = 'left' | 'right'
const SIDES: Side[] = ['left', 'right']

/** Share of the weight. */
const WEIGHTS = { pelvis: 0.2, chest: 0.3, head: 0.07, UpperArm: 0.03, Forearm: 0.025, Thigh: 0.1, Shin: 0.06 }

/** A rigid piece, at the last two physics steps. */
interface Piece {
  body: RAPIER.RigidBody
  readonly from: Vector3
  readonly to: Vector3
  readonly fromTurn: Quaternion
  readonly toTurn: Quaternion
}

/** A bone that follows one piece, or lies between two. */
interface Follower {
  bone: Object3D
  piece: Piece
  /** Rotation of the bone when the piece isn't turned. */
  turn: Quaternion
  /** The piece at the other end of the spine, and how far along the way to `piece` this bone is. */
  between?: { piece: Piece; turn: Quaternion; share: number }
}

const _v = new Vector3()
const _w = new Vector3()
const _q = new Quaternion()
const _p = new Quaternion()
const _matrix = new Matrix4()
const NO_TURN = new Quaternion()


const all = new Set<Ragdoll>()

/** Throw the bodies that lie around away from an explosion. `speedAt` gives the speed (m/s) by distance. */
export function throwBodies(center: Vector3, speedAt: (distance: number) => number) {
  for (const ragdoll of all) ragdoll.blast(center, speedAt)
}

/** The push of an explosion on a whole body at `place`; it lifts them, too. */
export function blastPush(center: Vector3, place: Vector3, speed: number): Vector3 {
  const away = new Vector3().subVectors(place, center)
  away.y = Math.max(away.y, 0) + 0.45 * Math.hypot(away.x, away.z) + 0.3
  return away.normalize().multiplyScalar(speed * BODY_MASS)
}

/**
 * A dead body that falls by physics instead of a clip. It is measured from the
 * bones at the moment of death, so any character with the usual bone names
 * works, whatever its size.
 */
export class Ragdoll {
  /** Middle of the hips, as drawn. */
  readonly position = new Vector3()
  private readonly pieces = new Map<PartName, Piece>()
  private readonly followers: Follower[] = []
  private readonly hips: Object3D
  /** From the pelvis piece to the hip bone, and to the model's origin. */
  private readonly hipsOffset = new Vector3()
  private readonly originOffset = new Vector3()
  private readonly muscles: Muscle[] = []
  private gun: { object: Object3D; piece: Piece; home: [Vector3, Quaternion] } | null = null
  /** The pose to go back to for a new life. */
  private home: Array<[bone: Object3D, position: Vector3, turn: Quaternion]> = []
  private age = 0
  private stillTime = 0
  private limpTime = LIMP_TIME
  private resistance: 'limp' | 'stiff' | null = null
  private isSettled = false
  private drawnSettled = false

  /** Null when the model has no such bones or too many are falling already. */
  static start(physics: PhysicsSystem, object: Object3D, fall: Fall): Ragdoll | null {
    let falling = 0
    for (const ragdoll of all) if (!ragdoll.isSettled) falling++
    const bones = falling < MAX_FALLING ? findBones(object) : null
    return bones && new Ragdoll(physics, object, bones, fall)
  }

  private constructor(private readonly physics: PhysicsSystem, private readonly object: Object3D, bones: Bones, fall: Fall) {
    object.updateWorldMatrix(true, true)
    this.hips = bones.hips
    this.build(bones)
    this.connect(bones)
    if (fall.held?.parent) this.dropGun(fall.held)
    this.rememberPose(bones.hips, fall.undoPose)

    const velocity = _v.copy(fall.velocity).clampLength(0, MAX_START_SPEED)
    for (const { body } of this.everyPiece()) body.setLinvel(velocity, true)
    if (fall.blow) this.hit(fall.blow)
    all.add(this)
    physics.afterStep.add(this.afterStep)
  }

  // ── Building ──────────────────────────────────────────────────────────────

  private build(bones: Bones) {
    const at = placesOf(bones)
    const size = (at.left.hip.distanceTo(at.left.knee) + at.left.knee.distanceTo(at.left.ankle)) / USUAL_LEG
    const capsule = (from: Vector3, to: Vector3, radius: number) => capsuleBetween(from, to, radius * size)
    const up = _w.subVectors(at.neck, at.hips).normalize().clone()
    // Those who stand against a wall may have an arm or a gun inside it. Such a part would be stuck there.
    const middle = at.chest.clone()
    const add = (name: PartName, weight: number, middleOf: [Vector3, Vector3], shapes: RAPIER.ColliderDesc[]) => {
      const origin = new Vector3().addVectors(...middleOf).multiplyScalar(0.5)
      _v.subVectors(origin, middle)
      const distance = _v.length()
      const isFree = distance < 0.05 || !this.physics.raycastMap(middle, _v.divideScalar(distance), distance)
      this.pieces.set(name, this.makePiece(origin, NO_TURN, shapes, weight * BODY_MASS, isFree ? BODY_GROUPS : 0, 0.9))
    }

    const waist = at.spine
    add('pelvis', WEIGHTS.pelvis, [at.hips, at.hips], [
      capsule(at.left.hip, at.right.hip, 0.1),
      capsule(at.hips, waist, 0.11),
    ])
    const collar = at.neck.clone().addScaledVector(up, -0.1 * size)
    add('chest', WEIGHTS.chest, [waist, at.neck], [
      capsule(waist.clone().addScaledVector(up, 0.08 * size), collar, 0.125),
      capsule(at.left.shoulder.clone().lerp(at.right.shoulder, 0.12), at.right.shoulder.clone().lerp(at.left.shoulder, 0.12), 0.065),
    ])
    const skull = at.head.clone().addScaledVector(_v.subVectors(at.head, at.neck).normalize(), 0.09 * size)
    add('head', WEIGHTS.head, [skull, skull], [RAPIER.ColliderDesc.ball(0.105 * size).setTranslation(skull.x, skull.y, skull.z)])
    for (const side of SIDES) {
      const { shoulder, elbow, wrist, hip, knee, ankle, toes } = at[side]
      const palm = wrist.clone().addScaledVector(_v.subVectors(wrist, elbow).normalize(), 0.08 * size)
      add(`${side}UpperArm`, WEIGHTS.UpperArm, [shoulder, elbow], [capsule(shoulder.clone().lerp(elbow, 0.2), elbow, 0.045)])
      add(`${side}Forearm`, WEIGHTS.Forearm, [elbow, wrist], [capsule(elbow, palm, 0.038)])
      add(`${side}Thigh`, WEIGHTS.Thigh, [hip, knee], [capsule(hip.clone().lerp(knee, 0.2), knee, 0.065)])
      const heel = ankle.clone().lerp(knee, -0.1)
      add(`${side}Shin`, WEIGHTS.Shin, [knee, ankle], [capsule(knee, ankle, 0.05), capsule(heel, toes, 0.035)])
    }

    const pelvis = this.piece('pelvis')
    const chest = this.piece('chest')
    this.hipsOffset.subVectors(at.hips, pelvis.to)
    this.originOffset.subVectors(this.object.position, pelvis.to)
    this.position.copy(pelvis.to)
    this.follow(bones.hips, pelvis)
    // The back bends over its whole length.
    bones.spine.forEach((bone, i) => this.follow(bone, chest, { piece: pelvis, share: (i + 1) / bones.spine.length }))
    this.follow(bones.head, this.piece('head'))
    for (const side of SIDES) {
      const limb = bones[side]
      this.follow(limb.shoulder, this.piece(`${side}UpperArm`))
      this.follow(limb.elbow, this.piece(`${side}Forearm`))
      this.follow(limb.hip, this.piece(`${side}Thigh`))
      this.follow(limb.knee, this.piece(`${side}Shin`))
    }
  }

  private piece(name: PartName): Piece {
    return this.pieces.get(name)!
  }

  private *everyPiece() {
    yield* this.pieces.values()
    if (this.gun) yield this.gun.piece
  }

  /** `shapes` are placed in the world. */
  private makePiece(at: Vector3, turn: Quaternion, shapes: RAPIER.ColliderDesc[], mass: number, groups: number, friction: number): Piece {
    const { world } = this.physics
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z)
        .setRotation(turn)
        .setLinearDamping(0.08)
        .setAngularDamping(1.2)
        // Floors are thin, and the joints need more care than a crate.
        .setCcdEnabled(true)
        .setAdditionalSolverIterations(2),
    )
    for (const shape of shapes) {
      const { x, y, z } = shape.translation
      shape.setTranslation(x - at.x, y - at.y, z - at.z)
      world.createCollider(shape.setMass(mass / shapes.length).setFriction(friction).setRestitution(0).setCollisionGroups(groups), body)
    }
    // Otherwise it has no weight until the next step.
    body.recomputeMassPropertiesFromColliders()
    return { body, from: at.clone(), to: at.clone(), fromTurn: turn.clone(), toTurn: turn.clone() }
  }

  private follow(bone: Object3D, piece: Piece, between?: { piece: Piece; share: number }) {
    const turn = bone.getWorldQuaternion(new Quaternion())
    this.followers.push({ bone, piece, turn, between: between && { ...between, turn } })
  }

  /** Joints at the bones, which bend about as far as real ones. */
  private connect(bones: Bones) {
    const at = placesOf(bones)
    const { world } = this.physics
    const left = _v.subVectors(at.left.shoulder, at.right.shoulder).normalize().clone()
    const up = new Vector3().subVectors(at.neck, at.spine).normalize()
    const front = new Vector3().crossVectors(left, up).normalize()
    const hipsLeft = new Vector3().subVectors(at.left.hip, at.right.hip).normalize()
    const hipsUp = new Vector3().subVectors(at.spine, at.hips).normalize()
    const hipsFront = new Vector3().crossVectors(hipsLeft, hipsUp).normalize()
    const mix = (x: Vector3, a: number, y: Vector3, b: number, z: Vector3, c: number) =>
      new Vector3().addScaledVector(x, a).addScaledVector(y, b).addScaledVector(z, c).normalize()
    const body = (name: PartName) => this.piece(name).body

    // The first direction is the middle of what the joint allows, the second where the part points now.
    this.muscles.push(
      socket(world, body('pelvis'), body('chest'), at.spine, mix(hipsUp, 1, hipsFront, 0.25, hipsLeft, 0), up, hipsLeft, { twist: 0.5, forward: 0.65, sideways: 0.45 }, 260),
      socket(world, body('chest'), body('head'), at.neck, mix(up, 1, front, 0.2, left, 0), _w.subVectors(at.head, at.neck).normalize().clone(), left, { twist: 0.9, forward: 0.75, sideways: 0.55 }, 90),
    )
    for (const side of SIDES) {
      const out = side === 'left' ? 1 : -1
      const { shoulder, elbow, wrist, hip, knee, ankle } = at[side]
      const arm = new Vector3().subVectors(elbow, shoulder).normalize()
      const forearm = new Vector3().subVectors(wrist, elbow).normalize()
      const thigh = new Vector3().subVectors(knee, hip).normalize()
      const shin = new Vector3().subVectors(ankle, knee).normalize()
      this.muscles.push(
        socket(world, body('chest'), body(`${side}UpperArm`), shoulder, mix(left, 0.7 * out, up, -0.6, front, 0.5), arm, left, { twist: 0.8, forward: 1.25, sideways: 1.25 }, 60),
        socket(world, body('pelvis'), body(`${side}Thigh`), hip, mix(hipsUp, -1, hipsFront, 0.55, hipsLeft, 0.1 * out), thigh, hipsLeft, { twist: 0.45, forward: 1, sideways: 0.35 }, 35),
        // A straight elbow or knee still knows which way it bends.
        hinge(world, body(`${side}UpperArm`), body(`${side}Forearm`), elbow, arm, forearm, bend(arm, forearm, Math.abs(arm.dot(front)) < 0.8 ? front : up), 2.4, 45),
        hinge(world, body(`${side}Thigh`), body(`${side}Shin`), knee, thigh, shin, bend(thigh, shin, hipsFront.clone().negate()), 2.3, 18),
      )
    }
  }

  private dropGun(object: Object3D) {
    const inverse = _matrix.copy(object.matrixWorld).invert()
    const box = new Box3()
    const part = new Box3()
    object.traverseVisible((node) => {
      const mesh = node as Mesh
      if (!mesh.isMesh) return
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      box.union(part.copy(mesh.geometry.boundingBox!).applyMatrix4(new Matrix4().multiplyMatrices(inverse, mesh.matrixWorld)))
    })
    if (box.isEmpty()) return
    const scale = object.getWorldScale(new Vector3())
    const half = box.getSize(new Vector3()).multiply(scale).multiplyScalar(0.5)
    const middle = box.getCenter(new Vector3()).multiply(scale)
    const at = object.getWorldPosition(new Vector3())
    const turn = object.getWorldQuaternion(new Quaternion())
    const shape = RAPIER.ColliderDesc.cuboid(Math.max(0.02, half.x), Math.max(0.02, half.y), Math.max(0.02, half.z))
      .setTranslation(at.x + middle.x, at.y + middle.y, at.z + middle.z)
    // Held through a wall it would be stuck there.
    const chest = this.piece('chest').to
    _v.copy(middle).applyQuaternion(turn).add(at).sub(chest)
    const distance = _v.length()
    if (this.physics.raycastMap(chest, _v.divideScalar(distance), distance + half.x)) return
    this.gun = {
      object,
      piece: this.makePiece(at, turn, [shape], GUN_MASS, LOOSE_GROUPS, 0.7),
      home: [object.position.clone(), object.quaternion.clone()],
    }
  }

  private rememberPose(hips: Object3D, undoPose?: () => void) {
    const bones: Object3D[] = []
    hips.traverse((node) => { if ((node as { isBone?: boolean }).isBone) bones.push(node) })
    const read = () => bones.map((bone) => [bone, bone.position.clone(), bone.quaternion.clone()] as [Object3D, Vector3, Quaternion])
    const shown = read()
    undoPose?.()
    this.home = read()
    write(shown)
  }

  // ── Falling ───────────────────────────────────────────────────────────────

  private hit({ push, at, isHeadshot }: Blow) {
    const strength = _w.copy(push)
    if (!Number.isFinite(strength.lengthSq())) return
    strength.clampLength(0, MAX_PUSH)
    if (isHeadshot) this.limpTime = 0.12
    const share = at ? 1 - HIT_SHARE : 1
    for (const { body } of this.pieces.values()) {
      const part = (body.mass() / BODY_MASS) * share
      // Blasts catch each part a little differently, so nobody flies like a statue.
      const uneven = at ? 1 : 0.75 + Math.random() * 0.5
      body.applyImpulse(_v.copy(strength).multiplyScalar(part * uneven), true)
    }
    if (!at) this.tumble(strength)
    if (!at || !Number.isFinite(at.lengthSq())) return
    let nearest = this.piece('chest')
    for (const piece of this.pieces.values()) if (piece.to.distanceToSquared(at) < nearest.to.distanceToSquared(at)) nearest = piece
    // From a point on the part, even if what was hit is wider than the body.
    const point = at.clone().sub(nearest.to).clampLength(0, 0.12).add(nearest.to)
    const { body } = nearest
    // A light arm or head would whirl around.
    const light = clamp(body.mass() / 8, 0.25, 1)
    body.applyImpulseAtPoint(_v.copy(strength).multiplyScalar(HIT_SHARE * light), point, true)
  }

  /** A blast or a car sweeps the legs away first, so the body turns over in the air. */
  private tumble(push: Vector3) {
    const speed = push.length() / BODY_MASS
    const spin = new Vector3(-push.z, 0, push.x).normalize().multiplyScalar(-Math.min(MAX_SPIN, speed * 0.6) * (0.5 + Math.random()))
    const middle = this.piece('pelvis').to
    for (const { body, to } of this.pieces.values()) {
      body.applyImpulse(_v.subVectors(to, middle).cross(spin).multiplyScalar(-body.mass()), true)
      body.setAngvel(spin, true)
    }
  }

  blast(center: Vector3, speedAt: (distance: number) => number) {
    const speed = speedAt(this.position.distanceTo(center))
    if (speed <= 0.5) return
    if (this.isSettled) this.wake()
    this.age = Math.min(this.age, MIN_TIME)
    this.stillTime = 0
    this.hit({ push: blastPush(center, this.position, speed) })
  }

  private wake() {
    this.isSettled = this.drawnSettled = false
    for (const { body } of this.everyPiece()) body.setEnabled(true)
    this.physics.afterStep.add(this.afterStep)
  }

  private readonly afterStep = (dt: number) => {
    this.age += dt
    let fastest = 0
    for (const piece of this.everyPiece()) {
      const { body, from, to, fromTurn, toTurn } = piece
      from.copy(to)
      fromTurn.copy(toTurn)
      to.copy(body.translation() as Vector3)
      const { x, y, z, w } = body.rotation()
      toTurn.set(x, y, z, w)
      fastest = Math.max(fastest, speedOf(piece))
    }
    this.relax()
    this.stillTime = fastest < STILL_SPEED ? this.stillTime + dt : 0
    const hasRested = this.age > MIN_TIME && this.stillTime > STILL_TIME
    const isLate = this.age > MAX_TIME && fastest < FALLING_SPEED
    if (hasRested || isLate || this.age > MAX_TIME * 3 || this.piece('pelvis').to.y < FALL_OUT_Y) this.settle()
  }

  /** The muscles hold on for a moment, then let go. On the ground the joints get stiff, or the limbs would keep shaking. */
  private relax() {
    const strength = 1 - this.age / this.limpTime
    if (strength > 0) {
      holdPose(this.muscles, strength)
      return
    }
    const isDown = this.age > MIN_TIME && speedOf(this.piece('pelvis')) < DOWN_SPEED
    const resistance = isDown ? 'stiff' : 'limp'
    if (resistance === this.resistance) return
    this.resistance = resistance
    letGo(this.muscles, resistance)
  }

  /** Lie still from now on, at no cost. */
  private settle() {
    this.isSettled = true
    this.physics.afterStep.delete(this.afterStep)
    for (const piece of this.everyPiece()) {
      piece.from.copy(piece.to)
      piece.fromTurn.copy(piece.toTurn)
      piece.body.setLinvel({ x: 0, y: 0, z: 0 }, false)
      piece.body.setAngvel({ x: 0, y: 0, z: 0 }, false)
      piece.body.setEnabled(false)
    }
  }

  // ── Drawing ───────────────────────────────────────────────────────────────

  /** Pose the model; call every frame. `sink` lowers it into the ground (m). */
  pose(sink = 0) {
    if (this.drawnSettled && sink === 0) return
    this.drawnSettled = this.isSettled
    const { alpha } = this.physics
    const pelvis = this.piece('pelvis')
    this.position.lerpVectors(pelvis.from, pelvis.to, alpha)
    this.position.y -= sink
    // The model goes along, because it is left out when its place is out of view.
    this.object.position.addVectors(this.position, this.originOffset)

    const place = _v.copy(this.hipsOffset).applyQuaternion(_q.slerpQuaternions(pelvis.fromTurn, pelvis.toTurn, alpha)).add(this.position)
    const parent = this.hips.parent!
    parent.updateWorldMatrix(true, false)
    this.hips.position.copy(parent.worldToLocal(place))
    for (const { bone, piece, turn, between } of this.followers) {
      _q.slerpQuaternions(piece.fromTurn, piece.toTurn, alpha)
      if (between) {
        _p.slerpQuaternions(between.piece.fromTurn, between.piece.toTurn, alpha)
        _q.slerpQuaternions(_p, _q, between.share)
      }
      _q.multiply(turn)
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(_p).invert().multiply(_q))
    }
    if (this.gun) {
      const { object, piece } = this.gun
      const hand = object.parent
      if (!hand) return
      hand.updateWorldMatrix(true, false)
      _v.lerpVectors(piece.from, piece.to, alpha)
      _v.y -= sink
      object.position.copy(hand.worldToLocal(_v))
      _q.slerpQuaternions(piece.fromTurn, piece.toTurn, alpha)
      object.quaternion.copy(hand.getWorldQuaternion(_p).invert().multiply(_q))
    }
  }

  /** Take it out of the physics; with `restore` the model gets the pose back that it had before. */
  end(restore = true) {
    all.delete(this)
    this.physics.afterStep.delete(this.afterStep)
    for (const { body } of this.everyPiece()) this.physics.world.removeRigidBody(body)
    if (!restore) return
    write(this.home)
    if (!this.gun) return
    const { object, home } = this.gun
    object.position.copy(home[0])
    object.quaternion.copy(home[1])
  }
}

function speedOf({ body }: Piece): number {
  const { x, y, z } = body.linvel()
  return Math.hypot(x, y, z)
}

function write(pose: Array<[Object3D, Vector3, Quaternion]>) {
  for (const [bone, position, turn] of pose) {
    bone.position.copy(position)
    bone.quaternion.copy(turn)
  }
}

function capsuleBetween(from: Vector3, to: Vector3, radius: number): RAPIER.ColliderDesc {
  const along = new Vector3().subVectors(to, from)
  const length = along.length()
  const turn = new Quaternion()
  if (length > 1e-4) turn.setFromUnitVectors(new Vector3(0, 1, 0), along.divideScalar(length))
  return RAPIER.ColliderDesc.capsule(length / 2, radius)
    .setTranslation((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2)
    .setRotation(turn)
}

// ── Finding the bones ─────────────────────────────────────────────────────────

interface LimbBones { shoulder: Object3D; elbow: Object3D; wrist: Object3D; hip: Object3D; knee: Object3D; ankle: Object3D; toes: Object3D }
interface Bones extends Record<Side, LimbBones> { hips: Object3D; spine: Object3D[]; neck: Object3D; head: Object3D }

function findBones(object: Object3D): Bones | null {
  const missing: string[] = []
  const find = (name: string): Object3D => {
    const bone = findBoneByAnySuffix(object, [name])
    if (!bone) missing.push(name)
    return bone ?? object
  }
  const limb = (side: string): LimbBones => ({
    shoulder: find(`${side}Arm`), elbow: find(`${side}ForeArm`), wrist: find(`${side}Hand`),
    hip: find(`${side}UpLeg`), knee: find(`${side}Leg`), ankle: find(`${side}Foot`), toes: find(`${side}ToeBase`),
  })
  const bones = { hips: find('Hips'), spine: ['Spine', 'Spine1', 'Spine2'].map(find), neck: find('Neck'), head: find('Head'), left: limb('Left'), right: limb('Right') }
  return missing.length ? null : bones
}

const placeOf = (bone: Object3D) => new Vector3().setFromMatrixPosition(bone.matrixWorld)
const placesOfLimb = (limb: LimbBones) =>
  Object.fromEntries(Object.entries(limb).map(([name, bone]) => [name, placeOf(bone as Object3D)])) as Record<keyof LimbBones, Vector3>
const placesOf = ({ hips, spine, neck, head, left, right }: Bones) => ({
  hips: placeOf(hips), spine: placeOf(spine[1]), chest: placeOf(spine[2]), neck: placeOf(neck), head: placeOf(head),
  left: placesOfLimb(left), right: placesOfLimb(right),
})
