import type { MapDefinition } from './index'
import { MAP_SCENES } from './mapScenes'
import { loadLayout } from './layoutLoader'
import { placePropsFromLayout } from './entitySpawner'

/**
 * Industrial Yard — props loaded from industrialYard.layout.json.
 * Edit it in the Map Studio at /studio.
 */
export const industrialYard: MapDefinition = {
  id: 'industrialYard',
  name: 'Industrial Yard',
  description: 'Factory complex — clusters of industrial buildings, central yard with destructible cover, chimneys and tanks.',
  scene: MAP_SCENES.industrialYard,
  async build(b) {
    const layout = await loadLayout('industrialYard')
    if (layout) await placePropsFromLayout(b, layout)
  },
}
