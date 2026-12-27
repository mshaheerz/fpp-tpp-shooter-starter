import { CATALOG, defaultReactive, defaultScale, isRoadTile, REACTIVE_HP, ROAD_TILE_Y } from '../../studio/catalog'
import type { EnemySpawn, MapLayout, PatrolRoute, PropSpawn, RaceTrack, SoftSpawn, Vec3 } from '../layoutTypes'
import { findOnTrack, trackPath } from '../raceTrack'
import { VEHICLE_KINDS } from '../../vehicle/kinds'
import { centered, contains, footprintOf, type BoundsOf, type Footprint, type ModelBounds } from './geometry'

/**
 * Builds maps from short lists of steps, so an AI or script can make them
 * without a mouse. The steps are explained in `guide.ts`.
 */

export type Point = [x: number, z: number]
/** Two opposite corners. */
export type Area = [x1: number, z1: number, x2: number, z2: number]
type Side = 'north' | 'south' | 'east' | 'west'

interface PropOptions {
  y?: number
  /** Degrees, counterclockwise seen from above. */
  turn?: number | 'random'
  /** Turn the front towards this point. */
  face?: Point
  /** 1 is life size. */
  size?: number
  onShot?: 'nothing' | 'crate' | 'barrel' | 'target'
  health?: number
}

interface EnemyOptions {
  face?: Point
  turn?: number
  health?: number
  territory?: number
}

export type Step =
  | { do: 'clear'; what?: 'props' | 'enemies' | 'routes' | 'soft' | 'all'; prop?: string; area?: Area }
  | { do: 'player'; at: Point; y?: number }
  | ({ do: 'place'; prop: string; at: Point | Point[] } & PropOptions)
  | ({ do: 'line'; prop: string; from: Point; to: Point; gap?: number } & Omit<PropOptions, 'turn' | 'face'>)
  | ({ do: 'box'; prop: string; area: Area; open?: Side[]; opening?: number; gap?: number } & Omit<PropOptions, 'turn' | 'face'>)
  | ({ do: 'scatter'; prop: string | string[]; area: Area; count: number; spacing?: number; seed?: number; onRoads?: boolean } & PropOptions)
  | { do: 'road'; points: Point[] }
  | ({ do: 'soft'; at: Point | Point[]; turn?: number } & Omit<SoftSpawn, 'x' | 'z' | 'rotY'>)
  | { do: 'track'; points: Point[]; width?: number; cars?: number }
  | { do: 'park'; vehicle: string; at: Point; face?: Point; turn?: number }
  | ({ do: 'enemy'; at: Point; y?: number; patrol?: Point[] } & EnemyOptions)
  | ({ do: 'enemies'; area: Area; count: number; spacing?: number; seed?: number } & EnemyOptions)

type StepOf<K extends Step['do']> = Extract<Step, { do: K }>

/** A mistake in the steps, worded for whoever wrote them. */
export class StepError extends Error {}

export interface BuildResult {
  layout: MapLayout
  /** Things that worked out differently than asked. */
  notes: string[]
}

const RADIANS = Math.PI / 180
const QUARTER = Math.PI / 2
/** Where spawns and route points are put above the ground. */
const SPAWN_Y = 0.5
const MAX_PROPS_PER_STEP = 2000
const MAX_CARS = 12
const ROAD_ASSET = (model: string) => `roads/Models/GLB format/${model}.glb`
/** Road tiles are 1 unit wide. */
const ROAD_TILE = defaultScale(ROAD_ASSET('road-straight'))

const isRoad = (asset: string) => asset.includes('/road-')

const round = (value: number) => Math.round(value * 1000) / 1000 || 0

// ── Finding props ───────────────────────────────────────────────────────────

export const ASSETS = Object.values(CATALOG).flat().map(({ asset }) => asset)
const fileName = (asset: string) => asset.split('/').pop()!.replace(/\.glb$/, '')
const kitName = (asset: string) => asset.split('/')[0]

