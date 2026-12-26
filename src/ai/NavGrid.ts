import RAPIER from '@dimforge/rapier3d-compat'
import { Box3, Triangle, Vector3, LineSegments, BufferGeometry, LineBasicMaterial, Object3D, Float32BufferAttribute } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'

const MIN_REACHABLE_FLOORS = 200
/** Height (m) of path points above the floor, about the middle of a body. */
const BODY_CENTER = 1
/** Half the width (m) of the space a body needs, and how high it reaches. No less than
 *  half a cell, or thin walls would slip through between two cells. */
const BODY_HALF_WIDTH = 0.451
const BODY_TOP = 1.85
/** Steepest ground that can be walked on, as the upward part of its normal (40 degrees). */
const WALKABLE_NORMAL_Y = 0.766
/** Edges up to this high (m) can be stepped over. */
const STEP = 0.3
/** Walkable surfaces up to this far (m) above a floor are the same floor, going up. */
const SAME_FLOOR = 0.5
/** Obstacles must stick out this far (m) above the floor to be in the way. */
const OBSTACLE = 0.2

/** Index of a floor in one cell of the grid. */
type Floor = number

const NEIGHBOURS = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
] as const

/**
 * Where characters can walk: a grid seen from above, whose cells hold every
 * floor at that place, such as the ground, a ramp and the platform it leads to.
 * Floors of neighbouring cells are linked where one can walk from one to the
 * other. Paths are found with A* and pulled straight.
 *
 * Coordinate mapping: world XZ centered on the origin. Cell (col,row) center:
 *   x = (col - cols/2 + 0.5) * cell
 *   z = (row - rows/2 + 0.5) * cell
 */
export class NavGrid {
  readonly cell: number
  readonly cols: number
  readonly rows: number
  /** The floors of cell `id` are those from `first[id]` up to `first[id + 1]`. */
  private first: Uint32Array
  private cellOf: Uint32Array
  private height: Float32Array
  /** How much each floor rises per metre along x and z. */
  private slopeX: Float32Array
  private slopeZ: Float32Array
  /** 1 where something is in the way, or the player can't get to. */
  private blocked: Uint8Array

  constructor(physics: PhysicsSystem, opts: { halfExtent?: number; cell?: number } = {}) {
    const halfExtent = opts.halfExtent ?? 60
    this.cell = opts.cell ?? 0.9
    this.cols = Math.max(1, Math.ceil((halfExtent * 2) / this.cell))
    this.rows = this.cols

    // Walk the map's triangles instead of asking the physics engine about every
    // cell, which takes a minute on detailed maps.
    const meshes: Triangles[] = []
    const boxes: RAPIER.Collider[] = []
    physics.world.forEachCollider((collider) => {
      if (collider.shapeType() === RAPIER.ShapeType.TriMesh) {
        const indices = collider.indices()
        if (indices) meshes.push({ vertices: collider.vertices(), indices })
      } else if (collider.shapeType() === RAPIER.ShapeType.Cuboid) boxes.push(collider)
    })

    const floors = this.findFloors(meshes)
    const count = floors.reduce((sum, cell) => sum + (cell?.length ?? 0), 0)
    this.first = new Uint32Array(this.cols * this.rows + 1)
    this.cellOf = new Uint32Array(count)
    this.height = new Float32Array(count)
    this.slopeX = new Float32Array(count)
    this.slopeZ = new Float32Array(count)
    this.blocked = new Uint8Array(count)
    let next = 0
    for (let id = 0; id < this.cols * this.rows; id++) {
      this.first[id] = next
      for (const { y, slopeX, slopeZ } of floors[id] ?? []) {
        this.cellOf[next] = id
        this.height[next] = y
        this.slopeX[next] = slopeX
        this.slopeZ[next] = slopeZ
        next++
      }
    }
    this.first[this.cols * this.rows] = next

    for (const mesh of meshes) this.blockMesh(mesh)
    for (const box of boxes) this.blockProp(box)
  }

  // ── Building ──────────────────────────────────────────────────────────────

