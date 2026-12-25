import { Color, CylinderGeometry, Matrix4, Quaternion, Vector3 } from 'three'
import type { Maker } from './makers'
import { Shape } from './Shape'

/** The pictures on `leaves.webp`: column and row. */
const CARDS = {
  leaves: [0, 0],
  lightLeaves: [1, 0],
  bough: [2, 0],
  grass: [3, 0],
  wheat: [0, 1],
  blade: [1, 1],
  bush: [2, 1],
  dryGrass: [3, 1],
} as const
type Card = keyof typeof CARDS

const COLUMNS = 4
const ROWS = 2

/** Always the same numbers, so everyone sees the same trees. */
function dice(seed: number) {
  let state = seed * 7919 + 17
  return (from = 0, to = 1) => {
    state = (state * 16807) % 2147483647
    return from + (to - from) * (state / 2147483647)
  }
}

const UP = new Vector3(0, 1, 0)

/**
 * A flat card with a picture on it. `along` is the picture's upward side,
 * from `base`; `light` is where the leaves around it face.
 */
function card(shape: Shape, name: Card, tint: Color, base: Vector3, along: Vector3, side: Vector3, light: (at: Vector3) => Vector3, from = 0, to = 1) {
  const [column, row] = CARDS[name]
  // A little inside the cell, so neighbours don't shine through from afar.
  const u = (value: number) => (column + 0.01 + value * 0.98) / COLUMNS
  const v = (value: number) => 1 - (row + 0.99 - value * 0.98) / ROWS
  const corners = [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].map(([x, y]) => ({
    at: base.clone().addScaledVector(side, x).addScaledVector(along, y), u: u(x + 0.5), v: v(from + (to - from) * y),
  }))
  const part = shape.part('leaves')
  for (const i of [0, 1, 2, 0, 2, 3]) {
    const { at, u: s, v: t } = corners[i]
    const normal = light(at)
    part.positions.push(at.x, at.y, at.z)
    part.normals.push(normal.x, normal.y, normal.z)
    part.colors.push(tint.r, tint.g, tint.b)
    part.uvs.push(s, t)
  }
}

/** A round branch from one point to another. */
function limb(shape: Shape, tint: number, from: Vector3, to: Vector3, thick: number, thin: number, sides = 6) {
  const direction = to.clone().sub(from)
  const geometry = new CylinderGeometry(thin, thick, direction.length(), sides, 1, true).translate(0, direction.length() / 2, 0)
  geometry.applyMatrix4(new Matrix4().compose(from, new Quaternion().setFromUnitVectors(UP, direction.normalize()), new Vector3(1, 1, 1)))
  shape.add('bark', tint, geometry)
}

const shade = (tint: number, light: number) => new Color(tint).multiplyScalar(light)

/** Clumps of leaves all around an ellipsoid. */
function crown(shape: Shape, random: ReturnType<typeof dice>, name: Card, tint: number, center: Vector3, radius: Vector3, count: number, size: number) {
  const light = (at: Vector3) => at.clone().sub(center).divide(radius).setY((at.y - center.y) / radius.y + 0.35).normalize()
  for (let i = 0; i < count; i++) {
    // Evenly spread over the ball.
    const y = 1 - ((i + 0.5) / count) * 2
    const turn = i * 2.39996 + random(-0.3, 0.3)
    const flat = Math.sqrt(1 - y * y)
    const out = new Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat)
    const depth = i % 4 === 0 ? 0.45 : random(0.72, 0.98)
    const at = out.clone().multiply(radius).multiplyScalar(depth).add(center)
    const facing = out.clone().add(new Vector3(random(-0.8, 0.8), random(-0.5, 0.8), random(-0.8, 0.8))).normalize()
    const side = new Vector3().crossVectors(UP, facing).normalize()
    if (side.lengthSq() < 0.5) side.set(1, 0, 0)
    const along = new Vector3().crossVectors(facing, side).normalize()
    const spin = random(0, Math.PI * 2)
    const length = size * random(0.8, 1.2)
    const [a, b] = [side.clone().multiplyScalar(Math.cos(spin)).addScaledVector(along, Math.sin(spin)), along.clone().multiplyScalar(Math.cos(spin)).addScaledVector(side, -Math.sin(spin))]
    a.multiplyScalar(length)
    b.multiplyScalar(length)
    // The inside and the underside of a tree are darker.
    const dark = (0.62 + 0.38 * depth) * (0.78 + 0.22 * ((y + 1) / 2)) * random(0.9, 1.1)
    card(shape, name, shade(tint, dark), at.addScaledVector(b, -0.5), b, a, light)
  }
}