/** The short name of a prop in steps: `crate`, or `kit/crate` if two kits have one. */
export function propName(asset: string): string {
  const name = fileName(asset)
  return ASSETS.filter((other) => fileName(other) === name).length > 1 ? `${kitName(asset)}/${name}` : name
}

const PROPS = new Map(ASSETS.map((asset) => [propName(asset), asset]))

function findAsset(name: unknown): string {
  if (typeof name !== 'string') throw new StepError('"prop" must be the name of a prop')
  const asset = PROPS.get(name) ?? ASSETS.find((candidate) => candidate === name || `${kitName(candidate)}/${fileName(candidate)}` === name)
  if (asset) return asset
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word.length > 2)
  const similar = [...PROPS.keys()].filter((known) => words.some((word) => known.includes(word))).slice(0, 8)
  throw new StepError(`there is no prop "${name}".${similar.length ? ` Did you mean: ${similar.join(', ')}?` : ''}`)
}

// ── Building ────────────────────────────────────────────────────────────────

/** Apply steps to a copy of a layout. Throws a `StepError` and changes nothing if one is wrong. */
export function applySteps(original: MapLayout, steps: unknown, boundsOf: BoundsOf): BuildResult {
  if (!Array.isArray(steps)) throw new StepError('The steps must be a JSON list, like [{"do": "player", "at": [0, 0]}].')
  const builder = new Builder(structuredClone(original), boundsOf)
  steps.forEach((step, index) => {
    const label = `Step ${index + 1}${typeof step?.do === 'string' ? ` (${step.do})` : ''}`
    try {
      builder.run(step, label)
    } catch (error) {
      throw error instanceof StepError ? new StepError(`${label}: ${error.message}`) : error
    }
  })
  return builder.finish()
}

class Builder {
  private readonly props: PropSpawn[]
  private readonly enemies: EnemySpawn[]
  private routes: PatrolRoute[]
  private soft: SoftSpawn[]
  private readonly notes: string[] = []
  /** Footprints of `props`, worked out once each. */
  private readonly footprints = new Map<PropSpawn, Footprint>()

  constructor(private readonly layout: MapLayout, private readonly boundsOf: BoundsOf) {
    this.props = layout.props ?? []
    this.enemies = layout.enemies ?? []
    this.routes = layout.waypoints ?? []
    this.soft = layout.soft ?? []
  }

  finish(): BuildResult {
    const { layout, props, enemies, routes, soft, notes } = this
    const lists = { enemies, waypoints: routes, props, soft }
    for (const key of ['enemies', 'waypoints', 'props', 'soft'] as const) {
      delete layout[key]
      if (lists[key].length) Object.assign(layout, { [key]: lists[key] })
    }
    return { layout, notes }
  }

  run(step: Step, label: string) {
    const kind = step?.do
    switch (kind) {
      case 'clear': return this.clear(checked(step, ['what', 'prop', 'area']))
      case 'player': {
        const { at, y } = checked(step, ['at', 'y'])
        this.layout.playerSpawn = spot(point(at, 'at'), optionalNumber(y, 'y'))
        return
      }
      case 'place': return this.place(checked(step, ['prop', 'at', 'turn', 'face', ...PROP_FIELDS]))
      case 'line': {
        const { from, to } = checked(step, ['prop', 'from', 'to', 'gap', ...PROP_FIELDS])
        return this.line(step, point(from, 'from'), point(to, 'to'))
      }
      case 'box': return this.box(checked(step, ['prop', 'area', 'open', 'opening', 'gap', ...PROP_FIELDS]))
      case 'scatter': return this.scatter(checked(step, ['prop', 'area', 'count', 'spacing', 'seed', 'onRoads', 'turn', 'face', ...PROP_FIELDS]), label)
      case 'road': return this.road(checked(step, ['points']))
      case 'soft': return this.addSoft(checked(step, ['kind', 'at', 'y', 'turn', 'height', 'size', 'length', 'color']))
      case 'track': return this.track(checked(step, ['points', 'width', 'cars']))
      case 'park': return this.park(checked(step, ['vehicle', 'at', 'face', 'turn']))
      case 'enemy': return this.enemy(checked(step, ['at', 'y', 'patrol', ...ENEMY_FIELDS]))
      case 'enemies': return this.scatterEnemies(checked(step, ['area', 'count', 'spacing', 'seed', ...ENEMY_FIELDS]), label)
      default:
        throw new StepError(`"do" must be one of clear, player, place, line, box, scatter, road, track, park, soft, enemy, enemies; not ${JSON.stringify(kind)}`)
    }
  }

