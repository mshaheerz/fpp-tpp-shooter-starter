import { Group, Vector3 } from 'three'
import { lerp } from '../../common/math'
import type { VehicleKind } from '../kinds'
import {
  AMBER, BLACK, Bodywork, DARK, DARK_GLASS, LAMP, look, STEEL, TAIL, type Corner, type Look, type Point,
} from './Bodywork'
import type { WheelStyle } from './wheel'

const TRACK_STEEL = look(0x3c3a36, 'steel')
const CANVAS = look(0x5d5a42, 'cloth')
const PLANK = look(0x5a5138, 'matte')
const ROPE = look(0x8a7a58, 'cloth')

const lamp = (work: Bodywork, [x, y, z]: Point, radius: number, lens: Look = LAMP) => {
  work.rod(BLACK, [x, y, z - 0.09], [x, y, z + 0.02], radius * 0.8, radius * 1.15, 16)
  work.rod(lens, [x, y, z + 0.005], [x, y, z + 0.028], radius, radius * 0.9, 16)
}

/** A guard over a wheel: a bent plate from in front of it to behind it. */
function guard(work: Bodywork, material: Look, at: number, height: number, radius: number, inner: number, outer: number, [from, to]: [number, number]) {
  const rows = Array.from({ length: 11 }, (_, i) => {
    const angle = lerp(from, to, i / 10)
    const [z, y] = [at - Math.cos(angle) * radius, height + Math.sin(angle) * radius]
    const [z1, y1] = [at - Math.cos(angle) * (radius - 0.03), height + Math.sin(angle) * (radius - 0.03)]
    return [new Vector3(outer, y1, z1), new Vector3(outer, y, z), new Vector3(inner, y, z)]
  })
  work.sheet(rows, () => material, { angle: 0.4 })
  work.sheet(rows.map(([low]) => [low, new Vector3(inner, low.y, low.z)]), () => DARK, { flip: true })
}