  /** Every surface that is flat enough to walk on, at the middle of each cell. */
  private findFloors(meshes: Triangles[]): FoundFloor[][] {
    const floors: FoundFloor[][] = []
    const triangle = new Triangle()
    const normal = new Vector3()
    const bounds = new Box3()
    for (const mesh of meshes) {
      for (let i = 0; i < mesh.indices.length; i += 3) {
        readTriangle(mesh, i, triangle)
        triangle.getNormal(normal)
        // Some models have faces that point the wrong way.
        if (Math.abs(normal.y) < WALKABLE_NORMAL_Y) continue
        const { a, b, c } = triangle
        const slopeX = -normal.x / normal.y
        const slopeZ = -normal.z / normal.y
        bounds.setFromPoints([a, b, c])
        this.forEachCellTouching(bounds, 0, (id, col, row) => {
          const x = this.xOf(col)
          const z = this.zOf(row)
          if (!isInside(triangle, x, z)) return
          const y = a.y + slopeX * (x - a.x) + slopeZ * (z - a.z)
          ;(floors[id] ??= []).push({ y, slopeX, slopeZ })
        })
      }
    }
    for (const cell of floors) {
      if (!cell || cell.length < 2) continue
      cell.sort((a, b) => a.y - b.y)
      // Of surfaces right above each other, such as ground and road, only the top one counts.
      const kept = cell.filter(({ y }, i) => i === cell.length - 1 || cell[i + 1].y - y > SAME_FLOOR)
      cell.length = 0
      cell.push(...kept)
    }
    return floors
  }

  /** Block the floors where a body would touch one of these triangles. */
  private blockMesh(mesh: Triangles) {
    const triangle = new Triangle()
    const normal = new Vector3()
    const bounds = new Box3()
    const body = new Box3()
    for (let i = 0; i < mesh.indices.length; i += 3) {
      readTriangle(mesh, i, triangle)
      bounds.setFromPoints([triangle.a, triangle.b, triangle.c])
      const isWalkable = Math.abs(triangle.getNormal(normal).y) >= WALKABLE_NORMAL_Y
      this.forEachCellTouching(bounds, BODY_HALF_WIDTH, (id, col, row) => {
        for (let floor = this.first[id]; floor < this.first[id + 1]; floor++) {
          if (this.blocked[floor]) continue
          const y = this.height[floor]
          // On a slope, the ground itself is higher on one side of the body.
          const rise = (Math.abs(this.slopeX[floor]) + Math.abs(this.slopeZ[floor])) * BODY_HALF_WIDTH
          const bottom = y + (isWalkable ? SAME_FLOOR : OBSTACLE) + rise
          if (bounds.max.y < bottom || bounds.min.y > y + BODY_TOP) continue
          const x = this.xOf(col)
          const z = this.zOf(row)
          body.min.set(x - BODY_HALF_WIDTH, bottom, z - BODY_HALF_WIDTH)
          body.max.set(x + BODY_HALF_WIDTH, y + BODY_TOP, z + BODY_HALF_WIDTH)
          if (body.intersectsTriangle(triangle)) this.blocked[floor] = 1
        }
      })
    }
  }

  /** Crates and barrels: small enough that their bounding circle will do. */
  private blockProp(collider: RAPIER.Collider) {
    const { x, y, z } = collider.translation()
    const size = collider.halfExtents()
    if (!size) return
    const radius = Math.hypot(size.x, size.z)
    const bounds = new Box3(new Vector3(x - radius, y - size.y, z - radius), new Vector3(x + radius, y + size.y, z + radius))
    this.forEachCellTouching(bounds, BODY_HALF_WIDTH, (id) => {
      for (let floor = this.first[id]; floor < this.first[id + 1]; floor++) {
        const ground = this.height[floor]
        if (bounds.max.y > ground + OBSTACLE && bounds.min.y < ground + BODY_TOP) this.blocked[floor] = 1
      }
    })
  }

