import { Vector3 } from 'three'
import { lerp } from '../../common/math'
import type { VehicleKind } from '../kinds'
import { AMBER, BLACK, type Bodywork, CHROME, DARK, DARK_GLASS, LAMP, look, STEEL, TAIL, type Corner, type Look, type Point } from './Bodywork'
import { carBody, type CarShape, type CarSurface } from './carBody'
import { wheel, type WheelStyle } from './wheel'

const SEAT = look(0x2c2a28, 'cloth')
const PLATE = look(0xd9d9d2, 'matte')
const ALLOY = look(0xa9adb0, 'steel')
const GUNMETAL = look(0x3b3e41, 'steel')
const STEEL_WHITE = look(0xc9c8c0, 'matte')

/** The front ends at `front`, so parts there are given by how far they stand out. */
interface Ends { front: number; back: number }

// ── Parts that several cars have ──────────────────────────────────────────

function inside(work: Bodywork, rows: number[], floor: number, dash: number, half: number, top = 0.68) {
  // A low roof leaves less room for the heads.
  for (const z of rows) {
    work.both((side) => {
      work.box(SEAT, [side * half * 0.45, floor + top - 0.46, z - 0.24], [half * 0.62, 0.6, 0.14], { cut: 0.04, turn: [-0.2, 0, 0] })
      work.box(SEAT, [side * half * 0.45, floor + top - 0.08, z - 0.31], [half * 0.32, 0.17, 0.09], { cut: 0.03, turn: [-0.15, 0, 0] })
    })
  }
  work.box(SEAT, [0, floor + 0.13, dash], [half * 1.9, 0.2, 0.34], { cut: 0.05 })
  const wheelAt: Point = [half * 0.45, floor + 0.25, dash - 0.3]
  const rim = Array.from({ length: 13 }, (_, i): Point => {
    const angle = (i / 12) * Math.PI * 2
    return [wheelAt[0] + Math.cos(angle) * 0.17, wheelAt[1] + Math.sin(angle) * 0.16, wheelAt[2] - Math.sin(angle) * 0.06]
  })
  work.pipe(BLACK, rim, 0.013, 5)
  work.box(BLACK, wheelAt, [0.3, 0.05, 0.03])
}

function mirrors(work: Bodywork, material: Look, body: CarSurface, y: number, z: number, size = 1) {
  work.both((side) => {
    const x = body.windowAt(y)
    work.box(BLACK, [side * (x + 0.06), y - 0.02, z], [0.16, 0.035, 0.06])
    work.box(material, [side * (x + 0.19), y + 0.05, z], [0.2 * size, 0.14 * size, 0.1], { cut: 0.03, turn: [0, side * -0.12, 0] })
    work.box(DARK_GLASS, [side * (x + 0.19), y + 0.05, z - 0.052], [0.16 * size, 0.1 * size, 0.004], { turn: [0, side * -0.12, 0] })
  })
}

/** Handles, and the gaps around a door between two places along the car. */
function door(work: Bodywork, body: CarSurface, from: number, to: number, low: number, high: number, handle: 'back' | 'none' = 'back') {
  const corner = 0.07
  body.seam([[to, high], [to, low + corner], [to - corner, low], [from + corner, low], [from, low + corner], [from, high]])
  if (handle === 'none') return
  const [y, z] = [high - 0.13, from + 0.15]
  work.both((side) => {
    work.box(BLACK, [side * (body.sideAt(y, z) + 0.001), y, z], [0.008, 0.05, 0.17])
    work.box(CHROME, [side * (body.sideAt(y, z) + 0.022), y + 0.004, z], [0.016, 0.022, 0.16], { cut: 0.006 })
  })
}

function plates(work: Bodywork, { front, back }: Ends, y: number, rearY = y) {
  work.box(PLATE, [0, y, front + 0.045], [0.46, 0.11, 0.012])
  work.box(PLATE, [0, rearY, back - 0.045], [0.46, 0.11, 0.012])
}

function wipers(work: Bodywork, y: number, z: number, reach: number) {
  for (const x of [0.42, -0.1]) work.rod(BLACK, [x, y, z], [x - reach, y + 0.05, z - 0.07], 0.008, 0.006, 5)
}