/** A six-wheeled truck with a canvas roof over the back. */
export function makeTruck(work: Bodywork, { axles, wheelRadius: r }: VehicleKind, color: number): WheelStyle {
  const paint = look(color, 'matte')
  // Frame, axles and tanks.
  work.both((side) => {
    work.box(BLACK, [side * 0.42, 0.86, -0.1], [0.1, 0.2, 6.6])
    work.box(paint, [side * 0.86, 0.82, 0.1], [0.5, 0.42, 0.95], { cut: 0.05 })
    work.box(BLACK, [side * 0.86, 0.82, -0.1], [0.52, 0.44, 0.04])
    work.box(BLACK, [side * 0.86, 0.82, 0.32], [0.52, 0.44, 0.04])
  })
  for (const at of axles) {
    work.rod(BLACK, [-0.8, r, at], [0.8, r, at], 0.07, 0.07, 8)
    work.rod(BLACK, [-0.17, r, at], [0.17, r, at], 0.19, 0.19, 12)
  }
  // Bonnet, with a sloping front, and the guards beside it.
  work.prism(paint, [[1.55, 0.95], [3.22, 0.95], [3.26, 1.5], [3.12, 1.66], [1.55, 1.78]], 0.62, { cut: 0.04, lean: (y, z) => 0.1 * Math.max(0, (z - 1.6) / 1.7) + 0.06 * Math.max(0, y - 1.4) })
  guard(work, paint, axles[0], r + 0.08, r + 0.17, 0.5, 1.17, [-0.05, Math.PI * 0.92])
  work.box(DARK, [0, 0.95, axles[0]], [1.1, 0.5, 1.5])
  for (let i = 0; i < 9; i++) work.box(paint, [(i - 4) * 0.108, 1.24, 3.275], [0.05, 0.48, 0.03], { cut: 0.01 })
  work.box(DARK, [0, 1.24, 3.255], [0.98, 0.5, 0.02])
  work.both((side) => {
    for (let i = 0; i < 6; i++) work.box(DARK, [side * (0.6 - i * 0.004), 1.4, 1.85 + i * 0.11], [0.03, 0.2, 0.05])
    lamp(work, [side * 0.84, 1.28, 3.0], 0.11)
    work.box(BLACK, [side * 0.84, 1.13, 2.95], [0.05, 0.16, 0.05])
    work.box(AMBER, [side * 1.03, 1.2, 2.93], [0.08, 0.07, 0.05], { cut: 0.01 })
    // Steps, and hooks on the bumper.
    work.box(BLACK, [side * 0.99, 0.72, 1.18], [0.32, 0.04, 0.5])
    work.box(BLACK, [side * 0.99, 1.0, 1.18], [0.32, 0.04, 0.5])
    work.box(BLACK, [side * 0.45, 0.83, 3.43], [0.07, 0.13, 0.12], { cut: 0.02 })
  })
  work.box(paint, [0, 0.82, 3.34], [2.3, 0.25, 0.13], { cut: 0.03 })
  // Cab.
  const lean = (y: number) => 0.09 * Math.max(0, (y - 1.75) / 0.75)
  work.prism(paint, [[0.62, 1.02], [1.6, 1.02], [1.64, 1.75], [1.48, 2.46], [0.62, 2.5]], 1.06, { cut: 0.05, lean })
  work.both((side) => {
    const windowX = 1.06 - lean(2.1) + 0.003
    work.box(DARK_GLASS, [side * windowX, 2.09, 1.12], [0.012, 0.42, 0.62], { cut: 0.004, turn: [0, 0, side * 0.12] })
    // The door around it.
    for (const z of [0.76, 1.49]) work.box(DARK, [side * 1.061, 1.43, z], [0.006, 0.74, 0.012])
    work.box(DARK, [side * 1.061, 1.07, 1.125], [0.006, 0.012, 0.73])
    work.box(BLACK, [side * 1.075, 1.66, 0.86], [0.025, 0.03, 0.14], { cut: 0.008 })
    // The windscreen is in two halves.
    work.box(DARK_GLASS, [side * 0.47, 2.09, 1.575], [0.84, 0.46, 0.014], { cut: 0.004, turn: [-0.22, 0, 0] })
    work.rod(BLACK, [side * 0.5, 1.84, 1.65], [side * 0.3, 2.14, 1.6], 0.008, 0.006, 5)
    // Mirrors on long arms.
    work.pipe(BLACK, [[side * 1.05, 1.86, 1.5], [side * 1.27, 1.9, 1.6], [side * 1.27, 2.2, 1.6], [side * 1.0, 2.28, 1.5]], 0.012, 5)
    work.box(BLACK, [side * 1.27, 2.06, 1.59], [0.18, 0.3, 0.05], { cut: 0.015 })
    work.box(DARK_GLASS, [side * 1.27, 2.06, 1.564], [0.15, 0.26, 0.004])
  })
  work.box(BLACK, [0, 2.55, 1.1], [0.6, 0.08, 0.5], { cut: 0.03 })
  // Exhaust and spare wheel behind the cab.
  work.rod(STEEL, [-0.9, 0.95, 0.5], [-0.9, 2.62, 0.5], 0.055, 0.055, 10)
  work.rod(BLACK, [-0.9, 1.3, 0.5], [-0.9, 2.1, 0.5], 0.1, 0.1, 12)
  // Bed with boards on both sides.
  const [from, to, floor] = [-3.42, 0.34, 1.24]
  const length = to - from
  work.box(BLACK, [0, floor - 0.09, (from + to) / 2], [2.2, 0.14, length])
  work.both((side) => {
    for (let i = 0; i < 4; i++) work.box(i % 2 ? PLANK : paint, [side * 1.16, floor + 0.09 + i * 0.165, (from + to) / 2], [0.045, 0.15, length], { cut: 0.008 })
    for (let i = 0; i < 6; i++) work.box(paint, [side * 1.185, floor + 0.32, from + 0.08 + (i * (length - 0.16)) / 5], [0.04, 0.74, 0.08], { cut: 0.008 })
    work.box(BLACK, [side * 0.99, 0.78, -3.4], [0.42, 0.5, 0.02])
    work.box(TAIL, [side * 0.92, 1.1, from - 0.035], [0.2, 0.1, 0.03], { cut: 0.01 })
    work.box(AMBER, [side * 0.72, 1.1, from - 0.035], [0.12, 0.1, 0.03], { cut: 0.01 })
  })
  for (let i = 0; i < 4; i++) work.box(i % 2 ? PLANK : paint, [0, floor + 0.09 + i * 0.165, from], [2.28, 0.15, 0.045], { cut: 0.008 })
  work.box(PLANK, [0, floor + 0.34, to], [2.28, 0.66, 0.045])
  // Canvas over bows: it sags a little between them.
  const bows = 5
  const steps = bows * 4
  const canvas = Array.from({ length: steps + 1 }, (_, i) => {
    const z = lerp(from + 0.02, to - 0.02, i / steps)
    const sag = 0.035 * Math.sin((i / 4) * Math.PI) ** 2
    const outline: Corner[] = [[1.19, 1.76], [1.19, 1.95], [1.17, 2.35], [1.08, 2.62], [0.88, 2.77], [0.5, 2.85], [0, 2.88]]
    return outline.map(([x, y], j) => new Vector3(x - (j > 1 ? sag * 0.6 : 0), y - (j > 3 ? sag : 0), z))
  })
  work.sheet(canvas, () => CANVAS, { angle: 1 })
  // The back is open below a rolled flap, the front closed.
  const end = canvas[canvas.length - 1]
  work.sheet([end, end.map(({ y, z }) => new Vector3(0, Math.min(y, 2.4), z + 0.01))], () => CANVAS)
  work.sheet([canvas[0], end].map((row) => row.map(({ x, y, z }) => new Vector3(x - 0.012, y - 0.012, z))), () => DARK, { flip: true })
  work.rod(CANVAS, [-1.0, 2.6, from], [1.0, 2.6, from], 0.09, 0.09, 10)
  work.both((side) => work.box(ROPE, [side * 0.55, 2.6, from], [0.03, 0.2, 0.2]))
  for (const z of [axles[1], axles[2]]) guard(work, BLACK, z, r, r + 0.13, 0.76, 1.16, [Math.PI * 0.28, Math.PI * 0.72])
  // What it carries.
  for (const [x, z, h] of [[0.5, -0.4, 0.6], [-0.45, -0.7, 0.45], [0.42, -1.5, 0.45]]) work.box(look(0x4b4f35, 'matte'), [x, floor + h / 2, z], [0.8, h, 0.7], { cut: 0.02 })
  return { radius: r, width: 0.34, rim: 0.56, spokes: 8, color: paint, blocks: true, disc: true }
}