  /** Visit cells whose middle is within `margin` of the bounds, seen from above. */
  private forEachCellTouching({ min, max }: Box3, margin: number, visit: (id: number, c: number, r: number) => void) {
    const toCol = (x: number) => x / this.cell + this.cols / 2 - 0.5
    const toRow = (z: number) => z / this.cell + this.rows / 2 - 0.5
    const c0 = Math.max(0, Math.ceil(toCol(min.x - margin)))
    const c1 = Math.min(this.cols - 1, Math.floor(toCol(max.x + margin)))
    const r0 = Math.max(0, Math.ceil(toRow(min.z - margin)))
    const r1 = Math.min(this.rows - 1, Math.floor(toRow(max.z + margin)))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) visit(r * this.cols + c, c, r)
    }
  }

  /**
   * Block every floor that can't be reached on foot from `start`, such as sealed
   * building interiors and roofs without stairs. Skipped when only a tiny pocket
   * is reachable, which means `start` itself was a bad spot.
   */
  keepReachableFrom(start: Vector3) {
    const origin = this.nearestFloor(start, 50)
    if (origin < 0) return
    const reached = new Uint8Array(this.blocked.length)
    const queue = [origin]
    reached[origin] = 1
    for (let i = 0; i < queue.length; i++) {
      for (let n = 0; n < 4; n++) {
        const next = this.step(queue[i], NEIGHBOURS[n][0], NEIGHBOURS[n][1])
        if (next < 0 || reached[next]) continue
        reached[next] = 1
        queue.push(next)
      }
    }
    if (queue.length < MIN_REACHABLE_FLOORS) return
    for (let floor = 0; floor < reached.length; floor++) if (!reached[floor]) this.blocked[floor] = 1
  }

  // ── Looking up places ─────────────────────────────────────────────────────

  private xOf(col: number): number {
    return (col - this.cols / 2 + 0.5) * this.cell
  }

  private zOf(row: number): number {
    return (row - this.rows / 2 + 0.5) * this.cell
  }

  /** The free floor under a body whose middle is at `p`, or -1. */
  private floorAt(col: number, row: number, y: number): Floor {
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return -1
    const id = row * this.cols + col
    let best = -1
    for (let floor = this.first[id]; floor < this.first[id + 1]; floor++) {
      if (this.blocked[floor]) continue
      if (best < 0 || Math.abs(this.height[floor] + BODY_CENTER - y) < Math.abs(this.height[best] + BODY_CENTER - y)) best = floor
    }
    return best
  }

  private nearestFloor(p: Vector3, maxRing = 8): Floor {
    const col = Math.floor(p.x / this.cell + this.cols / 2)
    const row = Math.floor(p.z / this.cell + this.rows / 2)
    for (let ring = 0; ring <= maxRing; ring++) {
      let best = -1
      let bestOff = Infinity
      for (let dc = -ring; dc <= ring; dc++) {
        // Only the outline of the square; the inside has been looked at.
        const stride = Math.abs(dc) === ring ? 1 : ring * 2
        for (let dr = -ring; dr <= ring; dr += stride || 1) {
          const floor = this.floorAt(col + dc, row + dr, p.y)
          if (floor < 0) continue
          const off = Math.abs(this.height[floor] + BODY_CENTER - p.y)
          if (off < bestOff) [best, bestOff] = [floor, off]
        }
      }
      if (best >= 0) return best
    }
    return -1
  }

  /** The point about 1 m above the middle of a floor. */
  private pointOn(floor: Floor, out = new Vector3()): Vector3 {
    const id = this.cellOf[floor]
    const col = id % this.cols
    return out.set(this.xOf(col), this.height[floor] + BODY_CENTER, this.zOf((id - col) / this.cols))
  }

  /** The floor one gets to by walking one cell over, or -1. */
  private step(from: Floor, dc: number, dr: number): Floor {
    const id = this.cellOf[from]
    const col = (id % this.cols) + dc
    const row = Math.floor(id / this.cols) + dr
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return -1
    const next = row * this.cols + col
    const [dx, dz] = [dc * this.cell, dr * this.cell]
    const ahead = this.height[from] + this.slopeX[from] * dx + this.slopeZ[from] * dz
    for (let floor = this.first[next]; floor < this.first[next + 1]; floor++) {
      if (this.blocked[floor]) continue
      // Where a slope starts or ends, only one of the two floors knows about it.
      const back = this.height[floor] - this.slopeX[floor] * dx - this.slopeZ[floor] * dz
      if (Math.min(Math.abs(ahead - this.height[floor]), Math.abs(back - this.height[from])) > STEP) continue
      if (dc === 0 || dr === 0) return floor
      // Don't cut corners.
      const viaX = this.step(from, dc, 0)
      const viaZ = this.step(from, 0, dr)
      return viaX >= 0 && viaZ >= 0 && this.step(viaX, 0, dr) === floor && this.step(viaZ, dc, 0) === floor ? floor : -1
    }
    return -1
  }

  /** Whether a body at `p` could stand there: no wall, and no drop. */
  canStandAt(p: Vector3): boolean {
    const floor = this.floorAt(Math.floor(p.x / this.cell + this.cols / 2), Math.floor(p.z / this.cell + this.rows / 2), p.y)
    return floor >= 0 && Math.abs(this.height[floor] + BODY_CENTER - p.y) < 1
  }

  /**
   * The nearest free place to a point, whose height is that of a body's middle:
   * 1 m above the floor. Looks up to `maxRing` cells away; null if none is free.
   */
  nearestWalkable(p: Vector3, maxRing = 8, out = new Vector3()): Vector3 | null {
    const floor = this.nearestFloor(p, maxRing)
    return floor < 0 ? null : this.pointOn(floor, out)
  }

  /** A random free place on any floor. Tries up to `tries` times. */
  randomWalkable(tries = 200, out = new Vector3()): Vector3 | null {
    for (let i = 0; i < tries; i++) {
      const floor = Math.floor(Math.random() * this.blocked.length)
      if (this.blocked[floor] === 0) return this.pointOn(floor, out)
    }
    return null
  }

  // ── Paths ─────────────────────────────────────────────────────────────────

  /**
   * A* between two points, given like in `nearestWalkable`. Returns the corners
   * of the way, ending at the destination, or null if there is no way that is
   * at most `maxLength` metres long.
   */
  findPath(from: Vector3, to: Vector3, maxLength = Infinity): Vector3[] | null {
    const start = this.nearestFloor(from)
    const goal = this.nearestFloor(to)
    if (start < 0 || goal < 0) return null
    if (start === goal) return [this.pointOn(goal)]
    const maxCost = maxLength / this.cell

    const open = new MinHeap()
    const came = new Map<Floor, Floor>()
    const costs = new Map<Floor, number>([[start, 0]])
    open.push(start, this.distance(start, goal))
    let found = false
    while (open.size > 0) {
      const current = open.pop()!
      if (current === goal) {
        found = true
        break
      }
      const cost = costs.get(current)!
      for (const [dc, dr, length] of NEIGHBOURS) {
        const next = this.step(current, dc, dr)
        if (next < 0 || cost + length >= (costs.get(next) ?? Infinity)) continue
        const total = cost + length + this.distance(next, goal)
        if (total > maxCost) continue
        came.set(next, current)
        costs.set(next, cost + length)
        open.push(next, total)
      }
    }
    if (!found) return null

    const floors: Floor[] = []
    for (let floor: Floor | undefined = goal; floor !== undefined; floor = came.get(floor)) floors.push(floor)
    floors.reverse()

    // Leave out the floors in between where one can walk straight.
    const corners = [start]
    let anchor = 0
    for (let i = 2; i < floors.length; i++) {
      if (this.isStraightWalk(floors[anchor], floors[i])) continue
      anchor = i - 1
      corners.push(floors[anchor])
    }
    corners.push(goal)
    return corners.map((floor) => this.pointOn(floor))
  }

  /** Octile distance in cells, which is what a walk without obstacles costs. */
  private distance(a: Floor, b: Floor): number {
    const [idA, idB] = [this.cellOf[a], this.cellOf[b]]
    const dc = Math.abs((idA % this.cols) - (idB % this.cols))
    const dr = Math.abs(Math.floor(idA / this.cols) - Math.floor(idB / this.cols))
    return dc + dr + (Math.SQRT2 - 2) * Math.min(dc, dr)
  }

  /** Whether one can walk along the straight line between two floors (Bresenham). */
  private isStraightWalk(from: Floor, to: Floor): boolean {
    const [idA, idB] = [this.cellOf[from], this.cellOf[to]]
    const toCol = (idB % this.cols) - (idA % this.cols)
    const toRow = Math.floor(idB / this.cols) - Math.floor(idA / this.cols)
    const [dc, dr] = [Math.abs(toCol), Math.abs(toRow)]
    const [sc, sr] = [Math.sign(toCol), Math.sign(toRow)]
    let error = dc - dr
    let floor = from
    for (let left = Math.max(dc, dr); left > 0; left--) {
      const twice = 2 * error
      const moveCol = twice > -dr
      const moveRow = twice < dc
      if (moveCol) error -= dr
      if (moveRow) error += dc
      floor = this.step(floor, moveCol ? sc : 0, moveRow ? sr : 0)
      if (floor < 0) return false
    }
    return floor === to
  }

  /** For looking at the grid: a small cross on every free floor. */
  buildDebugObject(): Object3D {
    const positions: number[] = []
    const h = this.cell * 0.35
    const p = new Vector3()
    for (let floor = 0; floor < this.blocked.length; floor++) {
      if (this.blocked[floor]) continue
      this.pointOn(floor, p)
      const y = p.y - BODY_CENTER + 0.08
      const [riseX, riseZ] = [this.slopeX[floor] * h, this.slopeZ[floor] * h]
      positions.push(p.x - h, y - riseX, p.z, p.x + h, y + riseX, p.z)
      positions.push(p.x, y - riseZ, p.z - h, p.x, y + riseZ, p.z + h)
    }
    const geom = new BufferGeometry()
    geom.setAttribute('position', new Float32BufferAttribute(positions, 3))
    const mat = new LineBasicMaterial({ color: 0x33ddff })
    const lines = new LineSegments(geom, mat)
    lines.frustumCulled = false
    return lines
  }
}

