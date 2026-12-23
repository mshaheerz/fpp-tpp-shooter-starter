import { Entity, type EntityData } from './entity'
import { refresh } from './refresh'
import { state } from './state'
import { scene } from './view'

type Snapshot = EntityData[]

const MAX_STEPS = 100

/** The last entry is always the current state. */
let past: Snapshot[] = [[]]
let future: Snapshot[] = []
let onChange = () => {}

/** Run `listener` after every edit, undo and redo. */
export function onEdit(listener: () => void) {
  onChange = listener
}

export const canUndo = () => past.length > 1
export const canRedo = () => future.length > 0

const takeSnapshot = (): Snapshot => state.entities.map(({ data }) => ({ ...data }))

/** Replace all entities, e.g. with those of another map. */
export function setEntities(entities: Entity[]) {
  for (const entity of state.entities) if (!entities.includes(entity)) entity.dispose()
  for (const entity of entities) scene.add(entity.root)
  state.entities = entities
  for (const entity of state.selection) if (!entities.includes(entity)) state.selection.delete(entity)
  refresh()
}

/** Forget the history and start from the current state. */
export function resetHistory() {
  past = [takeSnapshot()]
  future = []
  refresh()
}

/** Record the current state as one undoable step. Call after every edit. */
export function commit() {
  refresh()
  const snapshot = takeSnapshot()
  if (JSON.stringify(snapshot) === JSON.stringify(past.at(-1))) return
  past.push(snapshot)
  if (past.length > MAX_STEPS + 1) past.shift()
  future = []
  onChange()
}

export function undo() {
  if (!canUndo()) return
  future.push(past.pop()!)
  restore(past.at(-1)!)
}

export function redo() {
  const next = future.pop()
  if (!next) return
  past.push(next)
  restore(next)
}

function restore(snapshot: Snapshot) {
  const current = new Map(state.entities.map((entity) => [entity.data.id, entity]))
  setEntities(snapshot.map((data) => {
    const entity = current.get(data.id)
    if (!entity) return new Entity(data)
    entity.restore(data)
    return entity
  }))
  onChange()
}