/** Bars across an opening in the front. */
function grille(work: Bodywork, z: number, y: number, width: number, height: number, bars: number, bar: Look = BLACK, upright = false) {
  work.box(DARK, [0, y, z], [width, height, 0.03])
  for (let i = 0; i < bars; i++) {
    const share = (i + 0.5) / bars - 0.5
    if (upright) work.box(bar, [share * width, y, z + 0.018], [0.018, height, 0.025])
    else work.box(bar, [0, y + share * height, z + 0.018], [width, 0.014, 0.025])
  }
}

function roundLamp(work: Bodywork, [x, y, z]: Point, radius: number, ring: Look = CHROME, lens: Look = LAMP) {
  work.rod(ring, [x, y, z - 0.05], [x, y, z + 0.022], radius * 1.16, radius * 1.1, 20)
  work.rod(lens, [x, y, z], [x, y, z + 0.03], radius, radius * 0.86, 20)
}

/** A flat lip under the front that follows its corners. */
function splitter(work: Bodywork, material: Look, front: number, y: number, half: number, out: number) {
  const side: Corner[] = [[half, front - 0.5], [half * 0.97, front - 0.2], [half * 0.82, front + out * 0.4], [half * 0.5, front + out]]
  const outline = [...side, ...[...side].reverse().map(([x, z]): Corner => [-x, z])]
  work.frustum(material, outline, y, outline, y + 0.022)
}

function exhaust(work: Bodywork, x: number, y: number, back: number, radius = 0.035) {
  work.rod(CHROME, [x, y, back + 0.25], [x, y, back - 0.06], radius, radius * 1.08, 12)
  work.rod(DARK, [x, y, back - 0.055], [x, y, back - 0.0615], radius * 0.8, radius * 0.8, 12)
}

// ── The cars ──────────────────────────────────────────────────────────────

export interface CarModel {
  style: WheelStyle
}
type Maker = (work: Bodywork, kind: VehicleKind, paint: Look) => CarModel