/** A tall car of flat armour plates. */
export function makeArmoured(work: Bodywork, { axles, wheelRadius: r }: VehicleKind, color: number): WheelStyle {
  const paint = look(color, 'matte')
  const shade = look(0x3b3a2e, 'matte')
  // The hull narrows downwards, to throw a blast aside.
  work.prism(paint, [[-2.55, 0.86], [-2.3, 0.62], [2.1, 0.62], [2.5, 0.86], [2.56, 1.2], [2.4, 1.46], [1.25, 1.56], [-2.55, 1.5]], 0.98,
    { cut: 0.03, lean: (y, z) => 0.42 * Math.max(0, (1.05 - y) / 0.43) + 0.16 * Math.max(0, (z - 1.6) / 1) })
  const lean = (y: number) => 0.2 * Math.max(0, (y - 1.5) / 0.78)
  work.prism(paint, [[-2.52, 1.46], [1.32, 1.5], [0.78, 2.24], [-2.3, 2.28]], 1.02, { cut: 0.03, lean })
  for (const at of axles) guard(work, paint, at, r + 0.03, r + 0.15, 0.55, 1.16, [Math.PI * 0.08, Math.PI * 0.92])
  work.both((side) => {
    const x = (y: number) => side * (1.02 - lean(y))
    const slant = side * 0.25
    /** A thick window in a frame that is bolted on. */
    const window = (z: number, w: number) => {
      work.box(shade, [x(1.89) + side * 0.012, 1.89, z], [0.05, 0.42, w + 0.14], { cut: 0.015, turn: [0, 0, slant] })
      work.box(DARK_GLASS, [x(1.89) + side * 0.034, 1.89, z], [0.02, 0.29, w], { cut: 0.006, turn: [0, 0, slant] })
    }
    window(0.35, 0.5)
    window(-0.65, 0.42)
    window(-1.6, 0.42)
    // Doors: a gap around, hinges and a handle.
    for (const z of [0.72, -0.14]) work.box(DARK, [x(1.75) + side * 0.002, 1.75, z], [0.01, 0.98, 0.016], { turn: [0, 0, slant] })
    for (const y of [1.62, 2.06]) work.box(shade, [x(y) + side * 0.02, y, 0.71], [0.05, 0.1, 0.09], { cut: 0.012, turn: [0, 0, slant] })
    work.box(BLACK, [x(1.6) + side * 0.03, 1.6, 0], [0.03, 0.035, 0.18], { cut: 0.008 })
    // Step, box and tools along the side.
    work.box(BLACK, [side * 1.02, 0.66, 0.1], [0.3, 0.05, 1.1], { cut: 0.012 })
    work.box(paint, [side * 0.98, 0.96, 0.1], [0.34, 0.36, 1.45], { cut: 0.03 })
    work.box(shade, [side * 1.155, 0.96, 0.1], [0.012, 0.03, 0.12])
    // The windscreen is in two panes.
    work.box(shade, [side * 0.44, 1.88, 1.06], [0.82, 0.62, 0.05], { cut: 0.015, turn: [-0.63, 0, 0] })
    work.box(DARK_GLASS, [side * 0.44, 1.89, 1.078], [0.68, 0.46, 0.04], { cut: 0.01, turn: [-0.63, 0, 0] })
    lamp(work, [side * 0.7, 1.13, 2.56], 0.1)
    work.pipe(BLACK, [[side * 0.56, 1.0, 2.58], [side * 0.56, 1.28, 2.67], [side * 0.84, 1.28, 2.67], [side * 0.84, 1.0, 2.58]], 0.013, 5)
    work.box(AMBER, [side * 0.92, 1.33, 2.36], [0.1, 0.06, 0.06], { cut: 0.01 })
    work.box(TAIL, [side * 0.84, 1.2, -2.57], [0.13, 0.08, 0.03], { cut: 0.008 })
    work.box(AMBER, [side * 0.84, 1.3, -2.57], [0.13, 0.06, 0.03], { cut: 0.008 })
    // Tubes for smoke.
    for (let i = 0; i < 3; i++) work.rod(BLACK, [side * (0.6 + i * 0.09), 2.28, 0.5], [side * (0.64 + i * 0.1), 2.43, 0.62], 0.035, 0.035, 8)
    work.rod(BLACK, [side * 0.72, 2.24, -2.1], [side * 0.76, 3.3, -2.22], 0.009, 0.004, 4)
    work.box(BLACK, [side * 0.52, 0.68, 2.5], [0.08, 0.13, 0.13], { cut: 0.02 })
  })
  // Grille, bumper with a winch, and slats in the bonnet.
  work.box(DARK, [0, 1.12, 2.545], [0.92, 0.3, 0.05])
  for (let i = 0; i < 6; i++) work.box(paint, [0, 0.99 + i * 0.052, 2.58], [0.94, 0.022, 0.05], { turn: [0.5, 0, 0] })
  work.box(BLACK, [0, 0.76, 2.58], [1.9, 0.22, 0.17], { cut: 0.035 })
  work.rod(STEEL, [-0.2, 0.78, 2.69], [0.2, 0.78, 2.69], 0.06, 0.06, 10)
  for (let i = 0; i < 5; i++) work.box(DARK, [0, 1.535 - i * 0.012, 1.6 + i * 0.12], [0.9, 0.02, 0.05], { turn: [0.08, 0, 0] })
  // Hatch with a shield on the roof, and the spare wheel on the back.
  work.rod(shade, [0, 2.26, -0.55], [0, 2.34, -0.55], 0.46, 0.42, 20)
  work.rod(paint, [0, 2.33, -0.55], [0, 2.37, -0.55], 0.36, 0.34, 20)
  work.rod(look(0x1a1a1b, 'rubber'), [0.25, 1.62, -2.54], [0.25, 1.62, -2.82], 0.46, 0.46, 24)
  work.rod(shade, [0.25, 1.62, -2.81], [0.25, 1.62, -2.835], 0.26, 0.22, 16)
  work.box(shade, [-0.55, 1.55, -2.58], [0.5, 1.1, 0.05], { cut: 0.015 })
  work.box(BLACK, [0, 0.72, -2.55], [1.9, 0.18, 0.16], { cut: 0.03 })
  // A roll of canvas and cans on the roof.
  work.rod(CANVAS, [-0.7, 2.37, -1.95], [0.7, 2.37, -1.95], 0.12, 0.12, 12)
  for (const x of [-0.4, 0.4]) work.rod(ROPE, [x - 0.02, 2.37, -1.95], [x + 0.02, 2.37, -1.95], 0.126, 0.126, 12)
  for (const x of [-0.6, 0.62]) work.box(look(0x4b5233, 'matte'), [x, 2.42, -1.45], [0.18, 0.3, 0.38], { cut: 0.03 })
  return { radius: r, width: 0.36, rim: 0.58, spokes: 8, color: shade, blocks: true, disc: true }
}

