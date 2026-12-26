/**
 * Works out the light that reaches each point of a grid from all sides: from the
 * sky where it can be seen, and thrown back by lit surfaces where it can't. Runs
 * in a worker, so it uses nothing from the page or from three.
 */

export interface BakeJob {
  /** Nine numbers per triangle: its corners in the world. */
  corners: Float32Array
  /** Three numbers per triangle: how much light it throws back (linear). */
  colors: Float32Array
  /** One per triangle: 1 if it has a front on both sides. */
  twoSided: Uint8Array
  grid: Grid
  toSun: Vec
  /** Linear colour times intensity. */
  sun: Vec
  sky: SkyLight
}

type Vec = [number, number, number]

export interface Grid {
  min: Vec
  /** Distance between points (m) along x, y and z. */
  step: Vec
  count: Vec
}

/** Light of the sky, as what a surface facing up and one facing down would get, plus a photograph's. */
export interface SkyLight {
  up: Vec
  down: Vec
  /** Linear colours, rows from the top of the sky; as in three, the middle of a row looks along +x. */
  photo?: { width: number; height: number; data: Float32Array }
}

/** Per colour channel four numbers per point: how much light by x, y and z of the surface's direction, and from everywhere. */
export type Bounce = [Float32Array, Float32Array, Float32Array]

const RAYS = 64
/** How often light is passed on between surfaces. */
const PASSES = 3
const FAR = 1e9
/** A point that sees this share of insides stands in something solid. */
const MAX_INSIDE = 0.2
const LEAF = 4
/** Places tried for each cut through the triangles. */
const BINS = 12
/** Hits: no triangle, and the inside of one. */
const SKY = -1
const INSIDE = -2

/** What the rays of the points `first` to `end` meet. */
export interface Traced {
  first: number
  end: number
  /** For each ray the triangle, `SKY` or `INSIDE`. */
  hits: Int32Array
  distances: Float32Array
  /** How squarely the sun shines on what was hit; 0 in shadow. */
  sunlit: Float32Array
  /** One per point: 1 if it stands in something solid. */
  isSolid: Uint8Array
}

/** The slow part, for some of the points, so that several workers can share it. */
export function trace({ corners, twoSided, grid, toSun }: BakeJob, first: number, end: number): Traced {
  const tree = new Tree(corners)
  const directions = spread(RAYS)
  const hits = new Int32Array((end - first) * RAYS)
  const distances = new Float32Array((end - first) * RAYS)
  const sunlit = new Float32Array((end - first) * RAYS)
  const isSolid = new Uint8Array(end - first)
  const normal: Vec = [0, 0, 0]
  for (let p = 0; p < end - first; p++) {
    const [x, y, z] = pointAt(grid, first + p)
    let inside = 0
    for (let r = 0; r < RAYS; r++) {
      const dx = directions[r * 3], dy = directions[r * 3 + 1], dz = directions[r * 3 + 2]
      const at = p * RAYS + r
      const triangle = tree.cast(x, y, z, dx, dy, dz, FAR, false)
      if (triangle < 0) {
        hits[at] = SKY
        continue
      }
      tree.normalOf(triangle, normal)
      if (normal[0] * dx + normal[1] * dy + normal[2] * dz > 0) {
        if (!twoSided[triangle]) {
          hits[at] = INSIDE
          inside++
          continue
        }
        normal[0] = -normal[0]; normal[1] = -normal[1]; normal[2] = -normal[2]
      }
      hits[at] = triangle
      const distance = (distances[at] = tree.distance)
      const facing = normal[0] * toSun[0] + normal[1] * toSun[1] + normal[2] * toSun[2]
      if (facing <= 0) continue
      const hx = x + dx * distance + normal[0] * 0.02, hy = y + dy * distance + normal[1] * 0.02, hz = z + dz * distance + normal[2] * 0.02
      if (tree.cast(hx, hy, hz, toSun[0], toSun[1], toSun[2], FAR, true) < 0) sunlit[at] = facing
    }
    isSolid[p] = inside > RAYS * MAX_INSIDE ? 1 : 0
  }
  return { first, end, hits, distances, sunlit, isSolid }
}

