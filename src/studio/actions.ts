import * as THREE from 'three'
import { defaultReactive, defaultScale, isRoadTile, REACTIVE_HP, ROAD_TILE_Y } from './catalog'
import { Entity, type EntityData, type EntityKind } from './entity'
import { commit, setEntities } from './history'
import { getRoutes, newRouteId } from './layout'
import { getLoadedModel } from './models'
import { refresh } from './refresh'
import { primarySelection, state, toolAsset, type Tool } from './state'
import { floorBelow, snapped } from './view'

/** Everything the user can do to the map. Each function is one undo step. */

// ── Selection and tools ─────────────────────────────────────────────────────

export function select(entities: Iterable<Entity>) {
  state.selection = new Set(entities)
  refresh()
}

export function toggleSelected(entity: Entity) {
  if (!state.selection.delete(entity)) state.selection.add(entity)
  refresh()
}

export function setTool(tool: Tool | null) {
  state.tool = tool
  // Waypoints continue the selected route; other tools start clean.
  if (tool && !(tool === 'waypoint' && primarySelection()?.data.kind === 'waypoint')) state.selection.clear()
  refresh()
}

// ── Placing ─────────────────────────────────────────────────────────────────

function add(kind: EntityKind, { x, y, z }: THREE.Vector3, extra: Partial<EntityData> = {}): Entity {
  return new Entity({ kind, x, y, z, rotY: 0, scale: 1, ...extra })
}

/** Use the active tool at a point on the floor. */
export function placeAt(point: THREE.Vector3) {
  const asset = toolAsset()
  if (asset) return placeProps(asset, point)
  if (state.tool === 'waypoint') return placeWaypoint(point)
  if (state.tool === 'playerSpawn') {
    // A map has one player spawn, so placing it again moves it.
    const existing = state.entities.find(({ data }) => data.kind === 'playerSpawn')
    if (existing) {
      existing.update({ x: point.x, y: point.y, z: point.z })
      select([existing])
      commit()
      return
    }
  }
  if (state.tool === 'playerSpawn' || state.tool === 'enemySpawn') append([add(state.tool, point)])
}

function append(entities: Entity[]) {
  setEntities([...state.entities, ...entities])
  select(entities)
  commit()
}

function placeWaypoint(point: THREE.Vector3) {
  const last = primarySelection()
  const after = last?.data.kind === 'waypoint' ? last : null
  const waypoint = add('waypoint', point, { routeId: after?.data.routeId ?? newRouteId() })
  const index = after ? state.entities.indexOf(after) + 1 : state.entities.length
  setEntities([...state.entities.slice(0, index), waypoint, ...state.entities.slice(index)])
  select([waypoint])
  commit()
}

function propData(asset: string): Partial<EntityData> {
  const reactive = defaultReactive(asset)
  return { asset, scale: defaultScale(asset), ...(reactive && { reactive, hp: REACTIVE_HP[reactive] }) }
}

function placeProps(asset: string, center: THREE.Vector3) {
  if (isRoadTile(asset)) center.y = ROAD_TILE_Y
  const { on, count, radius, randomTurn, varySize } = state.scatter
  if (!on) return append([add('prop', center, propData(asset))])

  const base = propData(asset)
  const size = getLoadedModel(asset)?.bounds.getSize(new THREE.Vector3())
  const spacing = size ? Math.max(size.x, size.z) * base.scale! : 1
  const spots: THREE.Vector3[] = []
  // Give up on full circles instead of piling props up.
  for (let tries = 0; spots.length < count && tries < count * 30; tries++) {
    const angle = Math.random() * Math.PI * 2
    const distance = Math.sqrt(Math.random()) * radius
    const spot = new THREE.Vector3(center.x + Math.cos(angle) * distance, center.y, center.z + Math.sin(angle) * distance)
    if (spots.some((other) => Math.hypot(other.x - spot.x, other.z - spot.z) < spacing)) continue
    spot.y = floorBelow(spot.x, spot.z, center.y + 2) ?? center.y
    spots.push(spot)
  }
  append(spots.map((spot) => add('prop', spot, {
    ...base,
    rotY: randomTurn ? Math.random() * Math.PI * 2 : 0,
    scale: base.scale! * (varySize ? 0.85 + Math.random() * 0.3 : 1),
  })))
  return spots.length
}

// ── Editing the selection ───────────────────────────────────────────────────

/** Change every selected entity. */
export function updateSelected(changes: Parameters<Entity['update']>[0]) {
  for (const entity of state.selection) {
    const { scale, ...rest } = changes
    entity.update(entity.data.kind === 'prop' && scale ? changes : rest)
  }
  commit()
}

export function deleteSelected() {
  if (!state.selection.size) return
  setEntities(state.entities.filter((entity) => !state.selection.has(entity)))
  commit()
}

/** Copy the selection `count` times, each copy `step` further than the last. */
export function copySelected(count = 1, step = { x: 1.5, z: 1.5 }) {
  const originals = state.entities.filter((entity) => state.selection.has(entity) && entity.data.kind !== 'playerSpawn')
  if (!originals.length) return
  const copies: Entity[] = []
  let nextRoute = newRouteId()
  for (let i = 1; i <= count; i++) {
    // Copied waypoints form a route of their own.
    const routeIds = new Map<number, number>()
    for (const { data } of originals) {
      const copy = { ...data, id: undefined, x: data.x + step.x * i, z: data.z + step.z * i }
      if (data.routeId !== undefined) {
        if (!routeIds.has(data.routeId)) routeIds.set(data.routeId, nextRoute++)
        copy.routeId = routeIds.get(data.routeId)
      }
      copies.push(new Entity(copy))
    }
  }
  append(copies)
}

/** Move the selection by whole snap steps from where the drag started. */
export function dragSelected(starts: ReadonlyMap<Entity, EntityData>, dx: number, dz: number) {
  const [first] = starts.values()
  if (!first) return
  const moveX = snapped(first.x + dx) - first.x
  const moveZ = snapped(first.z + dz) - first.z
  for (const [entity, { x, z }] of starts) entity.update({ x: x + moveX, z: z + moveZ })
  refresh()
}

export function dropToFloor() {
  for (const entity of state.selection) {
    const { x, z, y, asset } = entity.data
    if (asset && isRoadTile(asset)) continue
    const floor = floorBelow(x, z, Math.max(y, entity.bounds().max.y) + 0.1, state.selection)
    if (floor !== null) entity.update({ y: floor })
  }
  commit()
}

/** Line the selection up with the entity selected last. */
export function align(axis: 'x' | 'z') {
  const main = primarySelection()
  if (main) updateSelected({ [axis]: main.data[axis] })
}

/** Even out the gaps between the two outermost entities. */
export function spaceEvenly() {
  const spread = (axis: 'x' | 'z') => {
    const values = [...state.selection].map(({ data }) => data[axis])
    return Math.max(...values) - Math.min(...values)
  }
  const axis = spread('x') >= spread('z') ? 'x' : 'z'
  const sorted = [...state.selection].sort((a, b) => a.data[axis] - b.data[axis])
  const start = sorted[0].data[axis]
  const gap = spread(axis) / (sorted.length - 1)
  sorted.forEach((entity, i) => entity.update({ [axis]: start + gap * i }))
  commit()
}

/** Select the whole route a waypoint belongs to. */
export function selectRoute(routeId: number) {
  select(getRoutes().get(routeId) ?? [])
}