// ── The tank ──────────────────────────────────────────────────────────────

/** The run of a track seen from the side: the wheels at its ends. */
export const TRACK = {
  middle: 1.3, width: 0.44, links: 74,
  sprocket: { z: -2.52, y: 0.82, radius: 0.33 }, idler: { z: 2.48, y: 0.8, radius: 0.31 }, top: 1.1,
}

const PAINT = look(0xffffff, 'matte')
const SHADED = look(0xb4b4b0, 'matte')

export interface TankParts {
  hull: Group
  turret: Group
  barrel: Group
  roadWheel: Group
  sprocket: Group
  idler: Group
  /** One link of the track; it lies flat, and its outer side is down. */
  link: Group
}

export function makeTank({ wheelRadius: r, cannon }: VehicleKind): TankParts {
  const { turret: [ring], hinge, muzzle, gun } = cannon!
  return {
    hull: makeHull(), turret: makeTurret(ring), barrel: makeBarrel(ring + hinge[0], muzzle, gun),
    roadWheel: roadWheel(r), sprocket: sprocket(), idler: roadWheel(TRACK.idler.radius), link: link(),
  }
}

function makeHull(): Group {
  const work = new Bodywork({ camo: true, mud: 0.75 })
  // Lower hull between the tracks, and the upper one that reaches over them.
  work.prism(PAINT, [[-2.72, 0.62], [-2.4, 0.44], [2.15, 0.44], [2.86, 0.92], [2.7, 1.12], [-2.8, 1.12]], 1.05, { cut: 0.02 })
  work.prism(PAINT, [[-2.88, 1.1], [-2.82, 1.36], [-1.2, 1.42], [1.15, 1.42], [2.8, 1.13], [2.88, 1.02], [2.7, 1.0], [-2.7, 1.04]], 1.6, { cut: 0.025, lean: (y) => 0.1 * Math.max(0, (y - 1.12) / 0.3) })
  work.both((side) => {
    // Skirts of separate plates, with bolts.
    for (let i = 0; i < 6; i++) {
      const z = -2.0 + i * 0.82
      const low = i === 0 || i === 5 ? 0.74 : 0.64
      work.box(i % 2 ? PAINT : SHADED, [side * 1.625, (low + 1.13) / 2, z], [0.045, 1.13 - low, 0.79], { cut: 0.012 })
      for (const dz of [-0.28, 0.28]) work.rod(STEEL, [side * 1.64, 1.05, z + dz], [side * 1.66, 1.05, z + dz], 0.022, 0.022, 6)
    }
    // Flaps before and behind the tracks.
    work.box(BLACK, [side * 1.32, 0.96, 2.84], [0.5, 0.26, 0.03], { turn: [0.2, 0, 0] })
    work.box(BLACK, [side * 1.32, 0.9, -2.9], [0.5, 0.4, 0.03], { turn: [-0.1, 0, 0] })
    // Lamps behind bars.
    lamp(work, [side * 0.92, 1.25, 2.56], 0.085)
    work.pipe(BLACK, [[side * 0.78, 1.12, 2.62], [side * 0.8, 1.38, 2.64], [side * 1.04, 1.38, 2.64], [side * 1.06, 1.12, 2.62]], 0.014, 5)
    work.box(TAIL, [side * 1.4, 1.25, -2.88], [0.16, 0.07, 0.03], { cut: 0.008 })
    // Hooks and shackles.
    for (const [z, y] of [[2.86, 0.8], [-2.82, 0.8]]) work.box(BLACK, [side * 0.72, y, z], [0.09, 0.17, 0.14], { cut: 0.025 })
    // Boxes, a shovel and a bar on the guards.
    work.box(PAINT, [side * 1.32, 1.5, -1.95], [0.42, 0.2, 1.1], { cut: 0.025 })
    work.box(STEEL, [side * 1.535, 1.5, -1.7], [0.012, 0.06, 0.05])
    work.box(STEEL, [side * 1.535, 1.5, -2.2], [0.012, 0.06, 0.05])
  })
  work.rod(look(0x6d5636, 'matte'), [1.32, 1.46, -0.9], [1.32, 1.44, 0.5], 0.022, 0.022, 7)
  work.box(STEEL, [1.32, 1.44, 0.66], [0.2, 0.018, 0.34], { cut: 0.006 })
  work.rod(STEEL, [-1.36, 1.46, -1.0], [-1.36, 1.43, 0.8], 0.02, 0.02, 6)
  // A steel rope along the side.
  work.pipe(TRACK_STEEL, [[-1.1, 1.46, 1.05], [-1.22, 1.46, 0.2], [-1.2, 1.46, -1.1]], 0.024, 6)
  // Spare links on the front plate, which leans back.
  for (let i = -2; i <= 2; i++) work.box(TRACK_STEEL, [i * 0.2, 1.31, 1.98], [0.17, 0.06, 0.32], { cut: 0.015, turn: [0.175, 0, 0] })
  work.box(BLACK, [0, 1.345, 1.83], [1.1, 0.025, 0.05], { turn: [0.175, 0, 0] })
  // The driver's hatch with its three mirrors.
  work.rod(SHADED, [0.62, 1.4, 1.12], [0.62, 1.455, 1.13], 0.27, 0.25, 18)
  for (const x of [0.44, 0.62, 0.8]) {
    work.box(BLACK, [x, 1.45, 1.42], [0.14, 0.09, 0.08], { cut: 0.015 })
    work.box(DARK_GLASS, [x, 1.46, 1.463], [0.11, 0.05, 0.006])
  }
  // Slats over the engine, and the exhausts.
  for (const x of [-0.56, 0.56]) {
    work.box(DARK, [x, 1.4, -2.15], [0.9, 0.04, 1.05])
    for (let i = 0; i < 9; i++) work.box(SHADED, [x, 1.425, -2.62 + i * 0.118], [0.9, 0.02, 0.06], { turn: [0.5, 0, 0] })
  }
  work.box(DARK, [0, 1.13, -2.87], [1.3, 0.28, 0.04])
  for (let i = 0; i < 5; i++) work.box(SHADED, [0, 1.02 + i * 0.055, -2.895], [1.34, 0.02, 0.05], { turn: [-0.6, 0, 0] })
  work.both((side) => {
    work.rod(BLACK, [side * 0.88, 1.18, -2.8], [side * 0.88, 1.18, -3.02], 0.075, 0.08, 12)
    work.rod(DARK, [side * 0.88, 1.18, -3.015], [side * 0.88, 1.18, -3.024], 0.062, 0.062, 12)
  })
  // The ring that the turret turns on.
  work.rod(BLACK, [0, 1.38, 0], [0, 1.46, 0], 1.02, 1.0, 32)
  return work.build()
}

