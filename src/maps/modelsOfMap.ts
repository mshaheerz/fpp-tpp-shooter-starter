import { loadLayout } from './layoutLoader'
import { getMapScene } from './mapScenes'
import { realisticModels } from './realistic'
import { REAL_FOLDER } from './realistic/surfaces'

export const MAPS_FOLDER = './assets/maps/'
export const PROPS_FOLDER = './assets/kenney/'

/** The addresses of all models a map is made of. */
export async function modelsOfMap(id: string): Promise<string[]> {
  const scene = getMapScene(id)
  const layout = await loadLayout(id)
  const urls = new Set((layout?.props ?? []).map(({ asset }) => PROPS_FOLDER + asset))
  if (scene?.kind === 'glb') {
    urls.add(MAPS_FOLDER + scene.file)
    if (scene.realistic) urls.add(`${REAL_FOLDER}barrel-red.glb`)
  }
  if (scene?.kind === 'props' && scene.realistic) for (const url of realisticModels(urls)) urls.add(url)
  if (layout?.soft?.some(({ kind }) => kind === 'tyre' || kind === 'swing')) urls.add(`${REAL_FOLDER}tyre.glb`)
  return [...urls]
}