const suv: Maker = (work, { axles, wheelRadius }, paint) => {
  const [front, back] = [2.3, -2.25]
  const shape: CarShape = {
    paint, half: 0.93, crown: 0.025, shoulder: 0.06, tuck: 0.05,
    line: [[back, 1.1], [back + 0.05, 1.16], [0.8, 1.17], [1.05, 1.17], [2.0, 1.1], [front - 0.06, 1.06], [front, 1]],
    sill: [[back, 0.52], [-1.9, 0.42], [1.9, 0.42], [front, 0.52]],
    nose: { narrow: 0.06, length: 0.9 }, tail: { narrow: 0.03, length: 0.6 },
    wheels: { at: [...axles], radius: wheelRadius + 0.09, height: wheelRadius, flare: 0.045 },
    cabin: {
      z: [back + 0.03, back + 0.12, 0.62, 1.02], base: 1.14, roof: 1.9, inset: 0.085, lean: 0.1, bulge: 0.05, posts: [-1.35, -0.33],
      roofPaint: look(0xd6d3c8, 'paint'),
    },
  }
  const body = carBody(work, shape)
  inside(work, [0.25, -0.75], 1.0, 0.75, 0.7)
  // Black arches, as on a car for rough roads.
  for (const at of axles) {
    const arc = Array.from({ length: 15 }, (_, i) => {
      const angle = lerp(-0.12, Math.PI + 0.12, i / 14)
      const place = (radius: number, out: number) => {
        const [z, y] = [at - Math.cos(angle) * radius, wheelRadius + Math.sin(angle) * radius]
        return new Vector3(body.sideAt(Math.max(y, 0.42), z) + out, y, z)
      }
      return [place(wheelRadius + 0.085, 0), place(wheelRadius + 0.085, 0.03), place(wheelRadius + 0.15, 0.028), place(wheelRadius + 0.16, 0)]
    })
    work.sheet(arc, () => BLACK, { angle: 0.4 })
  }
  door(work, body, -0.33, 0.78, 0.5, 1.09)
  door(work, body, -1.33, -0.35, 0.5, 1.09)
  mirrors(work, BLACK, body, 1.22, 0.72, 1.1)
  // Bonnet, with the gap around it.
  work.box(paint, [0, 1.178, 1.62], [1.16, 0.03, 0.86], { cut: 0.012, turn: [0.075, 0, 0] })
  work.both((side) => work.box(BLACK, [side * 0.62, 1.186, 1.4], [0.1, 0.02, 0.22], { cut: 0.006, turn: [0.07, 0, 0] }))
  grille(work, front + 0.03, 0.88, 1.02, 0.2, 5, GUNMETAL)
  work.both((side) => {
    roundLamp(work, [side * 0.665, 0.89, front + 0.03], 0.098)
    work.box(AMBER, [side * 0.665, 0.735, front + 0.03], [0.12, 0.05, 0.02], { cut: 0.006 })
    work.box(TAIL, [side * 0.76, 0.98, back - 0.03], [0.1, 0.17, 0.03], { cut: 0.008 })
    work.box(AMBER, [side * 0.76, 0.84, back - 0.03], [0.1, 0.08, 0.03], { cut: 0.008 })
    // Steps under the doors.
    work.pipe(BLACK, [[side * 0.86, 0.4, 0.86], [side * 0.95, 0.35, 0.78], [side * 0.95, 0.35, -0.75], [side * 0.86, 0.4, -0.83]], 0.028)
  })
  // Bumper with a winch and a bar.
  work.box(BLACK, [0, 0.61, front + 0.09], [1.78, 0.19, 0.2], { cut: 0.03 })
  work.box(GUNMETAL, [0, 0.74, front + 0.09], [0.42, 0.09, 0.14], { cut: 0.02 })
  work.pipe(BLACK, [[-0.5, 0.66, front + 0.14], [-0.46, 0.99, front + 0.16], [0.46, 0.99, front + 0.16], [0.5, 0.66, front + 0.14]], 0.025)
  work.box(BLACK, [0, 0.6, back - 0.08], [1.74, 0.17, 0.18], { cut: 0.03 })
  work.box(PLATE, [0, 0.6, front + 0.196], [0.46, 0.11, 0.01])
  work.box(PLATE, [-0.5, 0.78, back - 0.045], [0.4, 0.11, 0.012])
  // Rack on the roof with a box and a can on it.
  const rack = 2.0
  work.both((side) => {
    work.pipe(BLACK, [[side * 0.7, rack, -1.95], [side * 0.7, rack, 0.45]], 0.018, 6)
    for (const z of [-1.8, -0.75, 0.3]) work.rod(BLACK, [side * 0.7, rack, z], [side * 0.72, 1.88, z], 0.014, 0.014, 5)
  })
  for (let z = -1.95; z < 0.5; z += 0.3) work.rod(BLACK, [-0.7, rack, z], [0.7, rack, z], 0.012, 0.012, 5)
  work.box(look(0x4a4b3a, 'plastic'), [0.2, rack + 0.13, -1.35], [0.75, 0.24, 0.55], { cut: 0.025 })
  work.box(look(0x4b5233, 'matte'), [-0.42, rack + 0.13, -1.3], [0.18, 0.24, 0.36], { cut: 0.03 })
  work.both((side) => { for (const x of [0.16, 0.44]) roundLamp(work, [side * x, rack + 0.05, 0.47], 0.06, BLACK) })
  // Snorkel, and the spare wheel on the back.
  work.pipe(BLACK, [[-0.95, 1.1, 1.25], [-0.93, 1.25, 1.05], [-0.83, 1.9, 0.64]], 0.032)
  work.box(BLACK, [-0.83, 1.95, 0.67], [0.08, 0.13, 0.1], { cut: 0.015 })
  work.rod(look(0x1b1b1c, 'rubber'), [0.12, 1.08, back - 0.05], [0.12, 1.08, back - 0.27], 0.38, 0.38, 28)
  work.rod(STEEL_WHITE, [0.12, 1.08, back - 0.26], [0.12, 1.08, back - 0.278], 0.24, 0.2, 24)
  work.rod(DARK, [0.12, 1.08, back - 0.27], [0.12, 1.08, back - 0.284], 0.07, 0.07, 12)
  exhaust(work, -0.6, 0.42, back - 0.02)
  wipers(work, 1.2, 1.03, 0.42)
  return { style: { radius: wheelRadius, width: 0.27, rim: 0.56, spokes: 8, color: STEEL_WHITE, blocks: true, disc: true } }
}