function makeTurret(height: number): Group {
  const work = new Bodywork({ camo: true, mud: 0, height })
  // Outlines seen from above, left side first: low, at the widest place, and the roof.
  const outline = (corners: Corner[]): Corner[] => [...corners, ...[...corners].reverse().map(([x, z]): Corner => [-x, z])]
  const low = outline([[0.5, 1.12], [1.02, 0.55], [1.08, -0.5], [0.86, -1.18]])
  const wide = outline([[0.52, 1.3], [1.22, 0.55], [1.25, -0.62], [0.98, -1.42]])
  const roof = outline([[0.44, 0.92], [0.94, 0.34], [0.96, -0.62], [0.8, -1.32]])
  work.frustum(PAINT, low, 0.02, wide, 0.2)
  work.frustum(PAINT, wide, 0.2, roof, 0.68)
  work.both((side) => {
    // Blocks of extra armour on the slanting cheeks.
    for (let i = 0; i < 3; i++) {
      const share = 0.2 + i * 0.3
      const at = (s: number, y: number): Point => {
        const t = (y - 0.2) / 0.48
        const low = [lerp(0.52, 1.22, s), lerp(1.3, 0.55, s)]
        const high = [lerp(0.44, 0.94, s), lerp(0.92, 0.34, s)]
        return [lerp(low[0], high[0], t), y, lerp(low[1], high[1], t)]
      }
      const [x, y, z] = at(share, 0.42)
      work.box(i % 2 ? SHADED : PAINT, [side * (x + 0.03), y, z + 0.045], [0.25, 0.42, 0.08], { cut: 0.018, turn: [-0.62, side * 0.79, 0] })
    }
    // Tubes for smoke.
    for (let i = 0; i < 4; i++) {
      const z = 0.12 - i * 0.13
      work.rod(BLACK, [side * 1.1, 0.42, z], [side * 1.32, 0.56, z + 0.14], 0.045, 0.045, 8)
      work.rod(DARK, [side * 1.318, 0.559, z + 0.139], [side * 1.324, 0.563, z + 0.143], 0.036, 0.036, 8)
    }
    work.box(SHADED, [side * 1.13, 0.4, -0.08], [0.1, 0.1, 0.6], { cut: 0.02 })
    // The rack around the back.
    for (const y of [0.24, 0.42, 0.6]) work.pipe(BLACK, [[side * 1.1, y, -0.75], [side * 1.2, y, -1.0], [side * 1.05, y, -1.78], [0, y, -1.86]], 0.014, 5)
    for (const [x, z] of [[1.2, -1.0], [1.12, -1.4], [1.05, -1.78], [0.4, -1.83]]) work.rod(BLACK, [side * x, 0.22, z], [side * x, 0.62, z], 0.014, 0.014, 5)
    work.rod(BLACK, [side * 0.78, 0.66, -1.2], [side * 0.86, 2.2, -1.36], 0.012, 0.004, 5)
    work.rod(BLACK, [side * 0.78, 0.66, -1.2], [side * 0.785, 0.78, -1.21], 0.035, 0.03, 8)
  })
  // What is in the rack.
  work.rod(CANVAS, [-0.85, 0.4, -1.62], [0.1, 0.4, -1.64], 0.15, 0.15, 12)
  work.rod(ROPE, [-0.5, 0.4, -1.628], [-0.46, 0.4, -1.629], 0.156, 0.156, 12)
  work.box(look(0x55573d, 'matte'), [0.55, 0.42, -1.58], [0.55, 0.32, 0.34], { cut: 0.03 })
  // The commander's cupola with mirrors all around, and a second hatch.
  work.rod(SHADED, [-0.42, 0.66, -0.35], [-0.42, 0.8, -0.35], 0.34, 0.31, 22)
  work.rod(PAINT, [-0.42, 0.8, -0.35], [-0.42, 0.84, -0.35], 0.25, 0.23, 20)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    const at = (radius: number, y: number): Point => [-0.42 + Math.sin(angle) * radius, y, -0.35 + Math.cos(angle) * radius]
    work.box(BLACK, at(0.3, 0.8), [0.13, 0.09, 0.07], { cut: 0.012, turn: [0, angle, 0] })
    work.box(DARK_GLASS, at(0.337, 0.806), [0.1, 0.05, 0.006], { turn: [0, angle, 0] })
  }
  work.rod(SHADED, [0.44, 0.67, -0.4], [0.44, 0.73, -0.4], 0.28, 0.26, 20)
  work.box(STEEL, [0.44, 0.745, -0.32], [0.16, 0.03, 0.03], { cut: 0.008 })
  // The gunner's sight.
  work.box(PAINT, [0.5, 0.78, 0.38], [0.3, 0.24, 0.34], { cut: 0.03 })
  work.box(DARK_GLASS, [0.5, 0.79, 0.553], [0.2, 0.13, 0.008])
  // Wind meter.
  work.rod(BLACK, [0.1, 0.67, -1.15], [0.1, 0.98, -1.15], 0.014, 0.012, 6)
  work.rod(STEEL, [0.1, 0.98, -1.15], [0.1, 1.06, -1.15], 0.03, 0.03, 8)
  return work.build()
}