/** A tree with leaves. `crownFrom` is the share of its height where the leaves begin. */
const leafy = (name: Card, tint: number, crownFrom: number, seed: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const random = dice(seed)
  const thick = Math.max(0.13, y * 0.026)
  const spread = new Vector3(Math.max(x, y * 0.42) / 2, (y * (1 - crownFrom)) / 2, Math.max(z, y * 0.42) / 2)
  const center = new Vector3(0, y - spread.y, 0)
  const fork = new Vector3(random(-0.1, 0.1), y * crownFrom * 1.05, random(-0.1, 0.1))
  limb(shape, 0xe8dccb, new Vector3(0, -0.1, 0), new Vector3(0, 0.35, 0), thick * 1.7, thick * 1.05, 9)
  limb(shape, 0xe8dccb, new Vector3(0, 0.3, 0), fork, thick * 1.08, thick * 0.75, 9)
  limb(shape, 0xd8ccbb, fork.clone().setY(fork.y - 0.1), center.clone().setY(center.y + spread.y * 0.5), thick * 0.75, thick * 0.2)
  for (let i = 0; i < 5; i++) {
    const turn = i * 1.257 + random(-0.3, 0.3)
    const from = fork.clone().setY(fork.y - random(0, 0.12) * y)
    const to = new Vector3(Math.cos(turn) * spread.x * 0.72, center.y + spread.y * random(-0.3, 0.45), Math.sin(turn) * spread.z * 0.72)
    limb(shape, 0xd8ccbb, from, to, thick * 0.5, thick * 0.12, 5)
  }
  // One large clump and smaller ones around it, so no tree is a ball.
  const size = Math.max(spread.x, spread.y) * 0.8
  crown(shape, random, name, tint, center.clone().setY(center.y + spread.y * 0.12), spread.clone().multiplyScalar(0.72), 36, size)
  for (let i = 0; i < 5; i++) {
    const turn = i * 1.257 + random(-0.35, 0.35)
    const lobe = new Vector3(Math.cos(turn) * spread.x * 0.58, center.y + spread.y * random(-0.55, 0.3), Math.sin(turn) * spread.z * 0.58)
    crown(shape, random, name, tint, lobe, spread.clone().multiplyScalar(random(0.36, 0.5)), 11, size * 0.85)
  }
  return shape
}

/** A pine or fir: rings of drooping boughs. */
const conifer = (tint: number, bareTo: number, rings: number, seed: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const random = dice(seed)
  const thick = Math.max(0.12, y * 0.02)
  limb(shape, 0xb09a88, new Vector3(0, -0.1, 0), new Vector3(0, 0.4, 0), thick * 1.6, thick * 1.05, 8)
  limb(shape, 0xb09a88, new Vector3(0, 0.35, 0), new Vector3(0, y * 0.96, 0), thick * 1.08, 0.02, 8)
  const widest = Math.max(x, z, y * 0.36) / 2
  for (let ring = 0; ring < rings; ring++) {
    const share = (ring + (ring ? random(-0.25, 0.25) : 0)) / (rings - 1)
    const height = y * (bareTo + (0.95 - bareTo) * share)
    const reach = widest * (1 - share ** 1.25 * 0.8) * random(0.92, 1.12)
    const boughs = share > 0.75 ? 5 : 6
    for (let i = 0; i < boughs; i++) {
      const turn = ((i + (ring % 2) * 0.5) / boughs) * Math.PI * 2 + random(-0.2, 0.2)
      const length = reach * random(0.85, 1.12)
      const droop = -0.38 + share * 0.95 + random(-0.08, 0.08)
      const along = new Vector3(Math.cos(turn), droop, Math.sin(turn)).normalize().multiplyScalar(length)
      const side = new Vector3(-Math.sin(turn), 0, Math.cos(turn))
      const base = new Vector3(0, height + random(-0.12, 0.12), 0)
      const light = (at: Vector3) => new Vector3(at.x, 0.45 * Math.hypot(at.x, at.z) + 0.25, at.z).normalize()
      const color = shade(tint, random(0.82, 1.08) * (0.8 + share * 0.25))
      // Two cards, tilted like a roof, so a bough also has some height seen from the side.
      for (const tilt of [-0.55, 0.55]) {
        card(shape, 'bough', color, base, along, side.clone().setY(tilt).normalize().multiplyScalar(length * 0.95), light)
      }
    }
  }
  const top = new Vector3(0, y * 0.86, 0)
  for (const turn of [0, 1.05, 2.1]) {
    card(shape, 'bough', shade(tint, 1.05), top, new Vector3(0, y * 0.15, 0), new Vector3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(y * 0.12), (at) => new Vector3(at.x * 4, 0.6, at.z * 4).normalize())
  }
  return shape
}

const bush = (name: Card, tint: number, seed: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const radius = new Vector3(x / 2, y * 0.62, z / 2)
  crown(shape, dice(seed), name, tint, new Vector3(0, y * 0.4, 0), radius.multiplyScalar(0.8), 34, Math.max(x, z) * 0.55)
  return shape
}