  // ── Props ─────────────────────────────────────────────────────────────────

  private place(step: StepOf<'place'>) {
    const spots = (Array.isArray(step.at) && Array.isArray(step.at[0]) ? step.at : [step.at]) as Point[]
    const random = createRandom(this.props.length)
    for (const at of spots) this.add(step.prop, point(at, 'at'), step, turnTo(step, point(at, 'at'), findAsset(step.prop), random))
  }

  private add(name: string, [x, z]: Point, options: PropOptions, rotY: number) {
    const asset = findAsset(name)
    const { onShot, health, size } = options
    if (onShot !== undefined && !['nothing', 'crate', 'barrel', 'target'].includes(onShot)) {
      throw new StepError('"onShot" must be nothing, crate, barrel or target')
    }
    const reactive = onShot === undefined ? defaultReactive(asset) : onShot === 'nothing' ? undefined : onShot
    const y = optionalNumber(options.y, 'y') ?? (isRoadTile(asset) ? ROAD_TILE_Y : 0)
    const scale = defaultScale(asset) * (optionalNumber(size, 'size', 0.05) ?? 1)
    const prop = centered({ asset, x, y, z, rotY, scale }, this.modelBounds(asset))
    const hp = optionalNumber(health, 'health', 1)
    this.props.push({
      asset, x: round(prop.x), y: round(y), z: round(prop.z), rotY: round(rotY), scale: round(scale),
      ...(reactive && { reactive, hp: hp ?? REACTIVE_HP[reactive] }),
    })
  }

  /** Copies end to end between two points, evenly spread so that both ends are met. */
  private line(step: Omit<StepOf<'line'>, 'do' | 'from' | 'to'>, from: Point, to: Point) {
    const asset = findAsset(step.prop)
    const { min, max } = this.modelBounds(asset)
    const scale = defaultScale(asset) * (step.size ?? 1)
    const [width, depth] = [(max[0] - min[0]) * scale, (max[2] - min[2]) * scale]
    const [dx, dz] = [to[0] - from[0], to[1] - from[1]]
    const distance = Math.hypot(dx, dz)
    if (distance < 0.1) throw new StepError('"from" and "to" are the same place')
    // Models are longer along x or z; lay the long side along the line.
    const rotY = width >= depth ? Math.atan2(-dz, dx) : Math.atan2(dx, dz)
    const length = Math.max(width, depth) + (optionalNumber(step.gap, 'gap') ?? 0)
    if (length < 0.1) throw new StepError('"gap" is too small')
    const count = Math.max(1, Math.ceil(distance / length - 0.05))
    limitCount(count)
    for (let i = 0; i < count; i++) {
      const part = (i + 0.5) / count
      this.add(step.prop, [from[0] + dx * part, from[1] + dz * part], step, rotY)
    }
  }