/** The gun with its shield, from the hinge ahead. */
function makeBarrel(height: number, muzzle: number, gun: Point): Group {
  const work = new Bodywork({ camo: true, mud: 0, height })
  work.prism(PAINT, [[-0.2, -0.28], [0.18, -0.24], [0.34, -0.1], [0.34, 0.12], [0.16, 0.27], [-0.2, 0.28]], 0.46, { cut: 0.03, lean: (_, z) => 0.1 * Math.max(0, z) })
  work.rod(SHADED, [0, 0, 0.3], [0, 0, 0.62], 0.17, 0.125, 18)
  // The tube, in a sleeve with rings, and thicker where it draws off the smoke.
  const parts: Array<[from: number, to: number, start: number, end: number, material: Look]> = [
    [0.6, 1.5, 0.098, 0.092, PAINT], [1.5, 1.53, 0.102, 0.102, BLACK], [1.53, 1.62, 0.092, 0.13, PAINT], [1.62, 2.1, 0.13, 0.13, SHADED],
    [2.1, 2.19, 0.13, 0.086, PAINT], [2.19, 2.95, 0.086, 0.08, PAINT], [2.95, 2.98, 0.09, 0.09, BLACK], [2.98, muzzle - 0.16, 0.08, 0.074, PAINT],
    [muzzle - 0.16, muzzle, 0.09, 0.09, TRACK_STEEL],
  ]
  for (const [from, to, start, end, material] of parts) work.rod(material, [0, 0, from], [0, 0, to], start, end, 18)
  work.rod(DARK, [0, 0, muzzle - 0.01], [0, 0, muzzle + 0.002], 0.06, 0.06, 16)
  work.box(BLACK, [0, 0.1, muzzle - 0.08], [0.04, 0.05, 0.08], { cut: 0.008 })
  // The machine gun beside it.
  const [x, y, z] = gun
  work.rod(TRACK_STEEL, [x, y, 0.25], [x, y, z - 0.03], 0.03, 0.026, 10)
  work.rod(BLACK, [x, y, z - 0.05], [x, y, z], 0.034, 0.034, 10)
  return work.build()
}