/** Pass the light on between the surfaces that the rays of all points met. */
export function gather({ corners, colors, grid, sun, sky }: BakeJob, parts: Traced[]): Bounce {
  const [nx, ny, nz] = grid.count
  const points = nx * ny * nz
  const directions = spread(RAYS)
  const skyLight = Array.from({ length: RAYS }, (_, i) => skyAt(sky, directions[i * 3], directions[i * 3 + 1], directions[i * 3 + 2]))
  const normals = normalsOf(corners)
  const isSolid = new Uint8Array(points)
  for (const part of parts) isSolid.set(part.isSolid, part.first)

  const normal: Vec = [0, 0, 0]
  let light = emptyBounce(points)
  const arriving: Vec = [0, 0, 0]
  for (let pass = 0; pass < PASSES; pass++) {
    const next = emptyBounce(points)
    for (const { first, end, hits, distances, sunlit } of parts) for (let p = first; p < end; p++) {
      if (isSolid[p]) continue
      const [x, y, z] = pointAt(grid, p)
      for (let r = 0; r < RAYS; r++) {
        const at = (p - first) * RAYS + r
        const triangle = hits[at]
        if (triangle === INSIDE) continue
        const dx = directions[r * 3], dy = directions[r * 3 + 1], dz = directions[r * 3 + 2]
        if (triangle !== SKY) {
          const n = triangle * 3
          const side = normals[n] * dx + normals[n + 1] * dy + normals[n + 2] * dz > 0 ? -1 : 1
          for (let i = 0; i < 3; i++) normal[i] = normals[n + i] * side
          // A little in front of the surface, so as not to read behind it.
          const back = Math.max(0, distances[at] - 0.3)
          // Nothing has been passed on yet in the first pass.
          if (pass > 0) lightAt(light, grid, x + dx * back, y + dy * back, z + dz * back, normal, arriving)
        }
        for (let c = 0; c < 3; c++) {
          const value = triangle === SKY
            ? skyLight[r][c]
            : (colors[triangle * 3 + c] / Math.PI) * (sun[c] * sunlit[at] + arriving[c])
          const channel = next[c]
          channel[p * 4] += value * dx
          channel[p * 4 + 1] += value * dy
          channel[p * 4 + 2] += value * dz
          channel[p * 4 + 3] += value
        }
      }
      // From the average over all directions to the light on a surface.
      for (const channel of next) {
        for (let i = 0; i < 3; i++) channel[p * 4 + i] *= (2 * Math.PI) / RAYS
        channel[p * 4 + 3] *= Math.PI / RAYS
      }
    }
    fillSolid(next, isSolid, grid)
    light = next
  }
  return light
}

const emptyBounce = (points: number): Bounce => [new Float32Array(points * 4), new Float32Array(points * 4), new Float32Array(points * 4)]

function pointAt({ min, step, count: [nx, ny] }: Grid, p: number): Vec {
  return [min[0] + (p % nx) * step[0], min[1] + (Math.floor(p / nx) % ny) * step[1], min[2] + Math.floor(p / (nx * ny)) * step[2]]
}

/** Points inside things get the light of their neighbours, because the graphics chip blends between points. */
function fillSolid(light: Bounce, isSolid: Uint8Array, { count: [nx, ny, nz] }: Grid) {
  const isKnown = isSolid.map((solid) => 1 - solid)
  const steps = [[1, nx], [nx, ny], [nx * ny, nz]]
  for (let round = 0; round < 4; round++) {
    const found: number[] = []
    for (let p = 0; p < isKnown.length; p++) {
      if (isKnown[p]) continue
      const neighbours: number[] = []
      for (const [stride, size] of steps) {
        const place = Math.floor(p / stride) % size
        if (place > 0 && isKnown[p - stride]) neighbours.push(p - stride)
        if (place < size - 1 && isKnown[p + stride]) neighbours.push(p + stride)
      }
      if (neighbours.length === 0) continue
      found.push(p)
      for (const channel of light) {
        for (let i = 0; i < 4; i++) channel[p * 4 + i] = neighbours.reduce((sum, n) => sum + channel[n * 4 + i], 0) / neighbours.length
      }
    }
    for (const p of found) isKnown[p] = 1
  }
}