  private box(step: StepOf<'box'>) {
    const [x1, z1, x2, z2] = area(step.area)
    const open = step.open ?? []
    const sides: Record<Side, [Point, Point]> = {
      north: [[x1, z1], [x2, z1]],
      south: [[x1, z2], [x2, z2]],
      west: [[x1, z1], [x1, z2]],
      east: [[x2, z1], [x2, z2]],
    }
    if (!Array.isArray(open) || !open.every((side) => side in sides)) throw new StepError('"open" must be a list of north, south, east, west')
    const opening = optionalNumber(step.opening, 'opening', 1) ?? 8
    for (const [side, [from, to]] of Object.entries(sides) as [Side, [Point, Point]][]) {
      if (!open.includes(side)) {
        this.line(step, from, to)
        continue
      }
      const length = Math.hypot(to[0] - from[0], to[1] - from[1])
      const part = (length - opening) / 2 / length
      // An opening as wide as the side leaves the whole side out.
      if (part * length < 1) continue
      const at = (t: number): Point => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]
      this.line(step, from, at(part))
      this.line(step, at(1 - part), to)
    }
  }

  private scatter(step: StepOf<'scatter'>, label: string) {
    const names = [step.prop].flat()
    if (!names.length) throw new StepError('"prop" is an empty list')
    const random = createRandom(optionalNumber(step.seed, 'seed') ?? 1)
    const spacing = optionalNumber(step.spacing, 'spacing', 0) ?? 1
    // The widest prop decides, so that any of them fits anywhere.
    const reach = Math.max(...names.map((name) => {
      const asset = findAsset(name)
      const { min, max } = this.modelBounds(asset)
      return (Math.hypot(max[0] - min[0], max[2] - min[2]) / 2) * defaultScale(asset) * (step.size ?? 1)
    }))
    const spots = this.freeSpots(area(step.area), count(step.count), reach + spacing, reach * 2 + spacing, random, label, step.onRoads === true)
    for (const at of spots) {
      const name = names[Math.floor(random() * names.length)]
      this.add(name, at, step, turnTo({ turn: step.face ? undefined : 'random', ...step }, at, findAsset(name), random))
    }
  }

  // ── Roads ─────────────────────────────────────────────────────────────────

  /** Lay road tiles along the points, and join them to the roads that are there. */
  private road({ points }: StepOf<'road'>) {
    if (!Array.isArray(points) || points.length < 2) throw new StepError('"points" needs at least two points')
    const cells = new Map<string, Point>()
    const key = ([x, z]: Point) => `${Math.round(x / ROAD_TILE)},${Math.round(z / ROAD_TILE)}`
    const oldTiles = this.props.filter((prop) => /\/road-(straight|crossroad|intersection)\.glb$/.test(prop.asset))
    for (const tile of oldTiles) {
      const { x, z } = this.footprint(tile)
      const [snapX, snapZ] = [snapToTile(x), snapToTile(z)]
      // Roads off the grid can't be joined, so leave them alone.
      if (Math.hypot(snapX - x, snapZ - z) < 0.5 && Math.abs((tile.scale ?? 1) - ROAD_TILE) < 0.01) cells.set(key([x, z]), [snapX, snapZ])
    }
    const joined = new Set(cells.keys())
    const corners = points.map((value, i) => point(value, `points[${i}]`).map(snapToTile) as Point)
    for (let i = 1; i < corners.length; i++) {
      const [[x1, z1], [x2, z2]] = [corners[i - 1], corners[i]]
      if (x1 !== x2 && z1 !== z2) throw new StepError(`the road from ${points[i - 1]} to ${points[i]} is diagonal. Roads run along x or z; add a corner point`)
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(z2 - z1)) / ROAD_TILE
      limitCount(steps)
      for (let step = 0; step <= steps; step++) {
        const cell: Point = [x1 + Math.sign(x2 - x1) * step * ROAD_TILE, z1 + Math.sign(z2 - z1) * step * ROAD_TILE]
        cells.set(key(cell), cell)
      }
    }
    this.remove((prop) => {
      if (!oldTiles.includes(prop)) return false
      const { x, z } = this.footprint(prop)
      return joined.has(key([x, z]))
    })
    for (const cell of cells.values()) {
      const has = (dx: number, dz: number) => cells.has(key([cell[0] + dx * ROAD_TILE, cell[1] + dz * ROAD_TILE]))
      const [tile, rotY] = roadTile(has(1, 0), has(-1, 0), has(0, 1), has(0, -1))
      this.add(propName(ROAD_ASSET(tile)), cell, {}, rotY)
    }
  }

  // ── Soft things ───────────────────────────────────────────────────────────

  private addSoft({ kind, at, y, turn, height, size, length, color }: StepOf<'soft'>) {
    if (!SOFT_KINDS.includes(kind)) throw new StepError(`"kind" must be one of ${SOFT_KINDS.join(', ')}`)
    const hangs = kind === 'rope' || kind === 'swing' || kind === 'punchbag'
    if (hangs && y === undefined) throw new StepError(`a ${kind} needs "y", the height it hangs from`)
    if (color !== undefined && color !== 'red' && color !== 'blue') throw new StepError('"color" must be red or blue')
    if (size !== undefined && !(Array.isArray(size) && size.length === 2 && size.every((side) => side >= 1 && side <= 10))) {
      throw new StepError('"size" must be [width, depth], from 1 to 10 m')
    }
    const spots = (Array.isArray(at) && Array.isArray(at[0]) ? at : [at]) as Point[]
    for (const [x, z] of spots.map((value) => point(value, 'at'))) {
      this.soft.push({
        kind, x: round(x), y: round(optionalNumber(y, 'y') ?? 0), z: round(z), rotY: round((optionalNumber(turn, 'turn') ?? 0) * RADIANS),
        height: optionalNumber(height, 'height', 1.9), size, length: optionalNumber(length, 'length', 0.4), color,
      })
    }
  }

  // ── Racing ────────────────────────────────────────────────────────────────

  private park({ vehicle, at, face, turn }: StepOf<'park'>) {
    const { raceTrack } = this.layout
    if (!raceTrack) throw new StepError('Vehicles are parked beside a race track. Lay one with "track" first')
    const names = VEHICLE_KINDS.map(({ model }) => model as string)
    if (!names.includes(vehicle)) throw new StepError(`"vehicle" must be one of ${names.join(', ')}`)
    const [x, z] = point(at, 'at')
    const [tx, tz] = face ? point(face, 'face') : [x, z + 1]
    const rotY = face ? Math.atan2(tx - x, tz - z) : (optionalNumber(turn, 'turn') ?? 0) * RADIANS
    raceTrack.parked = [...(raceTrack.parked ?? []).filter((other) => Math.hypot(other.x - x, other.z - z) > 1), { vehicle, x, z, rotY }]
  }

  private track({ points, width, cars }: StepOf<'track'>) {
    if (!Array.isArray(points) || points.length < 4) throw new StepError('"points" needs at least four points')
    if (cars !== undefined && (!Number.isInteger(cars) || cars < 0 || cars > MAX_CARS)) throw new StepError(`"cars" must be a whole number up to ${MAX_CARS}`)
    const track: RaceTrack = {
      points: points.map((value, i) => point(value, `points[${i}]`)),
      width: optionalNumber(width, 'width', 5),
      cars,
      parked: this.layout.raceTrack?.parked,
    }
    this.layout.raceTrack = track
    const path = trackPath(track)
    const sharpest = 1 / Math.max(...path.points.map(({ bend }) => Math.abs(bend)))
    this.notes.push(`The track is ${Math.round(path.length)} m long. Its sharpest bend has a radius of ${sharpest.toFixed(1)} m.`)
    if (sharpest < path.width / 2 + 2) this.notes.push('That bend is too sharp for the width: the inner edge folds over itself.')
  }

  // ── Characters ────────────────────────────────────────────────────────────

  private enemy(step: StepOf<'enemy'>) {
    const at = point(step.at, 'at')
    let patrolId: number | undefined
    if (step.patrol !== undefined) {
      if (!Array.isArray(step.patrol) || step.patrol.length < 2) throw new StepError('"patrol" needs at least two points')
      patrolId = Math.max(0, ...this.routes.map(({ id }) => id)) + 1
      this.routes.push({ id: patrolId, points: step.patrol.map((value, i) => spot(point(value, `patrol[${i}]`))) })
    }
    this.addEnemy(at, step, patrolId, optionalNumber(step.y, 'y'))
  }

  private scatterEnemies(step: StepOf<'enemies'>, label: string) {
    const random = createRandom(optionalNumber(step.seed, 'seed') ?? 1)
    const spacing = optionalNumber(step.spacing, 'spacing', 0) ?? 3
    for (const at of this.freeSpots(area(step.area), count(step.count), 0.8, spacing, random, label, true)) this.addEnemy(at, step)
  }

  private addEnemy(at: Point, step: EnemyOptions, patrolId?: number, y?: number) {
    const { x, y: height, z } = spot(at, y)
    const rotY = step.face ? facing(at, point(step.face, 'face')) : (optionalNumber(step.turn, 'turn') ?? 0) * RADIANS
    const hp = optionalNumber(step.health, 'health', 1)
    const territoryRadius = optionalNumber(step.territory, 'territory', 1)
    this.enemies.push({
      x, y: height, z, rotY: round(rotY),
      ...(patrolId && { patrolId }), ...(hp && { hp }), ...(territoryRadius && { territoryRadius }),
    })
  }

  // ── Removing ──────────────────────────────────────────────────────────────

  private clear(step: StepOf<'clear'>) {
    const what = step.what ?? (step.prop ? 'props' : 'all')
    if (!['props', 'enemies', 'routes', 'soft', 'all'].includes(what)) throw new StepError('"what" must be props, enemies, routes, soft or all')
    const asset = step.prop === undefined ? null : findAsset(step.prop)
    const box = step.area === undefined ? null : area(step.area)
    if (what === 'all' && !box) delete this.layout.raceTrack
    const inArea = (x: number, z: number) => !box || (x >= box[0] && z >= box[1] && x <= box[2] && z <= box[3])
    if (what === 'props' || what === 'all') {
      this.remove((prop) => {
        if (asset && prop.asset !== asset) return false
        const { x, z } = box ? this.footprint(prop) : prop
        return inArea(x, z)
      })
    }
    if (what === 'soft' || what === 'all') this.soft = this.soft.filter(({ x, z }) => !inArea(x, z))
    if (what === 'enemies' || what === 'all') {
      const kept = this.enemies.filter(({ x, z }) => !inArea(x, z))
      this.enemies.splice(0, Infinity, ...kept)
    }
    if (what === 'routes' || what === 'all') {
      this.routes = this.routes.filter(({ points }) => !points.every(({ x, z }) => inArea(x, z)))
      for (const enemy of this.enemies) {
        if (!this.routes.some(({ id }) => id === enemy.patrolId)) delete enemy.patrolId
      }
    }
  }

  private remove(isRemoved: (prop: PropSpawn) => boolean) {
    const kept = this.props.filter((prop) => !isRemoved(prop))
    this.props.length = 0
    // Not `push(...kept)`, which fails on very long lists.
    for (const prop of kept) this.props.push(prop)
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  private modelBounds(asset: string): ModelBounds {
    const bounds = this.boundsOf(asset)
    if (!bounds) throw new StepError(`the model of "${propName(asset)}" could not be read`)
    return bounds
  }

  private footprint(prop: PropSpawn): Footprint {
    let footprint = this.footprints.get(prop)
    if (!footprint) {
      footprint = footprintOf(prop, this.boundsOf(prop.asset) ?? { min: [0, 0, 0], max: [0, 0, 0] })
      this.footprints.set(prop, footprint)
    }
    return footprint
  }

  /** Random spots away from solid props, spawns and each other. */
  private freeSpots([x1, z1, x2, z2]: Area, wanted: number, margin: number, spacing: number, random: () => number, label: string, onRoads: boolean): Point[] {
    const solids = this.props
      .map((prop) => ({ footprint: this.footprint(prop), isRoad: isRoad(prop.asset) }))
      .filter(({ footprint, isRoad }) => (isRoad ? !onRoads : footprint.top > 0.3))
    const { playerSpawn, raceTrack } = this.layout
    const path = raceTrack && trackPath(raceTrack)
    const people: { x: number; z: number }[] = [...this.enemies, ...(playerSpawn ? [playerSpawn] : [])]
    const spots: Point[] = []
    for (let tries = 0; spots.length < wanted && tries < wanted * 60; tries++) {
      const x = round(x1 + random() * (x2 - x1))
      const z = round(z1 + random() * (z2 - z1))
      const isFree =
        spots.every((other) => Math.hypot(other[0] - x, other[1] - z) >= spacing) &&
        people.every((person) => Math.hypot(person.x - x, person.z - z) >= margin) &&
        !solids.some(({ footprint, isRoad }) => contains(footprint, x, z, isRoad ? 0.5 : margin)) &&
        !(path && !onRoads && findOnTrack(path, x, z).off < path.width / 2 + margin)
      if (isFree) spots.push([x, z])
    }
    if (spots.length < wanted) this.notes.push(`${label}: only ${spots.length} of ${wanted} fit in the area.`)
    return spots
  }
}

