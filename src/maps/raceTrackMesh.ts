import {
  BufferAttribute, BufferGeometry, Color, Group, Mesh, MeshStandardMaterial, type Material,
} from 'three'
import type { RaceTrack } from './layoutTypes'
import { placeOnTrack, startingGrid, trackPath, type TrackPath } from './raceTrack'

/** Height (m) of the asphalt. The ground lies at 0, and what is painted on the asphalt just above it. */
const TOP = 0.03
const PAINT_TOP = TOP + 0.012
/** The edges go down into the ground, so that no gap shows below them. */
const BELOW = -0.03
const LINE = 0.18
const EDGE = 0.3
const KERB = 1.1
/** Bends sharper than this (1/m) have kerbs. */
const KERB_BEND = 1 / 60
/** How many pieces of the track each red or white part of a kerb is long. */
const KERB_PART = 2
const CHECK = 0.5
const BOARD = { bottom: 4.6, height: 1, depth: 0.25 }
const POST = 0.35

const WHITE = 0xdedede
const RED = 0xb3261e
const DARK = 0x15171a
const GREY = 0x4a4d50

type Corner = [x: number, y: number, z: number]

/** Collects flat pieces, each with a colour of its own. */
class Pieces {
  private readonly positions: number[] = []
  private readonly colors: number[] = []
  private readonly color = new Color()

  /** Corners counterclockwise, seen from the front. */
  add(color: number, a: Corner, b: Corner, c: Corner, d: Corner) {
    this.positions.push(...a, ...b, ...c, ...a, ...c, ...d)
    const { r, g, b: blue } = this.color.set(color)
    for (let i = 0; i < 6; i++) this.colors.push(r, g, blue)
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3))
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3))
    // Metres, as for the open ground.
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.positions.length / 3 * 2).map((_, i) =>
      this.positions[Math.floor(i / 2) * 3 + (i % 2) * 2] / 4), 2))
    geometry.computeVertexNormals()
    return geometry
  }
}

export interface TrackMeshes {
  object: Group
  /** The parts that cars and people meet. */
  solid: Mesh[]
}

/** Draw a race track: asphalt, lines, kerbs in the bends, and the start. */
export function buildRaceTrack(track: RaceTrack, asphalt?: Material, paint?: Material): TrackMeshes {
  const path = trackPath(track)
  const plain = () => new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })
  const road = new Mesh(asphaltOf(path).build(), asphalt ?? plain())
  const sides = new Mesh(sidesOf(path).build(), paint ?? plain())
  const marks = new Mesh(marksOf(track, path).build(), new MeshStandardMaterial({
    vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }))
  const gate = new Mesh(gateOf(path).build(), paint ?? plain())
  for (const mesh of [road, sides, marks, gate]) mesh.receiveShadow = true
  gate.castShadow = true
  const object = new Group().add(road, sides, marks, gate)
  object.name = 'race-track'
  return { object, solid: [road, sides, gate] }
}

/** Lay a strip between two distances from the middle; more than 0 is to the left. */
function strip(pieces: Pieces, { points }: TrackPath, [left, leftY]: [number, number], [right, rightY]: [number, number], colorAt: (i: number) => number | null) {
  const at = (i: number, off: number, y: number): Corner => {
    const { x, z, dx, dz } = points[i % points.length]
    return [x + dz * off, y, z - dx * off]
  }
  points.forEach((_, i) => {
    const color = colorAt(i)
    if (color === null) return
    pieces.add(color, at(i, left, leftY), at(i, right, rightY), at(i + 1, right, rightY), at(i + 1, left, leftY))
  })
}

function asphaltOf(path: TrackPath): Pieces {
  const pieces = new Pieces()
  const half = path.width / 2 - LINE
  strip(pieces, path, [half, TOP], [-half, TOP], () => GREY)
  return pieces
}