interface Triangles {
  vertices: Float32Array
  indices: Uint32Array
}

interface FoundFloor {
  y: number
  slopeX: number
  slopeZ: number
}

function readTriangle({ vertices, indices }: Triangles, i: number, out: Triangle) {
  out.a.fromArray(vertices, indices[i] * 3)
  out.b.fromArray(vertices, indices[i + 1] * 3)
  out.c.fromArray(vertices, indices[i + 2] * 3)
}

/** Whether (x, z) is inside a triangle seen from above, edges included. */
function isInside({ a, b, c }: Triangle, x: number, z: number): boolean {
  const side = (p: Vector3, q: Vector3) => (q.x - p.x) * (z - p.z) - (q.z - p.z) * (x - p.x)
  const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)]
  const margin = 1e-4
  return (ab >= -margin && bc >= -margin && ca >= -margin) || (ab <= margin && bc <= margin && ca <= margin)
}

/** Tiny binary min-heap keyed by priority, storing integer ids. */
class MinHeap {
  private ids: number[] = []
  private pri: number[] = []
  get size(): number {
    return this.ids.length
  }
  push(id: number, priority: number) {
    this.ids.push(id)
    this.pri.push(priority)
    let i = this.ids.length - 1
    while (i > 0) {
      const parent = (i - 1) >> 1
      if (this.pri[parent] <= this.pri[i]) break
      this.swap(i, parent)
      i = parent
    }
  }
  pop(): number | undefined {
    if (this.ids.length === 0) return undefined
    const top = this.ids[0]
    const lastId = this.ids.pop()!
    const lastPri = this.pri.pop()!
    if (this.ids.length > 0) {
      this.ids[0] = lastId
      this.pri[0] = lastPri
      let i = 0
      const n = this.ids.length
      while (true) {
        const l = i * 2 + 1
        const r = i * 2 + 2
        let smallest = i
        if (l < n && this.pri[l] < this.pri[smallest]) smallest = l
        if (r < n && this.pri[r] < this.pri[smallest]) smallest = r
        if (smallest === i) break
        this.swap(i, smallest)
        i = smallest
      }
    }
    return top
  }
  private swap(a: number, b: number) {
    ;[this.ids[a], this.ids[b]] = [this.ids[b], this.ids[a]]
    ;[this.pri[a], this.pri[b]] = [this.pri[b], this.pri[a]]
  }
}