/** Light on a surface at a place between the points, as the shader works it out. */
function lightAt(light: Bounce, { min, step, count: [nx, ny, nz] }: Grid, x: number, y: number, z: number, normal: Vec, out: Vec) {
  const fx = Math.min(nx - 1, Math.max(0, (x - min[0]) / step[0]))
  const fy = Math.min(ny - 1, Math.max(0, (y - min[1]) / step[1]))
  const fz = Math.min(nz - 1, Math.max(0, (z - min[2]) / step[2]))
  const ix = Math.min(nx - 2, Math.floor(fx)), iy = Math.min(ny - 2, Math.floor(fy)), iz = Math.min(nz - 2, Math.floor(fz))
  const [red, green, blue] = light
  const a = normal[0], b = normal[1], c = normal[2]
  out[0] = out[1] = out[2] = 0
  for (let corner = 0; corner < 8; corner++) {
    const cx = corner & 1, cy = (corner >> 1) & 1, cz = corner >> 2
    const weight = (cx ? fx - ix : 1 - fx + ix) * (cy ? fy - iy : 1 - fy + iy) * (cz ? fz - iz : 1 - fz + iz)
    if (weight === 0) continue
    const p = (ix + cx + (iy + cy + (iz + cz) * ny) * nx) * 4
    out[0] += weight * (red[p] * a + red[p + 1] * b + red[p + 2] * c + red[p + 3])
    out[1] += weight * (green[p] * a + green[p + 1] * b + green[p + 2] * c + green[p + 3])
    out[2] += weight * (blue[p] * a + blue[p + 1] * b + blue[p + 2] * c + blue[p + 3])
  }
  for (let c = 0; c < 3; c++) out[c] = Math.max(0, out[c])
}

function skyAt({ up, down, photo }: SkyLight, x: number, y: number, z: number): Vec {
  const lamp = y > 0 ? up : down
  const light: Vec = [lamp[0] / Math.PI, lamp[1] / Math.PI, lamp[2] / Math.PI]
  if (photo) {
    const column = Math.min(photo.width - 1, Math.floor((Math.atan2(z, x) / (2 * Math.PI) + 0.5) * photo.width))
    const row = Math.min(photo.height - 1, Math.floor((0.5 - Math.asin(y) / Math.PI) * photo.height))
    for (let c = 0; c < 3; c++) light[c] += photo.data[(row * photo.width + column) * 3 + c]
  }
  return light
}

/** Directions evenly spread over a ball. */
function spread(count: number): Float32Array {
  const directions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    const y = 1 - (2 * i + 1) / count
    const angle = i * Math.PI * (3 - Math.sqrt(5))
    const flat = Math.sqrt(1 - y * y)
    directions.set([Math.cos(angle) * flat, y, Math.sin(angle) * flat], i * 3)
  }
  return directions
}

function normalsOf(corners: Float32Array): Float32Array {
  const normals = new Float32Array(corners.length / 3)
  for (let i = 0; i < corners.length; i += 9) {
    const ax = corners[i + 3] - corners[i], ay = corners[i + 4] - corners[i + 1], az = corners[i + 5] - corners[i + 2]
    const bx = corners[i + 6] - corners[i], by = corners[i + 7] - corners[i + 1], bz = corners[i + 8] - corners[i + 2]
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx
    const length = Math.sqrt(x * x + y * y + z * z) || 1
    normals.set([x / length, y / length, z / length], i / 3)
  }
  return normals
}

/** Finds the triangle that a ray meets, through boxes within boxes. */
class Tree {
  /** How far away the last hit was. */
  distance = 0
  /** Six numbers per box: its lowest and highest corner. */
  private readonly boxes: Float64Array
  /** For a box of boxes, its second one (the first follows it) and 0; else its first triangle in `order`, and how many. */
  private readonly links: Int32Array
  private readonly order: Uint32Array
  private readonly normals: Float32Array
  private size = 0
  private readonly counts = new Int32Array(BINS)
  private readonly bounds = new Float64Array(BINS * 6)
  private readonly costs = new Float64Array(BINS)
  /** Where along the ray each box on the stack begins. */
  private readonly starts = new Float64Array(128)
  private readonly stack = new Int32Array(128)