/** What lies next to the asphalt. Nothing overlaps, so nothing flickers far away. */
function sidesOf(path: TrackPath): Pieces {
  const pieces = new Pieces()
  const half = path.width / 2
  const { points } = path
  const hasKerb = (i: number) => {
    const part = Math.floor(i / KERB_PART) * KERB_PART
    return Math.abs(points[part % points.length].bend) > KERB_BEND
  }
  const kerb = (i: number) => (hasKerb(i) ? (Math.floor(i / KERB_PART) % 2 ? WHITE : RED) : null)
  const edge = (i: number) => (hasKerb(i) ? null : GREY)
  strip(pieces, path, [half, TOP], [half - LINE, TOP], () => WHITE)
  strip(pieces, path, [LINE - half, TOP], [-half, TOP], () => WHITE)
  strip(pieces, path, [half + KERB, BELOW], [half, TOP], kerb)
  strip(pieces, path, [-half, TOP], [-half - KERB, BELOW], kerb)
  strip(pieces, path, [half + EDGE, BELOW], [half, TOP], edge)
  strip(pieces, path, [-half, TOP], [-half - EDGE, BELOW], edge)
  return pieces
}

/** Turns places given as metres to the left of and past a spot on the track into places in the world. */
function frameAt({ x, z, yaw }: { x: number; z: number; yaw: number }) {
  const [dx, dz] = [Math.sin(yaw), Math.cos(yaw)]
  return (left: number, y: number, ahead: number): Corner => [x + dz * left + dx * ahead, y, z - dx * left + dz * ahead]
}

/** The chequered line, and a box for each car. */
function marksOf(track: RaceTrack, path: TrackPath): Pieces {
  const pieces = new Pieces()
  const flat = (at: ReturnType<typeof frameAt>, color: number, left: number, right: number, from: number, to: number) =>
    pieces.add(color, at(left, PAINT_TOP, from), at(right, PAINT_TOP, from), at(right, PAINT_TOP, to), at(left, PAINT_TOP, to))
  const start = frameAt(placeOnTrack(path, 0))
  const across = Math.round((path.width - LINE * 2) / CHECK)
  const size = (path.width - LINE * 2) / across
  for (let column = 0; column < across; column++) {
    for (let row = 0; row < 3; row++) {
      const right = LINE - path.width / 2 + column * size
      flat(start, (row + column) % 2 ? WHITE : DARK, right + size, right, row * size, (row + 1) * size)
    }
  }
  for (const place of startingGrid(track)) {
    const at = frameAt(place)
    flat(at, WHITE, 1.6, -1.6, 2.6, 2.75)
    for (const side of [1.6, -1.45]) flat(at, WHITE, side, side - 0.15, 1.2, 2.6)
  }
  return pieces
}

/** The board across the track at the start line, on two posts. */
function gateOf(path: TrackPath): Pieces {
  const pieces = new Pieces()
  const at = frameAt(placeOnTrack(path, 0))
  const box = (color: number, right: number, left: number, bottom: number, top: number, back: number, front: number) => {
    pieces.add(color, at(left, bottom, back), at(right, bottom, back), at(right, top, back), at(left, top, back))
    pieces.add(color, at(right, bottom, front), at(left, bottom, front), at(left, top, front), at(right, top, front))
    pieces.add(color, at(left, bottom, front), at(left, bottom, back), at(left, top, back), at(left, top, front))
    pieces.add(color, at(right, bottom, back), at(right, bottom, front), at(right, top, front), at(right, top, back))
    pieces.add(color, at(left, top, back), at(right, top, back), at(right, top, front), at(left, top, front))
    pieces.add(color, at(right, bottom, back), at(left, bottom, back), at(left, bottom, front), at(right, bottom, front))
  }
  const reach = path.width / 2 + KERB + POST
  const { bottom, height, depth } = BOARD
  const top = bottom + height
  for (const side of [-reach, reach]) box(GREY, side - POST / 2, side + POST / 2, 0, top, -POST / 2, POST / 2)
  box(DARK, POST / 2 - reach, reach - POST / 2, bottom, top, -depth / 2, depth / 2)
  // White squares just in front of the dark board, on both sides.
  const wide = reach * 2 - POST
  const columns = Math.round(wide / CHECK)
  const [w, h] = [wide / columns, height / 2]
  for (let column = 0; column < columns; column++) {
    const right = -wide / 2 + column * w
    const low = bottom + (column % 2) * h
    const [back, front] = [-depth / 2 - 0.02, depth / 2 + 0.02]
    pieces.add(WHITE, at(right + w, low, back), at(right, low, back), at(right, low + h, back), at(right + w, low + h, back))
    pieces.add(WHITE, at(right, low, front), at(right + w, low, front), at(right + w, low + h, front), at(right, low + h, front))
  }
  return pieces
}
