import type { MapDefinition } from './index'
import { MAP_SCENES } from './mapScenes'
import { loadLayout } from './layoutLoader'
import { placePropsFromLayout } from './entitySpawner'

/**
 * Suburban Street — props loaded from suburbanStreet.layout.json.
 * Edit it in the Map Studio at /studio.
 */
export const suburbanStreet: MapDefinition = {
  id: 'suburbanStreet',
  name: 'Suburban Street',
  description: 'Long residential street — houses, driveways, fences and trees on both sides. A handful of reactive props in side alleys.',
  scene: MAP_SCENES.suburbanStreet,
  async build(b) {
    const layout = await loadLayout('suburbanStreet')
    if (layout) await placePropsFromLayout(b, layout)
  },
}