const pickup: Maker = (work, { axles, wheelRadius }, paint) => {
  const [front, back] = [2.62, -2.62]
  const body = carBody(work, {
    paint, half: 0.95, crown: 0.03, shoulder: 0.07, tuck: 0.06,
    line: [[back, 1.1], [back + 0.05, 1.13], [0.8, 1.14], [1.2, 1.14], [2.2, 1.09], [front - 0.08, 1.02], [front, 0.93]],
    sill: [[back, 0.52], [-2.1, 0.42], [2.1, 0.42], [front, 0.5]],
    nose: { narrow: 0.09, length: 1.1 }, tail: { narrow: 0.02, length: 0.5 },
    wheels: { at: [...axles], radius: wheelRadius + 0.085, height: wheelRadius, flare: 0.05 },
    bed: { from: back + 0.09, to: -0.83, floor: 0.72 },
    cabin: { z: [-0.8, -0.66, 0.55, 1.2], base: 1.11, roof: 1.84, inset: 0.09, lean: 0.12, bulge: 0.07, posts: [-0.12] },
  })
  inside(work, [0.4, -0.25], 0.98, 0.92, 0.7)
  door(work, body, -0.1, 0.98, 0.5, 1.06)
  door(work, body, -0.74, -0.12, 0.5, 1.06)
  mirrors(work, BLACK, body, 1.2, 0.86, 1.1)
  grille(work, front + 0.025, 0.8, 0.98, 0.25, 4, CHROME)
  work.both((side) => {
    work.box(TAIL, [side * 0.8, 0.93, back - 0.025], [0.13, 0.27, 0.04], { cut: 0.012 })
    work.box(LAMP, [side * 0.8, 0.88, back - 0.047], [0.1, 0.05, 0.006])
    // Fog lamps.
    roundLamp(work, [side * 0.62, 0.57, front + 0.13], 0.045, BLACK)
    work.rod(BLACK, [side * 0.79, 1.17, -0.95], [side * 0.79, 1.17, back + 0.1], 0.02, 0.02, 6)
  })
  body.patch('front', [0.5, 0.835], [0.69, 0.93], BLACK)
  body.patch('front', [0.53, 0.815], [0.775, 0.905], LAMP, 0.014)
  body.patch('front', [0.53, 0.815], [0.715, 0.75], AMBER, 0.014)
  work.box(GUNMETAL, [0, 0.57, front + 0.05], [1.72, 0.17, 0.16], { cut: 0.03 })
  work.box(CHROME, [0, 0.55, back - 0.07], [1.76, 0.15, 0.16], { cut: 0.025 })
  plates(work, { front: front + 0.095, back: back - 0.115 }, 0.57, 0.55)
  // The tailgate, and what it says on it.
  work.box(DARK, [0, 1.02, back - 0.04], [0.3, 0.05, 0.014])
  work.box(paint, [0, 0.87, back - 0.032], [1.36, 0.13, 0.016], { cut: 0.006 })
  // A bar behind the cabin, and a load.
  work.pipe(BLACK, [[-0.72, 1.1, -0.95], [-0.62, 1.74, -0.92], [0.62, 1.74, -0.92], [0.72, 1.1, -0.95]], 0.032)
  work.pipe(BLACK, [[-0.6, 1.7, -0.93], [-0.68, 1.12, -1.55]], 0.024)
  work.pipe(BLACK, [[0.6, 1.7, -0.93], [0.68, 1.12, -1.55]], 0.024)
  work.box(look(0x6b5a3c, 'cloth'), [0.3, 0.92, -1.3], [0.62, 0.4, 0.5], { cut: 0.02 })
  work.rod(look(0x1b1b1c, 'rubber'), [-0.32, 0.75, -1.9], [-0.32, 0.97, -1.9], 0.36, 0.36, 24)
  work.rod(DARK, [-0.32, 0.9, -1.9], [-0.32, 0.975, -1.9], 0.2, 0.2, 18)
  exhaust(work, 0.62, 0.42, back - 0.04)
  wipers(work, 1.17, 1.22, 0.44)
  return { style: { radius: wheelRadius, width: 0.27, rim: 0.58, spokes: 6, color: GUNMETAL, blocks: true } }
}