/** Upright cards around the middle, for things that grow in tufts. */
const tuft = (name: Card, tint: number, cards: number, taller: number, seed: number): Maker => ({ x, y, z }) => {
  const shape = new Shape()
  const random = dice(seed)
  const width = Math.max(x, z)
  for (let i = 0; i < cards; i++) {
    const turn = (i / cards) * Math.PI + random(-0.15, 0.15)
    const side = new Vector3(Math.cos(turn), 0, Math.sin(turn))
    const base = new Vector3(-side.z, 0, side.x).multiplyScalar(((i % 3) - 1) * width * 0.24).setY(-0.04)
    const lean = new Vector3(random(-0.12, 0.12), 1, random(-0.12, 0.12)).multiplyScalar(y * taller * random(0.85, 1.05))
    card(shape, name, shade(tint, random(0.85, 1.1)), base, lean, side.multiplyScalar(width * random(0.9, 1.15)), () => UP)
  }
  return shape
}

const corn: Maker = ({ y }) => {
  const shape = new Shape()
  const random = dice(5)
  const top = new Vector3(0.03, y * 0.93, 0.02)
  shape.add('paint', 0x6d8a3a, new CylinderGeometry(0.012, 0.024, y * 0.95, 5, 1, true).translate(0, y * 0.47, 0))
  for (let i = 0; i < 9; i++) {
    const turn = i * 2.6 + random(-0.3, 0.3)
    const out = new Vector3(Math.cos(turn), 0, Math.sin(turn))
    const side = new Vector3(-out.z, 0, out.x).multiplyScalar(1)
    const length = y * random(0.26, 0.36)
    const base = new Vector3(0, y * (0.12 + i * 0.09), 0)
    const color = shade(0xf2f6d0, random(0.8, 1.05))
    // Up and out, then hanging down.
    const rise = out.clone().multiplyScalar(0.62).setY(0.72).multiplyScalar(length * 0.55)
    const fall = out.clone().multiplyScalar(0.85).setY(-0.35).multiplyScalar(length * 0.6)
    const light = () => out.clone().setY(1.2).normalize()
    card(shape, 'blade', color, base, rise, side, light, 0, 0.5)
    card(shape, 'blade', color, base.clone().add(rise), fall, side, light, 0.5, 1)
  }
  for (let i = 0; i < 2; i++) {
    const cob = new CylinderGeometry(0.02, 0.036, 0.24, 7).rotateZ(i ? 0.3 : -0.3).translate(i ? -0.06 : 0.06, y * (0.45 + i * 0.12), 0.02)
    shape.add('paint', 0x9aa84e, cob)
  }
  for (const turn of [0, 1.5]) {
    card(shape, 'wheat', shade(0xffe2a8, 1), top.clone(), new Vector3(0, y * 0.12, 0), new Vector3(Math.cos(turn), 0, Math.sin(turn)).multiplyScalar(0.2), () => UP)
  }
  return shape
}

/** Several of each, so a wood isn't one tree over and over. */
export const PLANTS: Record<string, Maker[]> = {
  tree_oak: [3, 11, 23].map((seed) => leafy('leaves', 0xffffff, 0.24, seed)),
  tree_detailed: [5, 13].map((seed) => leafy('lightLeaves', 0xf6ffe6, 0.28, seed)),
  tree_default: [7, 19].map((seed) => leafy('leaves', 0xe2eccb, 0.3, seed)),
  'tree-large': [9, 21].map((seed) => leafy('leaves', 0xf0f4dc, 0.3, seed)),
  'tree-small': [15, 27].map((seed) => leafy('lightLeaves', 0xffffff, 0.28, seed)),
  tree_pineDefaultA: [2, 12].map((seed) => conifer(0xe8f0dc, 0.16, 15, seed)),
  tree_pineRoundA: [4, 14].map((seed) => conifer(0xf4ffe4, 0.2, 13, seed)),
  tree_pineRoundC: [6, 16].map((seed) => conifer(0xdce8d8, 0.14, 13, seed)),
  tree_pineTallA_detailed: [8, 18].map((seed) => conifer(0xe2ecda, 0.3, 14, seed)),
  tree_pineTallB_detailed: [10, 20].map((seed) => conifer(0xd6e2d2, 0.36, 15, seed)),
  plant_bush: [1, 2].map((seed) => bush('bush', 0xffffff, seed)),
  plant_bushDetailed: [3, 4].map((seed) => bush('leaves', 0xe8f0d0, seed)),
  plant_bushLarge: [5, 6].map((seed) => bush('lightLeaves', 0xffffff, seed)),
  grass_large: [tuft('grass', 0xffffff, 6, 1, 3), tuft('dryGrass', 0xffffff, 6, 1.3, 4)],
  crops_wheatStageB: [tuft('wheat', 0xffffff, 7, 1.05, 6), tuft('wheat', 0xf0e2c8, 7, 1.05, 8)],
  crops_cornStageD: [corn],
}