/** The tile and turn for a road cell with roads to the east, west, south and north. */
function roadTile(east: boolean, west: boolean, south: boolean, north: boolean): [string, number] {
  const count = [east, west, south, north].filter(Boolean).length
  // At turn 0 the side road of the T goes south.
  if (count === 3) return ['road-intersection', !north ? 0 : !west ? QUARTER : !south ? Math.PI : -QUARTER]
  // There is no corner tile, and a crossroad joins on every side.
  if (count === 4 || ((east || west) && (south || north))) return ['road-crossroad', 0]
  return ['road-straight', south || north ? QUARTER : 0]
}

const snapToTile = (value: number) => Math.round(value / ROAD_TILE) * ROAD_TILE

const spot = ([x, z]: Point, y = SPAWN_Y): Vec3 => ({ x: round(x), y: round(y), z: round(z) })

/** The turn at which +z, the front of characters and buildings, points at `to`. */
const facing = (from: Point, to: Point) => Math.atan2(to[0] - from[0], to[1] - from[1])

function turnTo({ turn, face }: PropOptions, at: Point, asset: string, random: () => number): number {
  // The front of targets is +x.
  if (face) return facing(at, point(face, 'face')) - (asset.includes('target-') ? QUARTER : 0)
  if (turn === 'random') return random() * Math.PI * 2
  return (optionalNumber(turn, 'turn') ?? 0) * RADIANS
}

