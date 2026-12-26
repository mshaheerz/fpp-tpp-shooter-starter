import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { MapLayout } from '../src/maps/layoutTypes'
import type { CustomMap } from '../src/maps/mapScenes'

/** Reads and writes the map files of the project. Used by the Studio's server and `npm run map`. */

/** A message for the user about why nothing was written. */
export class Refusal extends Error {}

const LIST = 'src/maps/customMaps.json'

export const layoutPath = (root: string, mapId: string) => resolve(root, 'public/assets/maps', `${mapId}.layout.json`)
const toFileText = (value: unknown) => JSON.stringify(value, null, 2) + '\n'

function checkLayout(layout: any, mapId: unknown): asserts mapId is string {
  if (typeof mapId !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(mapId)) throw new Refusal('Unknown map')
  if (layout?.version !== 1 || layout.mapId !== mapId) throw new Refusal('Not a layout of this map')
}

export async function writeLayout(root: string, mapId: unknown, layout: unknown) {
  checkLayout(layout, mapId)
  await writeFile(layoutPath(root, mapId), toFileText(layout))
}

/** Add a map to the project as a draft: its layout file, and its entry in the list of maps. */
export async function createMap(root: string, { id, name, scene, layout }: CustomMap & { layout: MapLayout }) {
  checkLayout(layout, id)
  if (typeof name !== 'string' || !name.trim() || name.length > 40) throw new Refusal('The map needs a name of at most 40 letters')
  const isScene = scene?.kind === 'props'
    ? Number.isFinite(scene.groundSize) && Number.isFinite(scene.groundColor)
    : scene?.kind === 'glb' && /^[\w.-]+\.glb$/.test(scene.file) && Number.isFinite(scene.scale)
  if (!isScene) throw new Refusal('Unknown kind of map')

  const listFile = resolve(root, LIST)
  const maps = JSON.parse(await readFile(listFile, 'utf8'))
  try {
    // `wx` never replaces a file.
    await writeFile(layoutPath(root, id), toFileText(layout), { flag: 'wx' })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw new Refusal('There is already a map file with this name. Pick another name.')
    throw error
  }
  // Vite sees this change and reloads the open pages.
  await writeFile(listFile, toFileText([...maps, { id, name: name.trim(), isDraft: true, scene }]))
}

/** Take a map out of the game's menus, or put it in. Only for maps made in the Studio. */
export async function setDraft(root: string, id: unknown, isDraft: unknown) {
  if (typeof isDraft !== 'boolean') throw new Refusal('A map is a draft or it is not')
  const listFile = resolve(root, LIST)
  const maps: CustomMap[] = JSON.parse(await readFile(listFile, 'utf8'))
  if (!maps.some((map) => map.id === id)) throw new Refusal('Only maps made in the Studio can be drafts')
  const changed = maps.map(({ id: mapId, name, description, isDraft: wasDraft, modes, scene }) => ({
    id: mapId, name, description, isDraft: (mapId === id ? isDraft : wasDraft) || undefined, modes, scene,
  }))
  await writeFile(listFile, toFileText(changed))
}