function roadWheel(radius: number): Group {
  const work = new Bodywork({ mud: 0.8, height: radius })
  const steel = look(0x565a42, 'matte')
  for (const x of [-0.115, 0.115]) {
    work.turned(look(0x1c1c1d, 'rubber'), [[radius - 0.07, -0.075], [radius - 0.008, -0.075], [radius, -0.06], [radius, 0.06], [radius - 0.008, 0.075], [radius - 0.07, 0.075]], [x, 0, 0], 24)
    work.turned(steel, [[radius - 0.07, 0.06], [radius - 0.1, 0.02], [radius * 0.5, 0.045], [radius * 0.38, 0.09], [0, 0.09]], [x, 0, 0], 20)
    work.turned(steel, [[0, -0.05], [radius * 0.5, -0.045], [radius - 0.07, -0.06]], [x, 0, 0], 16)
  }
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2
    const [y, z] = [Math.cos(angle) * radius * 0.55, Math.sin(angle) * radius * 0.55]
    work.rod(DARK, [0.14, y, z], [0.166, y, z], radius * 0.09, radius * 0.09, 8)
  }
  work.rod(TRACK_STEEL, [0.19, 0, 0], [0.235, 0, 0], radius * 0.26, radius * 0.22, 12)
  return work.build()
}

