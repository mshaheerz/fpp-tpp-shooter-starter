import { clamp } from '../common/math'

/** Seconds of one step. */
export const STEP = 1 / 60
const GRAVITY = 9.81

/** An upright body that pushes cloth and ropes aside. Heights in metres. */
export interface Pusher {
  x: number
  z: number
  bottom: number
  top: number
  radius: number
  /** Of a car (m/s): it throws things faster than feet do. */
  speed?: number
  /** How someone on foot moves (m/s). */
  vx?: number
  vz?: number
}

/** The air at a place; writes its velocity (m/s) into `out`. */
export type Wind = (x: number, y: number, z: number, out: [number, number, number]) => void

const _wind: [number, number, number] = [0, 0, 0]

/**
 * Points held together by links of a fixed length: cloth, or a rope.
 *
 * This isn't done by the physics engine, though it has cloth. There, one flag took
 * as long as all other physics together and stretched to twice its size. Nothing
 * here can push the player or the map, only the other way round.
 */
export class PointCloth {
  /** x, y and z of every point. */
  readonly at: Float32Array
  /** The same, one step earlier. */
  readonly before: Float32Array
  /** Which way the cloth faces at every point; the wind pushes against that. */
  readonly normals: Float32Array
  /** How easily each point is moved: 0 is pinned. */
  readonly ease: Float32Array
  private links: number[] = []
  private lengths: number[] = []
  private stiffness: number[] = []
  /** Share of the speed that is left after a step. */
  keep = 0.992
  /** How strongly the wind pushes it. */
  drag = 2.4
  /** How often per step the links are pulled to their length: more stretches less and costs more. */
  rounds = 3
  /** Lowest place (m) it can hang down to. */
  floor = 0.02
  /** Highest place (m) it can fly up to. */
  ceiling = Infinity
  /** Fastest a point moves (m/s), so that nothing can fly apart. */
  topSpeed = 20

  constructor(readonly count: number) {
    this.at = new Float32Array(count * 3)
    this.before = new Float32Array(count * 3)
    this.normals = new Float32Array(count * 3)
    this.ease = new Float32Array(count).fill(1)
  }

  place(i: number, x: number, y: number, z: number) {
    this.at.set([x, y, z], i * 3)
    this.before.set([x, y, z], i * 3)
  }

  /** `stiffness` from 0 to 1; low for links that only keep it from folding sharply. */
  link(a: number, b: number, length: number, stiffness = 1) {
    this.links.push(a, b)
    this.lengths.push(length)
    this.stiffness.push(stiffness)
  }

  /** One step of `STEP` seconds. */
  step(wind: Wind | null, pushers: readonly Pusher[]) {
    this.move(wind)
    for (let round = 0; round < this.rounds; round++) {
      this.holdTogether()
      // Last, so that nobody is seen through the cloth.
      if (round >= this.rounds - 2) for (const pusher of pushers) this.pushAside(pusher)
    }
  }

  private move(wind: Wind | null) {
    const { at, before, normals, ease, keep, drag, floor, ceiling } = this
    const most = this.topSpeed * STEP
    for (let i = 0; i < this.count; i++) {
      if (ease[i] === 0) continue
      const p = i * 3
      let vx = at[p] - before[p]
      let vy = at[p + 1] - before[p + 1]
      let vz = at[p + 2] - before[p + 2]
      let ax = 0
      let ay = -GRAVITY
      let az = 0
      if (wind) {
        wind(at[p], at[p + 1], at[p + 2], _wind)
        const nx = normals[p]
        const ny = normals[p + 1]
        const nz = normals[p + 2]
        const rx = _wind[0] - vx / STEP
        const ry = _wind[1] - vy / STEP
        const rz = _wind[2] - vz / STEP
        const against = (rx * nx + ry * ny + rz * nz) * drag
        // Along the cloth the air only rubs a little.
        ax += against * nx + rx * 0.25
        ay += against * ny + ry * 0.25
        az += against * nz + rz * 0.25
      }
      vx = clamp(vx * keep + ax * STEP * STEP, -most, most)
      vy = clamp(vy * keep + ay * STEP * STEP, -most, most)
      vz = clamp(vz * keep + az * STEP * STEP, -most, most)
      before[p] = at[p]
      before[p + 1] = at[p + 1]
      before[p + 2] = at[p + 2]
      at[p] += vx
      at[p + 1] = clamp(at[p + 1] + vy, floor, ceiling)
      at[p + 2] += vz
    }
  }

