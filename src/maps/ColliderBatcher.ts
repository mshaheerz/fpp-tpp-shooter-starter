import { Vector3, type Mesh } from 'three'
import type RAPIER from '@dimforge/rapier3d-compat'
import type { Surface } from '../audio/surfaces'
import type { PhysicsSystem } from '../PhysicsSystem'

/** Side (m) of the squares solid props are grouped by. */
const SQUARE = 40

interface Batch {
  surface: Surface
  vertices: number[]
  indices: number[]
}

const _vertex = new Vector3()
const _origin = new Vector3()

/**
 * Joins the shapes of nearby props into one collider per square and surface.
 * The physics engine goes through every collider on every step, so a large map
 * with one per prop would slow the whole game down.
 */
export class ColliderBatcher {
  private batches = new Map<string, Batch>()

  /** `at` decides which square it belongs to. */
  addMesh(mesh: Mesh, surface: Surface, at = _origin.setFromMatrixPosition(mesh.matrixWorld)) {
    const position = mesh.geometry.getAttribute('position')
    if (!position) return
    const points: number[] = []
    for (let i = 0; i < position.count; i++) {
      _vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld)
      points.push(_vertex.x, _vertex.y, _vertex.z)
    }
    const index = mesh.geometry.getIndex()
    this.add(points, index ? index.array : Array.from({ length: position.count }, (_, i) => i), at, surface)
  }

  /** Add everything collected so far to the physics world, and start over. */
  flush(physics: PhysicsSystem, onCollider: (collider: RAPIER.Collider, surface: Surface) => void) {
    for (const { surface, vertices, indices } of this.batches.values()) {
      onCollider(physics.createTrimesh(new Float32Array(vertices), new Uint32Array(indices)), surface)
    }
    this.batches.clear()
  }

  private add(points: number[], indices: Iterable<number>, at: Vector3, surface: Surface) {
    const square = `${Math.floor(at.x / SQUARE)},${Math.floor(at.z / SQUARE)}`
    const key = `${square}|${surface}`
    let batch = this.batches.get(key)
    if (!batch) this.batches.set(key, (batch = { surface, vertices: [], indices: [] }))
    const first = batch.vertices.length / 3
    for (const value of points) batch.vertices.push(value)
    for (const i of indices) batch.indices.push(first + i)
  }
}