  constructor(private readonly corners: Float32Array) {
    const count = corners.length / 9
    this.boxes = new Float64Array(count * 12)
    this.links = new Int32Array(count * 4)
    this.normals = normalsOf(corners)
    this.order = Uint32Array.from({ length: count }, (_, i) => i)
    const middles = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) {
      for (let a = 0; a < 3; a++) middles[i * 3 + a] = (corners[i * 9 + a] + corners[i * 9 + 3 + a] + corners[i * 9 + 6 + a]) / 3
    }
    if (count > 0) this.split(0, count, middles)
  }

  private split(start: number, end: number, middles: Float32Array) {
    const { boxes, links, order, corners } = this
    const node = this.size++
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    const span = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
    for (let i = start; i < end; i++) {
      const triangle = order[i]
      for (let a = 0; a < 3; a++) {
        for (let k = a; k < 9; k += 3) {
          const value = corners[triangle * 9 + k]
          if (value < box[a]) box[a] = value
          if (value > box[a + 3]) box[a + 3] = value
        }
        const middle = middles[triangle * 3 + a]
        if (middle < span[a]) span[a] = middle
        if (middle > span[a + 3]) span[a + 3] = middle
      }
    }
    boxes.set(box, node * 6)
    links[node * 2] = start
    links[node * 2 + 1] = end - start
    if (end - start <= LEAF) return
    const sizes = [span[3] - span[0], span[4] - span[1], span[5] - span[2]]
    const longest = sizes.indexOf(Math.max(...sizes))
    // In a small box it matters little where the cut is.
    const [axis, middle] = end - start > 24 ? this.bestCut(start, end, middles, span) : [longest, (span[longest] + span[longest + 3]) / 2]
    let cut = start
    for (let i = start; i < end; i++) {
      if (middles[order[i] * 3 + axis] >= middle) continue
      const other = order[cut]
      order[cut++] = order[i]
      order[i] = other
    }
    if (cut === start || cut === end) cut = (start + end) >> 1
    this.split(start, cut, middles)
    links[node * 2] = this.size
    links[node * 2 + 1] = 0
    this.split(cut, end, middles)
  }

  /** Where to cut so that rays have the least to look through: few triangles in large boxes. */
  private bestCut(start: number, end: number, middles: Float32Array, span: number[]): [axis: number, at: number] {
    const { order, corners } = this
    let best: [number, number] = [0, (span[0] + span[3]) / 2]
    let least = Infinity
    for (let axis = 0; axis < 3; axis++) {
      const low = span[axis], size = span[axis + 3] - low
      if (size <= 0) continue
      const { counts, bounds, costs } = this
      counts.fill(0)
      costs.fill(0)
      for (let i = 0; i < bounds.length; i++) bounds[i] = i % 6 < 3 ? Infinity : -Infinity
      for (let i = start; i < end; i++) {
        const triangle = order[i]
        const bin = Math.min(BINS - 1, Math.floor(((middles[triangle * 3 + axis] - low) / size) * BINS))
        counts[bin]++
        for (let a = 0; a < 3; a++) {
          const at = bin * 6 + a, corner = triangle * 9 + a
          const v1 = corners[corner], v2 = corners[corner + 3], v3 = corners[corner + 6]
          const low = v1 < v2 ? (v1 < v3 ? v1 : v3) : v2 < v3 ? v2 : v3
          const high = v1 > v2 ? (v1 > v3 ? v1 : v3) : v2 > v3 ? v2 : v3
          if (low < bounds[at]) bounds[at] = low
          if (high > bounds[at + 3]) bounds[at + 3] = high
        }
      }
      // What each cut costs, from the left and then from the right.
      for (const isRight of [false, true]) {
        const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity]
        let count = 0
        for (let n = 0; n < BINS - 1; n++) {
          const bin = isRight ? BINS - 1 - n : n
          count += counts[bin]
          for (let a = 0; a < 3; a++) {
            box[a] = Math.min(box[a], bounds[bin * 6 + a])
            box[a + 3] = Math.max(box[a + 3], bounds[bin * 6 + a + 3])
          }
          const [x, y, z] = [box[3] - box[0], box[4] - box[1], box[5] - box[2]]
          costs[isRight ? bin : bin + 1] += count ? count * (x * y + y * z + z * x) : 0
        }
      }
      for (let cut = 1; cut < BINS; cut++) {
        if (costs[cut] >= least) continue
        least = costs[cut]
        best = [axis, low + (size * cut) / BINS]
      }
    }
    return best
  }

  normalOf(triangle: number, out: Vec) {
    out[0] = this.normals[triangle * 3]
    out[1] = this.normals[triangle * 3 + 1]
    out[2] = this.normals[triangle * 3 + 2]
  }

  /** Where the ray enters a box, or -1 if it misses it or comes later than `far`. */
  private enter(node: number, x: number, y: number, z: number, ix: number, iy: number, iz: number, far: number): number {
    const { boxes } = this
    const b = node * 6
    const x1 = (boxes[b] - x) * ix, x2 = (boxes[b + 3] - x) * ix
    const y1 = (boxes[b + 1] - y) * iy, y2 = (boxes[b + 4] - y) * iy
    const z1 = (boxes[b + 2] - z) * iz, z2 = (boxes[b + 5] - z) * iz
    let near = x1 < x2 ? x1 : x2, end = x1 < x2 ? x2 : x1
    const nearY = y1 < y2 ? y1 : y2, endY = y1 < y2 ? y2 : y1
    const nearZ = z1 < z2 ? z1 : z2, endZ = z1 < z2 ? z2 : z1
    if (nearY > near) near = nearY
    if (nearZ > near) near = nearZ
    if (near < 0) near = 0
    if (endY < end) end = endY
    if (endZ < end) end = endZ
    return near > end || near > far ? -1 : near
  }

  /** The nearest triangle, or with `any` the first one found; -1 if there is none. */
  cast(x: number, y: number, z: number, dx: number, dy: number, dz: number, far: number, any: boolean): number {
    const { links, order, corners: c, stack, starts } = this
    if (this.size === 0) return -1
    const ix = 1 / (dx || 1e-9), iy = 1 / (dy || 1e-9), iz = 1 / (dz || 1e-9)
    let best = -1
    let size = 0
    if (this.enter(0, x, y, z, ix, iy, iz, far) >= 0) stack[size++] = 0
    while (size > 0) {
      const node = stack[--size]
      if (starts[size] > far) continue
      const count = links[node * 2 + 1]
      if (count === 0) {
        // The nearer box first: a hit in it rules out most of what is behind.
        let first = node + 1, second = links[node * 2]
        let a = this.enter(first, x, y, z, ix, iy, iz, far), b = this.enter(second, x, y, z, ix, iy, iz, far)
        if (b >= 0 && (a < 0 || b < a)) {
          const box = first, start = a
          first = second; a = b
          second = box; b = start
        }
        if (b >= 0) { starts[size] = b; stack[size++] = second }
        if (a >= 0) { starts[size] = a; stack[size++] = first }
        continue
      }
      const start = links[node * 2]
      for (let n = start; n < start + count; n++) {
        const i = order[n] * 9
        const e1x = c[i + 3] - c[i], e1y = c[i + 4] - c[i + 1], e1z = c[i + 5] - c[i + 2]
        const e2x = c[i + 6] - c[i], e2y = c[i + 7] - c[i + 1], e2z = c[i + 8] - c[i + 2]
        const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x
        const determinant = e1x * px + e1y * py + e1z * pz
        if (determinant > -1e-10 && determinant < 1e-10) continue
        const tx = x - c[i], ty = y - c[i + 1], tz = z - c[i + 2]
        const u = (tx * px + ty * py + tz * pz) / determinant
        if (u < 0 || u > 1) continue
        const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x
        const v = (dx * qx + dy * qy + dz * qz) / determinant
        if (v < 0 || u + v > 1) continue
        const distance = (e2x * qx + e2y * qy + e2z * qz) / determinant
        if (distance <= 1e-4 || distance >= far) continue
        far = distance
        best = order[n]
        if (any) return best
      }
    }
    this.distance = far
    return best
  }
}

/** What can be handed over between workers instead of copied. */
export const buffersOf = ({ hits, distances, sunlit, isSolid }: Traced): ArrayBuffer[] =>
  [hits, distances, sunlit, isSolid].map(({ buffer }) => buffer as ArrayBuffer)