  private holdTogether() {
    const { at, ease, links, lengths, stiffness } = this
    for (let k = 0; k < lengths.length; k++) {
      const i = links[k * 2]
      const j = links[k * 2 + 1]
      const total = ease[i] + ease[j]
      if (total === 0) continue
      const a = i * 3
      const b = j * 3
      const dx = at[b] - at[a]
      const dy = at[b + 1] - at[a + 1]
      const dz = at[b + 2] - at[a + 2]
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (length < 1e-6) continue
      const change = ((length - lengths[k]) / length / total) * stiffness[k]
      const byA = change * ease[i]
      const byB = change * ease[j]
      at[a] += dx * byA
      at[a + 1] += dy * byA
      at[a + 2] += dz * byA
      at[b] -= dx * byB
      at[b + 1] -= dy * byB
      at[b + 2] -= dz * byB
    }
  }

  private pushAside({ x, z, bottom, top, radius }: Pusher) {
    const { at, ease } = this
    for (let i = 0; i < this.count; i++) {
      if (ease[i] === 0) continue
      const p = i * 3
      const dx = at[p] - x
      const dz = at[p + 2] - z
      const flat = dx * dx + dz * dz
      if (flat >= radius * radius || at[p + 1] < bottom || at[p + 1] > top) continue
      // Round at the top, like a head: from there it slides up instead of to the side.
      const shoulder = Math.max(bottom, top - radius)
      const dy = Math.max(0, at[p + 1] - shoulder)
      const distance = Math.sqrt(flat + dy * dy)
      if (distance >= radius) continue
      if (distance < 1e-4) {
        at[p + 1] = top
        continue
      }
      const out = radius / distance
      at[p] = x + dx * out
      if (dy > 0) at[p + 1] = shoulder + dy * out
      at[p + 2] = z + dz * out
    }
  }

  /** Change the speed (m/s) of every point; `change` returns how much, along x, y and z, or null for none. */
  shove(change: (x: number, y: number, z: number) => readonly [number, number, number] | null) {
    const { at, before, ease } = this
    for (let i = 0; i < this.count; i++) {
      if (ease[i] === 0) continue
      const p = i * 3
      const by = change(at[p], at[p + 1], at[p + 2])
      if (!by) continue
      for (let axis = 0; axis < 3; axis++) before[p + axis] -= by[axis] * STEP * Math.sqrt(ease[i])
    }
  }

  /** Where the points are drawn, `alpha` of the way through the last step. */
  drawn(alpha: number, out: Float32Array) {
    const { at, before } = this
    for (let i = 0; i < at.length; i++) out[i] = before[i] + (at[i] - before[i]) * alpha
  }
}

/** Points in rows and columns, linked like woven cloth. `bend` keeps it from folding sharply, from 0 to 1. Point (column, row) is `column * rows + row`. */
export function weave(columns: number, rows: number, width: number, height: number, bend: number): PointCloth {
  const cloth = new PointCloth(columns * rows)
  const [across, down] = [width / (columns - 1), height / (rows - 1)]
  const slanted = Math.hypot(across, down)
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) {
      const i = c * rows + r
      if (c + 1 < columns) cloth.link(i, i + rows, across)
      if (r + 1 < rows) cloth.link(i, i + 1, down)
      if (c + 1 < columns && r + 1 < rows) {
        cloth.link(i, i + rows + 1, slanted, 0.4)
        cloth.link(i + 1, i + rows, slanted, 0.4)
      }
      if (bend === 0) continue
      if (c + 2 < columns) cloth.link(i, i + rows * 2, across * 2, bend)
      if (r + 2 < rows) cloth.link(i, i + 2, down * 2, bend)
    }
  }
  return cloth
}

/** Work out which way woven cloth faces at every point. */
export function faceWeave(points: ArrayLike<number>, columns: number, rows: number, out: Float32Array) {
  for (let c = 0; c < columns; c++) {
    for (let r = 0; r < rows; r++) {
      const left = (Math.max(0, c - 1) * rows + r) * 3
      const right = (Math.min(columns - 1, c + 1) * rows + r) * 3
      const above = (c * rows + Math.max(0, r - 1)) * 3
      const below = (c * rows + Math.min(rows - 1, r + 1)) * 3
      const ax = points[right] - points[left]
      const ay = points[right + 1] - points[left + 1]
      const az = points[right + 2] - points[left + 2]
      const bx = points[below] - points[above]
      const by = points[below + 1] - points[above + 1]
      const bz = points[below + 2] - points[above + 2]
      const x = by * az - bz * ay
      const y = bz * ax - bx * az
      const z = bx * ay - by * ax
      const length = Math.sqrt(x * x + y * y + z * z) || 1
      const p = (c * rows + r) * 3
      out[p] = x / length
      out[p + 1] = y / length
      out[p + 2] = z / length
    }
  }
}