const sports: Maker = (work, { axles, wheelRadius }, paint) => {
  const [front, back] = [2.2, -2.18]
  const body = carBody(work, {
    paint, half: 0.9, crown: 0.04, shoulder: 0.1, tuck: 0.06, skirt: 0.1,
    line: [[back, 0.8], [back + 0.1, 0.91], [-1.4, 0.93], [-0.4, 0.86], [0.6, 0.85], [1.3, 0.79], [1.9, 0.66], [front - 0.05, 0.56], [front, 0.5]],
    sill: [[back, 0.36], [-1.8, 0.24], [1.8, 0.2], [front, 0.24]],
    nose: { narrow: 0.2, length: 1.1 }, tail: { narrow: 0.12, length: 0.9 },
    wheels: { at: [...axles], radius: wheelRadius + 0.045, height: wheelRadius, flare: 0.075 },
    cabin: { z: [-1.85, -0.72, 0.02, 0.95], base: 0.82, roof: 1.23, inset: 0.13, lean: 0.16, bulge: 0.12, posts: [-0.62] },
  })
  inside(work, [-0.02], 0.62, 0.55, 0.62, 0.53)
  door(work, body, -0.62, 0.62, 0.3, 0.79, 'none')
  mirrors(work, paint, body, 0.87, 0.5, 0.85)
  work.both((side) => {
    // Openings behind the doors.
    work.box(DARK, [side * (body.sideAt(0.62, -0.78) - 0.012), 0.62, -0.78], [0.05, 0.16, 0.24], { cut: 0.015, turn: [0.25, 0, 0] })
    for (const x of [0.28, 0.4]) exhaust(work, side * x, 0.36, back - 0.03, 0.042)
  })
  // Slim lamps that run around the corners, over the openings.
  body.patch('front', [0.4, 0.76], [0.455, 0.545], BLACK)
  body.patch('front', [0.45, 0.74], [0.485, 0.53], LAMP, 0.013)
  body.patch('front', [0, 0.34], [0.27, 0.41], DARK)
  body.patch('front', [0.4, 0.72], [0.27, 0.41], DARK)
  body.patch('front', [0.4, 0.72], [0.332, 0.35], paint, 0.014)
  body.patch('front', [0, 0.34], [0.332, 0.35], BLACK, 0.014)
  body.patch('back', [0, 0.78], [0.69, 0.78], BLACK)
  body.patch('back', [0.2, 0.76], [0.715, 0.76], TAIL, 0.014)
  splitter(work, BLACK, front, 0.205, 0.74, 0.04)
  work.box(BLACK, [0, 0.36, back - 0.02], [1.24, 0.2, 0.08], { cut: 0.03 })
  for (const x of [-0.45, -0.15, 0.15, 0.45]) work.box(BLACK, [x, 0.3, back + 0.03], [0.02, 0.15, 0.24])
  // A lip on the tail.
  work.box(paint, [0, body.topAt(back + 0.09) + 0.012, back + 0.05], [1.3, 0.035, 0.17], { cut: 0.012, turn: [0.12, 0, 0] })
  work.both((side) => work.box(BLACK, [side * 0.45, body.topAt(back + 0.09) - 0.02, back + 0.07], [0.03, 0.08, 0.09]))
  work.box(PLATE, [0, 0.55, back - 0.045], [0.44, 0.1, 0.012])
  wipers(work, 0.865, 1.0, 0.44)
  return { style: { radius: wheelRadius, width: 0.27, rim: 0.74, spokes: 5, split: true, color: GUNMETAL } }
}

