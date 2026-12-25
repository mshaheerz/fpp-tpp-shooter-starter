import type { MapDefinition } from './index'
import { MAP_SCENES } from './mapScenes'
import { loadLayout } from './layoutLoader'
import { placePropsFromLayout } from './entitySpawner'
import { MAPS_FOLDER } from './modelsOfMap'

const { file, scale } = MAP_SCENES.deathmatch1

/**
 * A pre-authored map shipped as one GLB: terrain, buildings and props together.
 * `loadGlb` makes everything in it solid. The file has its own floor, so
 * the default ground plane is off; it would z-fight. Props placed in the Map
 * Studio are added on top.
 */
export const deathMatch1: MapDefinition = {
  id: 'deathmatch1',
  name: 'Team death match 1',
  description: 'A pre-authored team deathmatch arena in one GLB.',
  scene: { noDefaultGround: true, realistic: true },
  async build(b) {
    await b.loadGlb(MAPS_FOLDER + file, { scale, yOffset: 0 })
    const layout = await loadLayout('deathmatch1')
    if (layout) await placePropsFromLayout(b, layout)
  },
}
