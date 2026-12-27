import { BoxGeometry, Color, CylinderGeometry, Vector3 } from 'three'
import { Shape } from './Shape'

export type Maker = (size: Vector3) => Shape

/** A wall panel of concrete slabs between two posts, with a cap. */
const wall: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  shape.box('slabs', 0xffffff, [-x / 2 + 0.12, 0, -z / 2], [x / 2 - 0.12, y - 0.12, z / 2])
  shape.box('concrete', 0xd8d4cc, [-x / 2, y - 0.14, -z / 2], [x / 2, y, z / 2])
  shape.box('concrete', 0xc4c0b8, [-x / 2, 0, -z / 2], [x / 2, 0.35, z / 2])
  for (const side of [-1, 1]) {
    const [from, to] = side < 0 ? [-z / 2, -z / 2 + 0.17] : [z / 2 - 0.17, z / 2]
    shape.box('concrete', 0xd0ccc4, [-x / 2 + 0.03, 0.35, from], [x / 2 - 0.03, y - 0.14, to])
  }
  return shape
}

/** Boards behind a frame. */
const crate = (tint: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const [hx, hz, beam, inset] = [x / 2, z / 2, 0.11, 0.035]
  const color = new Color(tint)
  const frame = color.clone().multiplyScalar(0.72).getHex()
  shape.box('wood', tint, [-hx + inset, inset, -hz + inset], [hx - inset, y - inset, hz - inset])
  for (const sx of [-hx, hx - beam]) for (const sz of [-hz, hz - beam]) shape.box('wood', frame, [sx, 0, sz], [sx + beam, y, sz + beam])
  for (const sy of [0, y - beam]) {
    for (const sz of [-hz, hz - beam]) shape.box('wood', frame, [-hx + beam, sy, sz], [hx - beam, sy + beam, sz + beam])
    for (const sx of [-hx, hx - beam]) shape.box('wood', frame, [sx, sy, -hz + beam], [sx + beam, sy + beam, hz - beam])
  }
  // A long crate gets a frame in the middle too.
  if (z > x * 1.5) for (const sx of [-hx, hx - inset]) shape.box('wood', frame, [sx, beam, -beam / 2], [sx + inset, y - beam, beam / 2])
  return shape
}

const container = (paint: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const [hx, hz, post] = [x / 2, z / 2, 0.14]
  const frame = new Color(paint).multiplyScalar(0.75).getHex()
  shape.box('corrugated', paint, [-hx + 0.05, 0.1, -hz + 0.05], [hx - 0.05, y - 0.06, hz - 0.05])
  for (const sx of [-hx, hx - post]) for (const sz of [-hz, hz - post]) shape.box('rust', frame, [sx, 0, sz], [sx + post, y, sz + post])
  for (const sy of [0, y - post]) {
    for (const sz of [-hz, hz - post]) shape.box('rust', frame, [-hx + post, sy, sz], [hx - post, sy + post, sz + post])
    for (const sx of [-hx, hx - post]) shape.box('rust', frame, [sx, sy, -hz + post], [sx + post, sy + post, hz - post])
  }
  // The doors: a gap in the middle and four locking bars.
  shape.box('rust', 0x2b2b2b, [hx - 0.045, post, -0.02], [hx - 0.035, y - post, 0.02])
  for (const bar of [-0.75, -0.3, 0.3, 0.75]) {
    const rod = new CylinderGeometry(0.022, 0.022, y - 0.3, 8).translate(hx - 0.02, y / 2, bar)
    shape.add('rust', 0xa9a9a4, rod)
    shape.box('rust', 0x8b8b86, [hx - 0.045, 1.1, bar - 0.02], [hx, 1.15, bar + 0.18])
  }
  return shape
}

/** A bag: a box with round edges that sags a little. */
export function bag(length: number, height: number, depth: number) {
  const geometry = new BoxGeometry(2, 2, 2, 5, 3, 3).toNonIndexed()
  const { position, normal } = geometry.attributes
  const point = new Vector3()
  const round = (value: number) => Math.abs(value) ** 4
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i)
    point.divideScalar((round(point.x) + round(point.y) + round(point.z)) ** 0.25)
    const { x, y, z } = point
    position.setXYZ(i, (x * length) / 2, (y * height) / 2, (z * depth) / 2)
    point.set((x ** 3 * 2) / length, (y ** 3 * 2) / height, (z ** 3 * 2) / depth).normalize()
    normal.setXYZ(i, point.x, point.y, point.z)
  }
  return geometry
}

