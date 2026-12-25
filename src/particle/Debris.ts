import { BoxGeometry, BufferAttribute, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type Material, type Object3D } from 'three'

const CAPACITY = 120
const LIFE = 5
/** Seconds a piece takes to sink away at the end. */
const SHRINK = 0.6
const GRAVITY = 9.8

interface Piece {
  position: Vector3
  velocity: Vector3
  rotation: Quaternion
  spin: Vector3
  size: Vector3
  floor: number
  age: number
}

const _matrix = new Matrix4()
const _turn = new Quaternion()
const _euler = new Euler()
const _size = new Vector3()
const between = (from: number, to: number) => from + Math.random() * (to - from)

/** Broken boards that fly off when something wooden is shot to pieces. Only for show: nothing bumps into them. */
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

  /** Break `source`, whose middle is at `center`, into boards. `floor` is the height they land on. */
  burst(source: Object3D, center: Vector3, size: Vector3, floor: number) {
    const count = Math.min(14, 6 + Math.round(size.x * size.y * size.z * 3))
    for (let i = 0; i < count; i++) {
      if (this.pieces.length >= CAPACITY) this.pieces.shift()
      const offset = new Vector3(between(-0.4, 0.4), between(-0.35, 0.45), between(-0.4, 0.4)).multiply(size)
      this.pieces.push({
        position: offset.clone().applyQuaternion(source.quaternion).add(center),
        velocity: offset.applyQuaternion(source.quaternion).setY(0).normalize().multiplyScalar(between(1, 3.2)).setY(between(1.2, 4)),
        rotation: new Quaternion().setFromEuler(new Euler(between(0, 6), between(0, 6), between(0, 6))),
        spin: new Vector3(between(-9, 9), between(-9, 9), between(-9, 9)),
        size: new Vector3(between(0.35, 0.8) * Math.min(1.3, Math.max(size.x, size.z)), 0.03, between(0.09, 0.17)),
        floor: floor + 0.03,
        age: 0,
      })
    }
  }

  clear() {
    this.pieces = []
    this.object.count = 0
  }

  update(dt: number) {
    if (this.pieces.length === 0 && this.object.count === 0) return
    this.pieces = this.pieces.filter((piece) => (piece.age += dt) < LIFE)
    this.pieces.forEach((piece, i) => {
      const { position, velocity, rotation, spin, size, floor, age } = piece
      velocity.y -= GRAVITY * dt
      position.addScaledVector(velocity, dt)
      if (position.y < floor) {
        position.y = floor
        velocity.set(velocity.x * 0.45, Math.abs(velocity.y) > 1 ? -velocity.y * 0.28 : 0, velocity.z * 0.45)
        spin.multiplyScalar(0.4)
        // Settle flat on the ground.
        _euler.setFromQuaternion(rotation, 'YXZ')
        rotation.slerp(_turn.setFromEuler(_euler.set(0, _euler.y, 0, 'YXZ')), 0.6)
      }
      rotation.multiply(_turn.setFromEuler(_euler.set(spin.x * dt, spin.y * dt, spin.z * dt, 'XYZ')))
      const left = Math.min(1, (LIFE - age) / SHRINK)
      this.object.setMatrixAt(i, _matrix.compose(position, rotation, _size.copy(size).multiplyScalar(left)))
    })
    this.object.count = this.pieces.length
    this.object.instanceMatrix.needsUpdate = true
  }
}
