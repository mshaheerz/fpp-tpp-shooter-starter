import type { MapDefinition } from './index'
import { MAP_SCENES } from './mapScenes'
import { loadLayout } from './layoutLoader'
import { placePropsFromLayout } from './entitySpawner'

/**
 * Shooting Range — props loaded from shootRange.layout.json.
 * Edit it in the Map Studio at /studio.
 */
export const shootRange: MapDefinition = {
  id: 'shootRange',
  name: 'Shooting Range',
  description: 'Open block grid with road cross, perimeter walls, mixed buildings, and a central shooting playground.',
  scene: MAP_SCENES.shootRange,
  async build(b) {
    const layout = await loadLayout('shootRange')
    if (layout) await placePropsFromLayout(b, layout)
  },
}
