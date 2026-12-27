import type { MapLayout } from '../layoutTypes'
import { placeOnTrack, trackPath } from '../raceTrack'
import { contains, footprintOf, type BoundsOf } from './geometry'
import { propName } from './steps'

const MAX_COLUMNS = 80
const LEGEND = 'P player, E enemy, 1-9 route points, # tall (over 2.2 m), + cover, T tree, = flat ground such as roads, . empty'

/** What is on a map, in words. */
export function summarize({ playerSpawn, raceTrack, enemies = [], waypoints = [], props = [], soft = [] }: MapLayout): string {
  const counts = new Map<string, number>()
  for (const { asset } of props) counts.set(propName(asset), (counts.get(propName(asset)) ?? 0) + 1)
  const list = [...counts].sort((a, b) => b[1] - a[1]).map(([name, count]) => `${count} ${name}`)
  const softKinds = [...new Set(soft.map(({ kind }) => kind))].map((kind) => `${soft.filter((thing) => thing.kind === kind).length} ${kind}`)
  return [
    `Player: ${playerSpawn ? `at ${playerSpawn.x}, ${playerSpawn.z}` : 'no spawn'}`,
    `Enemies: ${enemies.length}, routes: ${waypoints.length}`,
    ...(soft.length ? [`Soft things: ${soft.length} (${softKinds.join(', ')})`] : []),
    ...(raceTrack ? [`Race track: ${Math.round(trackPath(raceTrack).length)} m, ${raceTrack.cars ?? 0} cars at the start, ${raceTrack.parked?.length ?? 0} vehicles beside it`] : []),
    `Props: ${props.length}${list.length ? ` (${list.join(', ')})` : ''}`,
  ].join('\n')
}

/** The map from above as text, for those who can't look at a picture. */
export function drawMap(layout: MapLayout, boundsOf: BoundsOf, playArea: number): string {
  const { playerSpawn, enemies = [], waypoints = [], props = [] } = layout
  const cell = Math.max(2, Math.ceil((playArea * 2) / MAX_COLUMNS))
  const half = Math.ceil(playArea / cell)
  const size = half * 2 + 1
  const grid = Array.from({ length: size }, () => Array<string>(size).fill('.'))
  const rank = '.=+T#'
  const mark = (row: number, column: number, symbol: string) => {
    if (row < 0 || column < 0 || row >= size || column >= size) return
    // The most important thing in a cell is shown.
    if (rank.indexOf(symbol) > rank.indexOf(grid[row][column])) grid[row][column] = symbol
  }
  const index = (value: number) => Math.round(value / cell) + half

  for (const prop of props) {
    const bounds = boundsOf(prop.asset)
    if (!bounds) continue
    const footprint = footprintOf(prop, bounds)
    const height = footprint.top - Math.max(0, footprint.bottom)
    const symbol = prop.asset.includes('tree') ? 'T' : height < 0.6 ? '=' : height > 2.2 ? '#' : '+'
    mark(index(footprint.z), index(footprint.x), symbol)
    const reach = Math.hypot(footprint.halfX, footprint.halfZ)
    for (let row = index(footprint.z - reach); row <= index(footprint.z + reach); row++) {
      for (let column = index(footprint.x - reach); column <= index(footprint.x + reach); column++) {
        if (contains(footprint, (column - half) * cell, (row - half) * cell, cell * 0.25)) mark(row, column, symbol)
      }
    }
  }
  if (layout.raceTrack) {
    const path = trackPath(layout.raceTrack)
    for (let along = 0; along < path.length; along += cell / 2) {
      for (let off = -path.width / 2; off <= path.width / 2; off += cell / 2) {
        const { x, z } = placeOnTrack(path, along, off)
        mark(index(z), index(x), '=')
      }
    }
  }
  const put = ({ x, z }: { x: number; z: number }, symbol: string) => {
    const row = grid[index(z)]
    if (row && index(x) in row) row[index(x)] = symbol
  }
  for (const { points } of waypoints) points.forEach((point, i) => put(point, String(Math.min(9, i + 1))))
  for (const enemy of enemies) put(enemy, 'E')
  if (playerSpawn) put(playerSpawn, 'P')

  // Leave out the empty edges.
  const isUsed = (symbols: string[]) => symbols.some((symbol) => symbol !== '.')
  const used = [...grid.keys()].filter((i) => isUsed(grid[i]) || isUsed(grid.map((row) => row[i])))
  const [first, last] = used.length ? [used[0], used.at(-1)!] : [0, size - 1]
  const rows = grid.slice(first, last + 1).map((row, i) =>
    `${String((first + i - half) * cell).padStart(5)} ${row.slice(first, last + 1).join('')}`)
  const edge = `x from ${(first - half) * cell} (west, left) to ${(last - half) * cell} (east, right); z is on the left, north is up. One character is ${cell} m. Characters can walk up to ${playArea} m from the middle.`
  return [edge, LEGEND, ...rows].join('\n')
}