/** The same numbers for the same seed, so building again gives the same map. */
function createRandom(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), state | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

// ── Checking what was written ───────────────────────────────────────────────

const PROP_FIELDS = ['y', 'size', 'onShot', 'health']
const SOFT_KINDS: SoftSpawn['kind'][] = ['flag', 'net', 'pennants', 'washing', 'windsock', 'rope', 'swing', 'punchbag', 'bag', 'tyre', 'ball']
const ENEMY_FIELDS = ['face', 'turn', 'health', 'territory']

/** The step itself, once all its fields are known ones. */
function checked<T extends Step>(step: T, fields: string[]): T {
  const unknown = Object.keys(step).find((key) => key !== 'do' && !fields.includes(key))
  if (unknown) throw new StepError(`"${unknown}" is not a setting of this step. It has: ${fields.join(', ')}`)
  return step
}

function point(value: unknown, name: string): Point {
  if (Array.isArray(value) && value.length === 2 && value.every(Number.isFinite)) return value as Point
  throw new StepError(`"${name}" must be a point [x, z]${Array.isArray(value) && value.length === 3 ? '. Set the height with "y"' : ''}`)
}

function area(value: unknown): Area {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(Number.isFinite)) throw new StepError('"area" must be two corners [x1, z1, x2, z2]')
  const [x1, z1, x2, z2] = value
  return [Math.min(x1, x2), Math.min(z1, z2), Math.max(x1, x2), Math.max(z1, z2)]
}

function optionalNumber(value: unknown, name: string, min = -Infinity): number | undefined {
  if (value === undefined) return undefined
  if (typeof value === 'number' && Number.isFinite(value) && value >= min) return value
  throw new StepError(`"${name}" must be a number${min > -Infinity ? `, at least ${min}` : ''}`)
}

function count(value: unknown): number {
  if (!Number.isInteger(value) || (value as number) < 1) throw new StepError('"count" must be a whole number, at least 1')
  limitCount(value as number)
  return value as number
}

function limitCount(value: number) {
  if (value > MAX_PROPS_PER_STEP) throw new StepError(`this would add ${Math.round(value)} things. The limit is ${MAX_PROPS_PER_STEP} per step`)
}
