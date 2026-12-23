import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { propFile } from './paths'

export interface Model {
  /** Shared original. Clone it; never move or dispose it. */
  template: THREE.Object3D
  /** Bounds at scale 1. */
  bounds: THREE.Box3
}

export const gltfLoader = new GLTFLoader()
const requests = new Map<string, Promise<Model>>()
const loaded = new Map<string, Model>()

export function castShadows(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
  })
}

/** Load a prop's model. Each file is only fetched once. */
export function loadModel(asset: string): Promise<Model> {
  let request = requests.get(asset)
  if (!request) {
    request = gltfLoader.loadAsync(propFile(asset)).then(({ scene: template }) => {
      castShadows(template)
      const model = { template, bounds: new THREE.Box3().setFromObject(template, true) }
      loaded.set(asset, model)
      return model
    })
    // Let a failed download be tried again.
    request.catch(() => requests.delete(asset))
    requests.set(asset, request)
  }
  return request
}

/** The model if it has already been loaded. */
export const getLoadedModel = (asset: string) => loaded.get(asset)