const van: Maker = (work, { axles, wheelRadius }, paint) => {
  const [front, back] = [2.55, -2.58]
  const body = carBody(work, {
    paint, half: 0.96, crown: 0.03, shoulder: 0.06, tuck: 0.04, skirt: 0.14,
    line: [[back, 1.13], [back + 0.05, 1.18], [1.5, 1.18], [1.8, 1.16], [2.35, 1.02], [front - 0.05, 0.93], [front, 0.86]],
    sill: [[back, 0.42], [-2.2, 0.32], [2.2, 0.3], [front, 0.34]],
    nose: { narrow: 0.12, length: 1 }, tail: { narrow: 0.02, length: 0.4 },
    wheels: { at: [...axles], radius: wheelRadius + 0.06, height: wheelRadius, flare: 0.03 },
    cabin: { z: [back + 0.02, back + 0.1, 1.12, 1.98], base: 1.15, roof: 2.18, inset: 0.055, lean: 0.1, bulge: 0.1, posts: [0.12], closed: [back, 0.1], closedBack: true },
  })
  inside(work, [0.95], 0.98, 1.52, 0.72)
  door(work, body, 0.14, 1.32, 0.42, 1.11)
  door(work, body, -1.05, 0.1, 0.42, 1.11, 'none')
  mirrors(work, BLACK, body, 1.27, 1.42, 1.35)
  work.both((side) => {
    // Rail of the sliding door, and the handle beside it.
    const x = body.sideAt(1.02, -1.6)
    work.box(BLACK, [side * (x + 0.002), 1.0, -1.5], [0.016, 0.03, 1.5])
    work.box(CHROME, [side * (x + 0.018), 0.94, -0.06], [0.016, 0.16, 0.025], { cut: 0.006 })
    // Ribs pressed into the closed side.
    for (const y of [1.42, 1.72]) work.box(paint, [side * (body.windowAt(y) + 0.002), y, -1.22], [0.036, 0.16, 2.3], { cut: 0.012, turn: [0, 0, side * 0.1] })
    // A window in each of the back doors.
    work.box(BLACK, [side * 0.39, 1.62, back - 0.015], [0.62, 0.52, 0.03], { cut: 0.01, turn: [0.085, 0, 0] })
    work.box(DARK_GLASS, [side * 0.39, 1.62, back - 0.025], [0.55, 0.45, 0.03], { cut: 0.01, turn: [0.085, 0, 0] })
    work.box(TAIL, [side * 0.87, 0.95, back - 0.02], [0.1, 0.42, 0.04], { cut: 0.012 })
    work.box(AMBER, [side * 0.87, 0.95, back - 0.042], [0.075, 0.08, 0.006])
  })
  body.patch('front', [0.5, 0.86], [0.62, 0.85], BLACK)
  body.patch('front', [0.53, 0.84], [0.665, 0.825], LAMP, 0.014)
  body.patch('front', [0.53, 0.84], [0.632, 0.655], AMBER, 0.014)
  grille(work, front + 0.025, 0.72, 0.84, 0.17, 4, GUNMETAL)
  work.box(BLACK, [0, 0.45, front + 0.02], [1.6, 0.2, 0.14], { cut: 0.04 })
  work.box(BLACK, [0, 0.46, back - 0.05], [1.8, 0.16, 0.14], { cut: 0.03 })
  // The gap between the back doors.
  work.box(DARK, [0, 0.88, back - 0.037], [0.012, 0.62, 0.006])
  work.box(CHROME, [-0.09, 0.98, back - 0.05], [0.12, 0.025, 0.02], { cut: 0.006 })
  plates(work, { front: front + 0.05, back: back - 0.082 }, 0.45, 0.46)
  // Ladder and pipes on the roof.
  for (const z of [-1.9, -0.5, 0.8]) {
    work.rod(BLACK, [-0.8, 2.27, z], [0.8, 2.27, z], 0.018, 0.018, 6)
    work.both((side) => work.rod(BLACK, [side * 0.76, 2.27, z], [side * 0.78, 2.13, z], 0.016, 0.016, 5))
  }
  work.both((side) => work.box(STEEL, [0.3 + side * 0.17, 2.32, -0.6], [0.035, 0.07, 2.9]))
  for (let z = -1.9; z < 0.8; z += 0.28) work.rod(STEEL, [0.13, 2.32, z], [0.47, 2.32, z], 0.014, 0.014, 5)
  work.rod(look(0x8a8d8a, 'plastic'), [-0.42, 2.34, -1.95], [-0.42, 2.34, 0.75], 0.05, 0.05, 10)
  wipers(work, 1.2, 2.02, 0.5)
  return { style: { radius: wheelRadius, width: 0.23, rim: 0.62, spokes: 6, color: ALLOY, disc: true } }
}

