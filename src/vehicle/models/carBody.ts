import { Vector3 } from 'three'
import { clamp, lerp, smooth } from '../../common/math'
import { BLACK, curve, DARK, GLASS, look, type Bodywork, type Corner, type Look } from './Bodywork'

/** The shape of a car body, in metres: z is ahead of its middle, y above the ground. */
export interface CarShape {
  paint: Look
  /** Half the width at the widest place. */
  half: number
  /** Heights along the middle, from the back to the front: boot, waist under the windows, bonnet. */
  line: Corner[]
  /** Heights of the lower edge, from the back to the front. */
  sill: Corner[]
  /** How much narrower the ends are, and over which length. */
  nose: { narrow: number; length: number }
  tail: { narrow: number; length: number }
  /** How much lower the shoulder is than the middle, and how round. */
  crown: number
  shoulder: number
  /** How far the lower part of the side goes in. */
  tuck: number
  wheels: { at: number[]; radius: number; height: number; flare: number }
  /** Unpainted lower edge: share of the height of the side. */
  skirt?: number
  /** Open back of a pickup. */
  bed?: { from: number; to: number; floor: number }
  cabin: {
    /** From back to front: foot of the rear window, end and beginning of the roof, foot of the windscreen. */
    z: [number, number, number, number]
    base: number
    roof: number
    /** How far the windows are in from the shoulder, and how far they lean in up to the roof. */
    inset: number
    lean: number
    /** How far the windscreen bulges ahead. */
    bulge: number
    /** Middles of the posts between the side windows. */
    posts: number[]
    /** Sides without windows, from here to there. */
    closed?: [number, number]
    /** The back has no window. */
    closedBack?: boolean
    roofPaint?: Look
  }
}

const POST = 0.045
/** How far the ends stand out, from the rim to the middle. */
const BULGE: Corner[] = [[1, 0], [0.93, 0.012], [0.55, 0.03], [0, 0.035]]
const FRAME = 0.06
const CAP = look(0x111213, 'plastic')

const sorted = (values: number[]) => values.sort((a, b) => a - b).filter((value, i, all) => i === 0 || value - all[i - 1] > 0.0015)

export interface CarSurface {
  /** Half the width of the body at a place. */
  sideAt(y: number, z: number): number
  /** Half the width of the cabin at a height. */
  windowAt(y: number): number
  topAt(z: number): number
  bottomAt(z: number): number
  /**
   * A piece that follows the front (or the back), between two places across it (x) and two heights, on both sides.
   * `out` is how far it stands out.
   */
  patch(end: 'front' | 'back', across: [number, number], heights: [number, number], material: Look, out?: number): void
  /** Paint a thin line on the side, through places given as (z, y). */
  seam(points: Corner[], width?: number, material?: Look): void
}

