import { BoxGeometry, BufferAttribute, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type Material, type Object3D } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'

const CAPACITY = 120
const LIFE = 5
/** Seconds a piece takes to sink away at the end. */
const SHRINK = 0.6
const GRAVITY = 9.8
const THICKNESS = 0.03
/** How far (m) above its middle a piece starts to look for the ground. */
const LOOK_FROM = 0.1
/** A piece that lies still falls again once what it lies on is this much (m) lower. */
const SLACK = 0.02
/** Seconds between checks of what a piece lies on. */
const CHECK_EVERY = 0.2

interface Piece {
  position: Vector3
  velocity: Vector3
  rotation: Quaternion
  spin: Vector3
  size: Vector3
  /** Height of its middle above what it lies on. Differs a little, so that crossing boards don't flicker. */
  lift: number
  lying: boolean
  /** Seconds until what it lies on is checked again. */
  checkIn: number
  age: number
}

const UP = new Vector3(0, 1, 0)
const DOWN = new Vector3(0, -1, 0)
const _matrix = new Matrix4()
const _turn = new Quaternion()
const _flat = new Quaternion()
const _euler = new Euler()
const _size = new Vector3()
const _from = new Vector3()
const _normal = new Vector3()
const between = (from: number, to: number) => from + Math.random() * (to - from)

/** Broken boards that fly off when something wooden is shot to pieces. They land on the map, but nothing bumps into them. */
export class Debris {
  readonly object: InstancedMesh
  private pieces: Piece[] = []

  constructor() {
    // The wood's material is tinted per corner; boards have its own colour.
    const board = new BoxGeometry(1, 1, 1)
    board.setAttribute('color', new BufferAttribute(new Float32Array(board.attributes.position.count * 3).fill(1), 3))
    this.object = new InstancedMesh(board, new MeshStandardMaterial({ color: 0x9a7650, roughness: 0.9 }), CAPACITY)
    this.object.instanceMatrix.setUsage(DynamicDrawUsage)
    this.object.castShadow = this.object.receiveShadow = true
    // Pieces are all over the map, so its size says nothing.
    this.object.frustumCulled = false
    this.object.count = 0
  }

  setMaterial(material: Material) {
    this.object.material = material
  }

  /** Break `source`, whose middle is at `center`, into boards. */
  burst(source: Object3D, center: Vector3, size: Vector3) {
    const count = Math.min(14, 6 + Math.round(size.x * size.y * size.z * 3))
    for (let i = 0; i < count; i++) {
      if (this.pieces.length >= CAPACITY) this.pieces.shift()
      const offset = new Vector3(between(-0.4, 0.4), between(-0.35, 0.45), between(-0.4, 0.4)).multiply(size)
      this.pieces.push({
        position: offset.clone().applyQuaternion(source.quaternion).add(center),
        velocity: offset.applyQuaternion(source.quaternion).setY(0).normalize().multiplyScalar(between(1, 3.2)).setY(between(1.2, 4)),
        rotation: new Quaternion().setFromEuler(new Euler(between(0, 6), between(0, 6), between(0, 6))),
        spin: new Vector3(between(-9, 9), between(-9, 9), between(-9, 9)),
        size: new Vector3(between(0.35, 0.8) * Math.min(1.3, Math.max(size.x, size.z)), THICKNESS, between(0.09, 0.17)),
        lift: THICKNESS / 2 + between(0, 0.008),
        lying: false,
        checkIn: 0,
        age: 0,
      })
    }
  }

  clear() {
    this.pieces = []
    this.object.count = 0
  }

  update(dt: number, physics: PhysicsSystem | null) {
    if (this.pieces.length === 0 && this.object.count === 0) return
    this.pieces = this.pieces.filter((piece) => (piece.age += dt) < LIFE)
    this.pieces.forEach((piece, i) => {
      if (physics && dt > 0) move(piece, dt, physics)
      const left = Math.min(1, (LIFE - piece.age) / SHRINK)
      this.object.setMatrixAt(i, _matrix.compose(piece.position, piece.rotation, _size.copy(piece.size).multiplyScalar(left)))
    })
    this.object.count = this.pieces.length
    this.object.instanceMatrix.needsUpdate = true
  }
}

function move(piece: Piece, dt: number, physics: PhysicsSystem) {
  const { position, velocity, rotation, spin, lift } = piece
  if (piece.lying) {
    piece.checkIn -= dt
    if (piece.checkIn > 0) return
    piece.checkIn = CHECK_EVERY
    // What it lies on may be pushed away or break too.
    if (physics.raycastMap(_from.copy(position).addScaledVector(UP, LOOK_FROM), DOWN, LOOK_FROM + lift + SLACK)) return
    piece.lying = false
    velocity.set(0, 0, 0)
  }

  velocity.y -= GRAVITY * dt
  const speed = Math.hypot(velocity.x, velocity.z)
  if (speed > 0.01) {
    _normal.set(velocity.x / speed, 0, velocity.z / speed)
    const wall = physics.raycastMap(position, _normal, speed * dt + LOOK_FROM)
    if (wall && Math.abs(wall.normal.y) < 0.5) velocity.x = velocity.z = 0
  }
  position.x += velocity.x * dt
  position.z += velocity.z * dt

  const fall = Math.max(0, -velocity.y * dt)
  const ground = velocity.y < 0
    ? physics.raycastMap(_from.copy(position).addScaledVector(UP, LOOK_FROM), DOWN, LOOK_FROM + fall + lift) : null
  if (!ground) {
    position.y += velocity.y * dt
    rotation.multiply(_turn.setFromEuler(_euler.set(spin.x * dt, spin.y * dt, spin.z * dt, 'XYZ')))
    return
  }

  position.y = ground.point.y + lift
  velocity.set(velocity.x * 0.45, velocity.y < -1 ? -velocity.y * 0.28 : 0, velocity.z * 0.45)
  spin.multiplyScalar(0.4)
  // Settle flat on the ground, also on a slope.
  _normal.copy(ground.normal as Vector3)
  if (_normal.y < 0.3) _normal.copy(UP)
  _euler.setFromQuaternion(rotation, 'YXZ')
  _flat.setFromUnitVectors(UP, _normal).multiply(_turn.setFromAxisAngle(UP, _euler.y))
  rotation.slerp(_flat, 0.6)
  if (velocity.y === 0 && rotation.angleTo(_flat) < 0.02) {
    rotation.copy(_flat)
    piece.lying = true
    piece.checkIn = Math.random() * CHECK_EVERY
  }
}
