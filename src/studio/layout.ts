import type { EnemySpawn, MapLayout, PropSpawn, Vec3 } from '../maps/layoutTypes'
import { Entity, type EntityData, type EntityKind } from './entity'
import { state } from './state'

/** Converts between the entities in the editor and the game's layout files. */

const round = (value: number) => Number(value.toFixed(3))
const position = ({ data: { x, y, z } }: Entity): Vec3 => ({ x: round(x), y: round(y), z: round(z) })

/** The patrol routes and their points, in walking order. */
export function getRoutes(): Map<number, Entity[]> {
  const routes = new Map<number, Entity[]>()
  for (const entity of state.entities) {
    if (entity.data.kind !== 'waypoint') continue
    const id = entity.data.routeId!
    const route = routes.get(id)
    if (route) route.push(entity)
    else routes.set(id, [entity])
  }
  return routes
}

export const newRouteId = () => Math.max(0, ...getRoutes().keys()) + 1

/** `sources` is filled with the entity behind each object in the layout. */
export function buildLayout(sources?: Map<object, Entity>): MapLayout {
  const layout: MapLayout = { version: 1, mapId: state.mapId }
  const enemies: EnemySpawn[] = []
  const props: PropSpawn[] = []
  const from = <T extends object>(entity: Entity, part: T): T => {
    sources?.set(part, entity)
    return part
  }
  for (const entity of state.entities) {
    const { kind, rotY, scale, asset, desiredHeight, reactive, hp, patrolId, territoryRadius } = entity.data
    if (kind === 'playerSpawn') layout.playerSpawn = from(entity, position(entity))
    if (kind === 'enemySpawn') {
      enemies.push(from(entity, { ...position(entity), rotY: round(rotY), patrolId, hp, territoryRadius }))
    }
    if (kind === 'prop') {
      props.push(from(entity, {
        asset: asset!, ...position(entity), rotY: round(rotY), scale: round(scale), desiredHeight,
        ...(reactive && { reactive, hp }),
      }))
    }
  }
  if (state.raceTrack) layout.raceTrack = state.raceTrack
  const waypoints = [...getRoutes()].map(([id, points]) => ({ id, points: points.map((point) => from(point, position(point))) }))
  if (enemies.length) layout.enemies = enemies
  if (waypoints.length) layout.waypoints = waypoints
  if (props.length) layout.props = props
  if (state.soft?.length) layout.soft = state.soft
  return layout
}

export const buildLayoutText = () => JSON.stringify(buildLayout(), null, 2) + '\n'

/** Read a layout file. Throws an error with a message for the user if it is broken. */
export function parseLayout(text: string): MapLayout {
  let layout: MapLayout
  try {
    layout = JSON.parse(text)
  } catch {
    throw new Error('This is not valid JSON.')
  }
  if (!layout || typeof layout !== 'object' || !layout.version) throw new Error('This is not a map layout.')

  const { playerSpawn, enemies = [], waypoints = [], props = [] } = layout
  if (![enemies, waypoints, props].every(Array.isArray) || !waypoints.every((route) => Array.isArray(route?.points))) {
    throw new Error('A list in this layout is damaged.')
  }
  const placed = [...(playerSpawn ? [playerSpawn] : []), ...enemies, ...props, ...waypoints.flatMap(({ points }) => points)]
  if (!placed.every((item) => Number.isFinite(item?.x) && Number.isFinite(item.z))) {
    throw new Error('Something in this layout has no position.')
  }
  if (!props.every(({ asset }) => typeof asset === 'string')) throw new Error('A prop in this layout has no asset.')
  return layout
}

export function createEntities({ playerSpawn, enemies = [], waypoints = [], props = [] }: MapLayout): Entity[] {
  // `id` is left out on purpose: entities number themselves.
  const create = (kind: EntityKind, spot: Partial<EntityData> & { x: number; z: number }) =>
    new Entity({ y: 0, rotY: 0, scale: 1, ...spot, kind, id: undefined })
  return [
    ...(playerSpawn ? [create('playerSpawn', playerSpawn)] : []),
    ...enemies.map((enemy) => create('enemySpawn', enemy)),
    ...waypoints.flatMap(({ id, points }) => points.map((point) => create('waypoint', { ...point, routeId: id }))),
    // Older layouts have spaces in asset paths written as %20.
    ...props.map((prop) => create('prop', { ...prop, asset: prop.asset.replaceAll('%20', ' ') })),
  ]
}
