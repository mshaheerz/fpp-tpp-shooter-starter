import type { BoundsOf } from '../maps/build/geometry'
import { findLayoutProblems } from '../maps/build/problems'
import { playAreaOf } from '../maps/mapScenes'
import type { Entity } from './entity'
import { buildLayout } from './layout'
import { getLoadedModel, loadModel } from './models'
import { state } from './state'

export interface Problem {
  text: string
  /** What to select when the user clicks the problem. */
  entities: Entity[]
}

/** Sizes of the models loaded so far. */
export const loadedBounds: BoundsOf = (asset) => {
  const bounds = getLoadedModel(asset)?.bounds
  return bounds && { min: bounds.min.toArray(), max: bounds.max.toArray() }
}

/** Look for mistakes that would show up in the game. */
export async function findProblems(): Promise<Problem[]> {
  const sources = new Map<object, Entity>()
  const layout = buildLayout(sources)
  await Promise.allSettled((layout.props ?? []).map(({ asset }) => loadModel(asset)))
  return findLayoutProblems(layout, loadedBounds, playAreaOf(state.mapId)).map(({ text, about }) => ({
    text,
    entities: about.flatMap((part) => sources.get(part) ?? []),
  }))
}