const sedan: Maker = (work, { axles, wheelRadius }, paint) => {
  const [front, back] = [2.33, -2.33]
  const body = carBody(work, {
    paint, half: 0.89, crown: 0.035, shoulder: 0.08, tuck: 0.05,
    line: [[back, 0.9], [back + 0.08, 0.99], [-1.75, 1.01], [-0.5, 0.95], [0.9, 0.94], [1.6, 0.88], [2.1, 0.78], [front - 0.05, 0.7], [front, 0.63]],
    sill: [[back, 0.38], [-1.9, 0.26], [1.9, 0.24], [front, 0.28]],
    nose: { narrow: 0.15, length: 1 }, tail: { narrow: 0.1, length: 0.8 },
    wheels: { at: [...axles], radius: wheelRadius + 0.05, height: wheelRadius, flare: 0.035 },
    cabin: { z: [-1.82, -1.05, 0.12, 1.02], base: 0.92, roof: 1.45, inset: 0.1, lean: 0.17, bulge: 0.1, posts: [-0.98, -0.22] },
  })
  inside(work, [0.1, -0.8], 0.76, 0.66, 0.64, 0.6)
  door(work, body, -0.22, 0.86, 0.33, 0.9)
  door(work, body, -1.08, -0.24, 0.33, 0.9)
  mirrors(work, paint, body, 0.98, 0.64, 0.9)
  grille(work, front + 0.028, 0.56, 0.72, 0.14, 4, CHROME)
  body.patch('front', [0.42, 0.79], [0.55, 0.67], BLACK)
  body.patch('front', [0.45, 0.77], [0.585, 0.655], LAMP, 0.013)
  body.patch('front', [0.45, 0.77], [0.56, 0.575], AMBER, 0.013)
  body.patch('front', [0, 0.36], [0.33, 0.42], DARK)
  body.patch('front', [0.46, 0.7], [0.33, 0.42], DARK)
  body.patch('back', [0.46, 0.8], [0.73, 0.88], TAIL, 0.01)
  body.patch('back', [0.47, 0.58], [0.785, 0.835], LAMP, 0.016)
  work.box(CHROME, [0, 0.885, back - 0.03], [0.62, 0.022, 0.02], { cut: 0.006 })
  work.box(BLACK, [0, 0.41, back - 0.015], [1.3, 0.12, 0.07], { cut: 0.02 })
  plates(work, { front, back }, 0.45, 0.66)
  exhaust(work, 0.55, 0.36, back - 0.03, 0.036)
  work.box(BLACK, [0, 1.468, -0.75], [0.035, 0.05, 0.13], { cut: 0.012 })
  wipers(work, 0.955, 1.08, 0.44)
  return { style: { radius: wheelRadius, width: 0.22, rim: 0.68, spokes: 10, color: ALLOY } }
}