/** Build the painted body with its cabin and windows. */
export function carBody(work: Bodywork, shape: CarShape): CarSurface {
  const { paint, half, line, wheels, nose, tail, crown, shoulder, tuck, skirt = 0.12, bed, cabin } = shape
  const [back, front] = [line[0][0], line[line.length - 1][0]]
  const lineAt = curve(line)
  const sillAt = curve(shape.sill)
  const topAt = (z: number) => lineAt(z)
  const waistAt = (z: number) => lineAt(z) - crown

  const bottomAt = (z: number) => {
    const arch = wheels.at.find((at) => Math.abs(z - at) <= wheels.radius + 0.0005)
    if (arch === undefined) return sillAt(z)
    return wheels.height + Math.sqrt(Math.max(0, wheels.radius ** 2 - (z - arch) ** 2))
  }
  const narrowing = (left: number, { narrow, length }: { narrow: number; length: number }) => {
    // A gentle taper, and a round corner at its end.
    const taper = narrow * (1 - clamp(left / length, 0, 1)) ** 2.4
    const corner = 0.13 * (1 - Math.sqrt(1 - (1 - clamp(left / 0.16, 0, 1)) ** 2))
    return taper + corner
  }
  const widthAt = (z: number) => half - narrowing(front - z, nose) - narrowing(z - back, tail)
  const sideAt = (y: number, z: number) => {
    const [low, high] = [sillAt(z), waistAt(z)]
    const share = clamp((y - low) / (high - low), 0, 1)
    let x = widthAt(z) - tuck * (1 - share) ** 2 - 0.035 * share ** 4
    // A crease along the side that catches the light.
    x += 0.012 * smooth(share, 0.56, 0.66) * (1 - smooth(share, 0.66, 1))
    for (const at of wheels.at) {
      const away = Math.hypot(z - at, y - wheels.height) - wheels.radius
      x += wheels.flare * (1 - smooth(away, 0.015, 0.2))
    }
    return x
  }

  // ── The body ────────────────────────────────────────────────────────────

  const stations = [back, front, ...line.map(([z]) => z), ...cabin.z]
  for (let z = back; z < front; z += 0.14) stations.push(z)
  for (const offset of [0.012, 0.035, 0.07, 0.11, 0.16]) stations.push(back + offset, front - offset)
  for (const at of wheels.at) {
    for (let k = 0; k <= 16; k++) stations.push(at + Math.cos((k / 16) * Math.PI) * wheels.radius)
    for (const side of [-1, 1]) stations.push(at + side * (wheels.radius + 0.004), at + side * (wheels.radius + 0.06), at + side * (wheels.radius + 0.14))
  }
  if (bed) stations.push(bed.from, bed.from + 0.004, bed.to, bed.to - 0.004)
  const zs = sorted(stations)

  const RISES = [0, 0.055, skirt + 0.06, 0.3, 0.45, 0.56, 0.61, 0.66, 0.78, 0.9, 1]
  const ARC = [0.35, 0.7, 1]
  const ACROSS = [0.8, 0.55, 0.28, 0]
  const rows = zs.map((z) => {
    const [bottom, waist] = [bottomAt(z), waistAt(z)]
    const row: Vector3[] = RISES.map((share) => {
      const y = lerp(bottom, waist - shoulder, share)
      return new Vector3(sideAt(y, z), y, z)
    })
    const edge = row[row.length - 1].x
    for (const share of ARC) {
      const angle = (share * Math.PI) / 2
      row.push(new Vector3(edge - shoulder * (1 - Math.cos(angle)), waist - shoulder + shoulder * Math.sin(angle), z))
    }
    const rim = edge - shoulder
    if (bed && z > bed.from + 0.002 && z < bed.to - 0.002) {
      row.push(new Vector3(rim - 0.05, waist, z), new Vector3(rim - 0.06, bed.floor, z), new Vector3(rim * 0.4, bed.floor, z), new Vector3(0, bed.floor, z))
    } else {
      for (const share of ACROSS) row.push(new Vector3(rim * share, waist + crown * (1 - share ** 2), z))
    }
    return row
  })
  const inCabin = (z: number) => z > cabin.z[0] + 0.12 && z < cabin.z[3] - 0.1
  const topFrom = RISES.length + ARC.length - 1
  work.sheet(rows, (i, j) => {
    const z = (zs[i] + zs[i + 1]) / 2
    // The step from the sill to the arch of a wheel is open.
    if (j < 2) return BLACK
    if (j >= topFrom && bed && z > bed.from && z < bed.to) return BLACK
    if (j >= topFrom + 1 && inCabin(z)) return DARK
    return paint
  })

  // The ends.
  for (const [row, flip] of [[rows[0], true], [rows[rows.length - 1], false]] as const) {
    // Rows go forward along the body, so here from the rim to the middle.
    work.sheet(BULGE.map(([share, out]) => row.map(({ x, y, z }) => new Vector3(x * share, y, z + (flip ? -out : out)))), (_, j) => (j < 2 ? BLACK : paint), { flip })
  }

  // Inside the arches, and the floor between them.
  for (const at of wheels.at) {
    const arch = Array.from({ length: 17 }, (_, k) => {
      const angle = Math.PI - (k / 16) * Math.PI
      return { z: at + Math.cos(angle) * wheels.radius, y: wheels.height + Math.sin(angle) * wheels.radius }
    })
    arch.unshift({ z: arch[0].z, y: sillAt(at) })
    arch.push({ z: arch[arch.length - 1].z, y: sillAt(at) })
    work.sheet(arch.map(({ y, z }) => [new Vector3(sideAt(y, z), y, z), new Vector3(half - 0.36, y, z), new Vector3(half - 0.36, sillAt(at), z)]),
      () => DARK, { flip: true })
  }
  const low = Math.max(sillAt(0), 0.2)
  work.box(DARK, [0, low + 0.14, (back + front) / 2], [(half - 0.37) * 2, 0.28, front - back - 0.3])
  work.box(DARK, [0, low + 0.07, (wheels.at[0] + wheels.at[1]) / 2], [(half - 0.1) * 2, 0.13, Math.abs(wheels.at[0] - wheels.at[1]) - wheels.radius * 2 - 0.02])

  // ── The cabin ───────────────────────────────────────────────────────────

  const [z0, z1, z2, z3] = cabin.z
  const foot = half - cabin.inset
  const height = cabin.roof - cabin.base
  const windowAt = (y: number) => foot - cabin.lean * Math.max(0, (y - cabin.base) / height) ** 1.25
  const border = (from: number, to: number) => [0, 0.05, 0.12, 0.35, 0.65, 0.9, 1].map((share) => lerp(from, to, share))
  const { closed } = cabin
  const roofline = (z: number) => {
    const middle = (z1 + z2) / 2
    const bow = 0.035 * ((z - middle) / ((z2 - z1) / 2)) ** 2
    if (z < z1) return lerp(cabin.base, cabin.roof - 0.035, (z - z0) / (z1 - z0))
    if (z > z2) return lerp(cabin.base, cabin.roof - 0.035, (z3 - z) / (z3 - z2))
    return cabin.roof - bow
  }
  const cabinZs = sorted([
    ...border(z0, z1), ...border(z3, z2), ...Array.from({ length: 9 }, (_, k) => lerp(z1, z2, k / 8)), z1 + 0.05, z2 - 0.05,
    ...cabin.posts.flatMap((post) => [post - POST, post + POST]), ...(closed ?? []),
  ])
  const cabinRows = cabinZs.map((z) => {
    const top = roofline(z)
    const rise = top - cabin.base
    const full = clamp(rise / height, 0, 1)
    const round = Math.min(0.055, rise * 0.4)
    const upper = top - round
    const heights = [0, Math.min(0.035, rise * 0.2), Math.max(rise * 0.25, rise - round - FRAME * Math.min(1, rise * 4)), rise - round]
    const row = heights.map((h) => new Vector3(windowAt(cabin.base + h), cabin.base + h, z))
    const edge = row[3].x
    for (const share of [0.5, 1]) {
      const angle = (share * Math.PI) / 2
      row.push(new Vector3(edge - round * (1 - Math.cos(angle)), upper + round * Math.sin(angle), z))
    }
    const rim = edge - round
    const inner = rim - FRAME * 0.7
    for (const x of [inner, inner * 0.66, inner * 0.33, 0]) row.push(new Vector3(x, top + 0.03 * full * (1 - (x / rim) ** 2), z))
    // Windscreen and rear window are curved, seen from above.
    const push = lerp(-1, 1, smooth(z, z1 - 0.1, z2 + 0.1)) * cabin.bulge
    for (const point of row) point.z += push * (1 - (point.x / foot) ** 2)
    return row
  })
  const isPost = (z: number) => cabin.posts.some((post) => Math.abs(z - post) < POST)
  const roof = cabin.roofPaint ?? paint
  work.sheet(cabinRows, (i, j) => {
    const z = (cabinZs[i] + cabinZs[i + 1]) / 2
    const [isBack, isFront] = [z < z1, z > z2]
    if (j >= 6) {
      if (!isBack && !isFront) return roof
      if (isBack && cabin.closedBack) return paint
      const along = isFront ? (z3 - z) / (z3 - z2) : (z - z0) / (z1 - z0)
      return along < 0.05 || along > 0.94 ? CAP : GLASS
    }
    if (j === 0) return CAP
    if (j === 1) {
      if (closed && z > closed[0] && z < closed[1]) return paint
      if (isPost(z)) return CAP
      if (isFront && z > lerp(z2, z3, 0.6)) return CAP
      if (isBack && (cabin.closedBack || z < lerp(z1, z0, 0.6))) return paint
      if (Math.abs(z - z1) < 0.05 || (z < z2 && z2 - z < 0.02)) return paint
      return GLASS
    }
    return j >= 3 && !isBack && !isFront ? roof : paint
  }, { angle: 0.75 })

  /** Half the width at a height, with the round shoulder. */
  const outlineAt = (y: number, z: number) => {
    const waist = waistAt(z)
    const over = y - (waist - shoulder)
    if (over <= 0) return sideAt(y, z)
    if (over < shoulder) return sideAt(waist - shoulder, z) - shoulder + Math.sqrt(shoulder ** 2 - over ** 2)
    const rim = sideAt(waist - shoulder, z) - shoulder
    return over < shoulder + crown ? rim * Math.sqrt(1 - (over - shoulder) / crown) : 0
  }
  /** How far ahead (or back) the outside is at a place seen from the front. */
  const endAt = (x: number, y: number, sign: 1 | -1) => {
    const end = sign > 0 ? front : back
    const edge = outlineAt(y, end)
    if (x < edge) {
      const share = x / edge
      const i = BULGE.findIndex(([at], k) => k > 0 && share >= at)
      const [[s0, o0], [s1, o1]] = [BULGE[i - 1], BULGE[i]]
      return end + sign * lerp(o1, o0, (share - s1) / (s0 - s1))
    }
    let [near, far] = [0, 1.6]
    for (let i = 0; i < 22; i++) {
      const middle = (near + far) / 2
      if (outlineAt(y, end - sign * middle) >= x) far = middle
      else near = middle
    }
    return end - sign * far
  }

  return {
    sideAt, windowAt, topAt, bottomAt,
    patch(end, [x0, x1], [y0, y1], material, out = 0.006) {
      const sign = end === 'front' ? 1 : -1
      const rows = Array.from({ length: 15 }, (_, i) => Array.from({ length: 9 }, (_, j) => {
        const [x, y] = [lerp(x1, x0, i / 14), lerp(y0, y1, j / 8)]
        const at = (dx: number, dy: number) => endAt(Math.max(0, x + dx), y + dy, sign)
        // Away from the surface, and not only ahead.
        const slope = new Vector3(-(at(0.004, 0) - at(-0.004, 0)) / 0.008, -(at(0, 0.004) - at(0, -0.004)) / 0.008, 1 * sign)
        if (sign < 0) slope.set(slope.x * -1, slope.y * -1, -1)
        return new Vector3(x, y, at(0, 0)).addScaledVector(slope.normalize(), out)
      }))
      work.sheet(rows, () => material, { flip: sign < 0 })
    },
    seam(points, width = 0.011, material = DARK) {
      const dense: Corner[] = []
      points.slice(1).forEach(([z, y], i) => {
        const [fromZ, fromY] = points[i]
        const steps = Math.max(1, Math.ceil(Math.hypot(z - fromZ, y - fromY) / 0.06))
        for (let k = i === 0 ? 0 : 1; k <= steps; k++) dense.push([lerp(fromZ, z, k / steps), lerp(fromY, y, k / steps)])
      })
      const rows = dense.map(([z, y], i) => {
        const [beforeZ, beforeY] = dense[Math.max(0, i - 1)]
        const [afterZ, afterY] = dense[Math.min(dense.length - 1, i + 1)]
        const length = Math.hypot(afterZ - beforeZ, afterY - beforeY)
        const [acrossZ, acrossY] = [(-(afterY - beforeY) / length) * width * 0.5, ((afterZ - beforeZ) / length) * width * 0.5]
        return [1, -1].map((s) => new Vector3(sideAt(y + acrossY * s, z + acrossZ * s) + 0.0025, y + acrossY * s, z + acrossZ * s))
      })
      work.sheet(rows, () => material, { flip: true })
    },
  }
}
