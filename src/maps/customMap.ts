import { placePropsFromLayout } from './entitySpawner'
import type { MapDefinition } from './index'
import { loadLayout } from './layoutLoader'
import type { CustomMap } from './mapScenes'
import { MAPS_FOLDER } from './modelsOfMap'

/** A map made in the Map Studio: a ground or model, plus its layout file. */
export function defineCustomMap({ id, name, scene }: CustomMap): MapDefinition {
  return {
    id,
    name,
    description: 'Made in the Map Studio.',
    scene: scene.kind === 'props' ? scene : { noDefaultGround: true, realistic: scene.realistic },
    canBeEmpty: scene.kind === 'props',
    async build(b) {
      if (scene.kind === 'glb') await b.loadGlb(MAPS_FOLDER + scene.file, { scale: scene.scale, yOffset: 0 })
      const layout = await loadLayout(id)
      if (layout?.raceTrack) await b.layTrack(layout.raceTrack)
      if (layout) await placePropsFromLayout(b, layout)
    },
  }
}