function sprocket(): Group {
  const work = new Bodywork({ mud: 0.6, height: TRACK.sprocket.y })
  const { radius } = TRACK.sprocket
  const steel = look(0x4b4d40, 'steel')
  for (const x of [-0.13, 0.13]) {
    work.rod(steel, [x - 0.02, 0, 0], [x + 0.02, 0, 0], radius - 0.05, radius - 0.05, 24)
    for (let i = 0; i < 13; i++) {
      const angle = (i / 13) * Math.PI * 2
      work.box(TRACK_STEEL, [x, Math.cos(angle) * (radius - 0.02), Math.sin(angle) * (radius - 0.02)], [0.036, 0.09, 0.06], { cut: 0.012, turn: [angle, 0, 0] })
    }
  }
  work.rod(steel, [-0.13, 0, 0], [0.2, 0, 0], radius * 0.45, radius * 0.4, 18)
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2
    work.rod(STEEL, [0.14, Math.cos(angle) * radius * 0.62, Math.sin(angle) * radius * 0.62], [0.17, Math.cos(angle) * radius * 0.62, Math.sin(angle) * radius * 0.62], 0.02, 0.02, 6)
  }
  return work.build()
}

function link(): Group {
  const work = new Bodywork({ mud: 1, height: 0 })
  const { width } = TRACK
  work.box(TRACK_STEEL, [0, 0, 0], [width, 0.04, 0.135], { cut: 0.01 })
  for (const x of [-0.115, 0.115]) work.box(look(0x222223, 'rubber'), [x, -0.028, 0], [0.17, 0.03, 0.09], { cut: 0.01 })
  // The tooth that runs between the wheels.
  work.box(TRACK_STEEL, [0, 0.05, 0], [0.045, 0.08, 0.06], { cut: 0.012 })
  work.rod(TRACK_STEEL, [-width / 2 - 0.012, 0, 0.07], [width / 2 + 0.012, 0, 0.07], 0.016, 0.016, 6)
  return work.build()
}
