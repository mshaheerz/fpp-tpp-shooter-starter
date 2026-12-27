import { CatmullRomCurve3, Vector3 } from 'three'
import type { RaceTrack } from './layoutTypes'

/** Where a race track runs. Shared by the game, the Studio and the map command. */

const USUAL_WIDTH = 10
/** Distance (m) between the points the track is made of. */
const STEP = 1.25
/** The first car stands this far (m) behind the start line, and the others behind it. */
const FIRST_CAR = 5
const CAR_GAP = 7
/** What stands at the start, from the front on. */
const GRID = ['race', 'sports', 'sedan', 'pickup']

export interface TrackPoint {
  x: number
  z: number
  /** The way it goes, with length 1. */
  dx: number
  dz: number
  /** How sharply it turns (1/m); more than 0 is to the left. */
  bend: number
}

export interface TrackPath {
  /** Evenly spread around the lap, beginning at the start line. */
  points: TrackPoint[]
  /** Length of a lap (m). */
  length: number
  width: number
}

/** The smooth way through the points of a track. */
export function trackPath({ points, width = USUAL_WIDTH }: RaceTrack): TrackPath {
  const curve = new CatmullRomCurve3(points.map(([x, z]) => new Vector3(x, 0, z)), true, 'centripetal')
  curve.arcLengthDivisions = points.length * 60
  const length = curve.getLength()
  const count = Math.round(length / STEP)
  const spots = Array.from({ length: count }, (_, i) => curve.getPointAt(i / count))
  const ways = spots.map((_, i) => spots[(i + 1) % count].clone().sub(spots[(i + count - 1) % count]).normalize())
  return {
    points: spots.map(({ x, z }, i) => {
      const [before, after] = [ways[(i + count - 2) % count], ways[(i + 2) % count]]
      return { x, z, dx: ways[i].x, dz: ways[i].z, bend: (before.x * -after.z + before.z * after.x) / ((4 * length) / count) }
    }),
    length,
    width,
  }
}

/** The place `off` metres to the left of the middle, `along` metres after the start line. */
export function placeOnTrack({ points, length }: TrackPath, along: number, off = 0): { x: number; z: number; yaw: number } {
  const count = points.length
  const { x, z, dx, dz } = points[((Math.round((along / length) * count) % count) + count) % count]
  return { x: x + dz * off, z: z - dx * off, yaw: Math.atan2(dx, dz) }
}

/** How far around the lap the place nearest to (x, z) is, and how far away from the middle (m). */
export function findOnTrack({ points, length }: TrackPath, x: number, z: number): { along: number; off: number } {
  let nearest = 0
  let best = Infinity
  points.forEach((point, i) => {
    const distance = (point.x - x) ** 2 + (point.z - z) ** 2
    if (distance < best) [nearest, best] = [i, distance]
  })
  return { along: (nearest / points.length) * length, off: Math.sqrt(best) }
}

export interface Stand {
  vehicle: string
  x: number
  z: number
  yaw: number
}

/** Where the cars wait: in pairs behind the start line. */
export function startingGrid(track: RaceTrack): Stand[] {
  const path = trackPath(track)
  return Array.from({ length: track.cars ?? 0 }, (_, i) => ({
    vehicle: GRID[i % GRID.length], ...placeOnTrack(path, -FIRST_CAR - i * CAR_GAP, (i % 2 ? -1 : 1) * path.width * 0.23),
  }))
}

/** All places with a vehicle: at the start, and beside the track. */
export function vehicleStands(track: RaceTrack): Stand[] {
  return [...startingGrid(track), ...(track.parked ?? []).map(({ vehicle, x, z, rotY }) => ({ vehicle, x, z, yaw: rotY }))]
}