/** A closed race car with a wide body, a splitter and a large wing. */
const race: Maker = (work, { axles, wheelRadius, colors }, paint) => {
  const [front, back] = [2.3, -2.2]
  const accent = look(paint.color === colors[0] ? 0xd0401c : 0xf0eee6, 'paint')
  const CARBON = look(0x1c1d1f, 'plastic')
  const body = carBody(work, {
    paint, half: 0.9, crown: 0.035, shoulder: 0.09, tuck: 0.05, skirt: 0.12,
    line: [[back, 0.78], [back + 0.08, 0.88], [-1.4, 0.9], [-0.4, 0.8], [0.6, 0.79], [1.3, 0.76], [1.9, 0.62], [front - 0.05, 0.47], [front, 0.4]],
    sill: [[back, 0.3], [-1.8, 0.17], [1.8, 0.14], [front, 0.16]],
    nose: { narrow: 0.17, length: 1 }, tail: { narrow: 0.08, length: 0.7 },
    wheels: { at: [...axles], radius: wheelRadius + 0.035, height: wheelRadius, flare: 0.1 },
    cabin: { z: [-1.75, -0.72, 0, 0.88], base: 0.77, roof: 1.16, inset: 0.15, lean: 0.17, bulge: 0.12, posts: [-0.66] },
  })
  // One seat in a cage.
  work.box(look(0x7a1c16, 'cloth'), [0.3, 0.84, -0.35], [0.46, 0.56, 0.14], { cut: 0.05, turn: [-0.25, 0, 0] })
  work.box(SEAT, [0, 0.76, 0.5], [1.2, 0.14, 0.3], { cut: 0.05 })
  work.both((side) => work.pipe(STEEL, [[side * 0.56, 0.75, 0.55], [side * 0.5, 1.09, 0], [side * 0.5, 1.09, -0.62], [side * 0.55, 0.75, -1.3]], 0.02, 6))
  work.pipe(STEEL, [[0.5, 1.09, -0.62], [-0.55, 0.75, -0.7]], 0.02, 6)
  work.rod(STEEL, [0.5, 1.09, -0.62], [-0.5, 1.09, -0.62], 0.02, 0.02, 6)
  door(work, body, -0.62, 0.6, 0.27, 0.74, 'none')
  mirrors(work, CARBON, body, 0.83, 0.46, 0.75)
  // Two stripes over the bonnet, roof and tail.
  const stripe = (from: number, to: number, heightAt: (z: number) => number) => {
    for (const x of [0.17, -0.17]) {
      const rows = Array.from({ length: 13 }, (_, i) => {
        const z = lerp(from, to, i / 12)
        return [new Vector3(x + 0.1, heightAt(z) + 0.004, z), new Vector3(x - 0.1, heightAt(z) + 0.004, z)]
      })
      work.sheet(rows, () => accent, { mirror: false })
    }
  }
  stripe(0.98, front - 0.06, body.topAt)
  stripe(-0.66, -0.06, (z) => 1.16 + 0.028 - 0.035 * ((z + 0.36) / 0.36) ** 2)
  // Splitter, skirts and the plate under the tail.
  splitter(work, CARBON, front, 0.12, 0.84, 0.09)
  body.patch('front', [0.42, 0.78], [0.385, 0.52], BLACK)
  for (const x of [0.46, 0.6]) body.patch('front', [x, x + 0.11], [0.41, 0.495], LAMP, 0.014)
  body.patch('front', [0, 0.38], [0.2, 0.35], DARK)
  body.patch('front', [0.45, 0.72], [0.2, 0.34], DARK)
  body.patch('back', [0.36, 0.78], [0.67, 0.75], TAIL, 0.01)
  work.both((side) => {
    work.rod(STEEL, [side * 0.5, 0.13, front + 0.14], [side * 0.5, 0.33, front + 0.03], 0.008, 0.008, 5)
    work.box(CARBON, [side * 0.9, 0.16, 0.02], [0.16, 0.03, 1.86], { cut: 0.008 })
    // Slots over the front wheels.
    for (const z of [1.22, 1.32, 1.42]) work.box(DARK, [side * 0.68, body.topAt(z) - 0.028, z], [0.24, 0.02, 0.035], { turn: [0.15, 0, side * -0.1] })
    // A round field with the number on the door.
    const x = body.sideAt(0.52, 0)
    work.rod(look(0xf2f1ea, 'paint'), [side * (x - 0.03), 0.52, 0], [side * (x + 0.006), 0.52, 0], 0.18, 0.18, 24)
    work.box(DARK, [side * (x + 0.006), 0.61, 0], [0.006, 0.042, 0.16])
    work.box(DARK, [side * (x + 0.006), 0.51, side * -0.018], [0.006, 0.2, 0.044], { turn: [side * -0.42, 0, 0] })
    // The wing on two posts.
    work.prism(CARBON, [[-2.12, 0.84], [-1.86, 0.84], [-1.92, 1.24], [-2.14, 1.24]], 0.012, { cut: 0.002, x: side * 0.42 })
    work.prism(paint, [[-2.36, 1.14], [-1.94, 1.14], [-1.94, 1.36], [-2.4, 1.36]], 0.012, { cut: 0.002, x: side * 0.86 })
  })
  work.box(CARBON, [0, 1.25, -2.08], [1.7, 0.025, 0.3], { cut: 0.008, turn: [0.1, 0, 0] })
  work.box(CARBON, [0, 1.31, -2.27], [1.7, 0.02, 0.12], { cut: 0.006, turn: [0.45, 0, 0] })
  work.box(CARBON, [0, 0.3, back - 0.02], [1.4, 0.22, 0.1], { cut: 0.03 })
  for (let i = -3; i <= 3; i++) work.box(CARBON, [i * 0.2, 0.2, back + 0.02], [0.014, 0.16, 0.4])
  exhaust(work, 0.12, 0.5, back - 0.03, 0.05)
  exhaust(work, -0.12, 0.5, back - 0.03, 0.05)
  work.rod(CHROME, [0, 0.76, 1.36], [0, 0.782, 1.36], 0.014, 0.014, 8)
  // Hook to tow it by.
  work.box(look(0xc4201a, 'paint'), [0.42, 0.18, front + 0.02], [0.04, 0.06, 0.06], { cut: 0.01 })
  return { style: { radius: wheelRadius, width: 0.31, rim: 0.72, spokes: 5, split: true, color: look(0xb58a2e, 'steel') } }
}

const MAKERS: Partial<Record<VehicleKind['model'], Maker>> = { suv, pickup, sports, van, sedan, race }

/** Build a car, or return null if the kind isn't one. */
export function makeCar(work: Bodywork, kind: VehicleKind, color: number): WheelStyle | null {
  return MAKERS[kind.model]?.(work, kind, look(color, 'paint')).style ?? null
}

export { wheel, type Corner }