const sandbags: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  const [rows, bags] = [5, 4]
  const [long, high] = [x / bags, y / rows]
  // Fills the gaps between the bags.
  shape.box('sack', 0x5d5340, [-x / 2 + 0.12, 0, -z / 2 + 0.1], [x / 2 - 0.12, y - 0.1, z / 2 - 0.1])
  for (let row = 0; row < rows; row++) {
    for (let i = row % 2 ? 0 : -0.5; i < bags; i++) {
      const from = Math.max(-x / 2, -x / 2 + i * long)
      const to = Math.min(x / 2, -x / 2 + (i + 1) * long)
      const shade = 0.86 + (((row * 5 + Math.ceil(i) * 3) % 7) / 7) * 0.2
      const color = new Color(0xe6d9b8).multiplyScalar(shade).getHex()
      shape.add('sack', color, bag(to - from + 0.03, high + 0.05, z).translate((from + to) / 2, (row + 0.5) * high, 0))
    }
  }
  return shape
}

const tank: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  const radius = Math.min(y - 0.12, z) / 2
  const middle = y - radius
  const drum = new CylinderGeometry(radius, radius, x - 0.3, 24).rotateZ(Math.PI / 2).translate(0, middle, 0)
  shape.add('rust', 0xe9e4d8, drum)
  for (const side of [-1, 1]) {
    const cap = new CylinderGeometry(radius * 0.72, radius, 0.15, 24).rotateZ((-side * Math.PI) / 2).translate(side * (x / 2 - 0.075), middle, 0)
    shape.add('rust', 0xd6d0c2, cap)
    shape.add('rust', 0x7a766c, new CylinderGeometry(radius + 0.015, radius + 0.015, 0.06, 24).rotateZ(Math.PI / 2).translate(side * x * 0.27, middle, 0))
    shape.box('concrete', 0xffffff, [side * x * 0.27 - 0.12, 0, -z * 0.42], [side * x * 0.27 + 0.12, middle - radius * 0.55, z * 0.42])
  }
  return shape
}

const sheet: Maker = ({ x, y, z }) => {
  const shape = new Shape()
  shape.box('corrugated', 0xb4aca0, [-x / 2 + 0.03, 0.04, -z / 4], [x / 2 - 0.03, y - 0.03, z / 4])
  for (const sx of [-x / 2, x / 2 - 0.08]) shape.box('rust', 0x8f8a80, [sx, 0, -z / 2], [sx + 0.08, y, z / 2])
  for (const sy of [0, y - 0.08]) shape.box('rust', 0x8f8a80, [-x / 2 + 0.08, sy, -z / 2], [x / 2 - 0.08, sy + 0.08, z / 2])
  return shape
}

/** A shooting target: painted boards with rings, the same on both sides. It faces along x. */
const target = (round: boolean): Maker => ({ x, y }) => {
  const shape = new Shape()
  const [half, middle] = [y / 2, y / 2]
  if (round) shape.add('wood', 0xc8b49a, new CylinderGeometry(half, half, x * 0.6, 32).rotateZ(Math.PI / 2).translate(0, middle, 0))
  else shape.box('wood', 0xc8b49a, [-x * 0.3, 0, -half], [x * 0.3, y, half])
  const colors = [0xe4e0d4, 0xb23424, 0xe4e0d4, 0xb23424]
  colors.forEach((color, i) => {
    const radius = half * (0.92 - i * 0.24)
    shape.add('plaster', color, new CylinderGeometry(radius, radius, x * (0.66 + i * 0.05), 32).rotateZ(Math.PI / 2).translate(0, middle, 0))
  })
  return shape
}

/** Props that are built anew, to the size of the simple one (m). Its lower middle is at the origin. */
export const MAKERS: Record<string, Maker> = {
  wall,
  crate: crate(0xffffff),
  box: crate(0xd9c9ae),
  'box-large': crate(0xbfb7a6),
  'container-red': container(0xb5402b),
  'container-blue': container(0x2f6f95),
  sandbags,
  'detail-tank': tank,
  'metal-panel': sheet,
  'crate-color': crate(0xc9a97c),
  'target-a-round': target(true),
  'target-b-round': target(true),
  'target-a-square': target(false),
  'target-b-square': target(false),
}

