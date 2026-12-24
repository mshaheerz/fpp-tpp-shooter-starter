import { Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { VEHICLE_KINDS } from './Vehicle'

const MODELS = './assets/kenney/cars/Models/GLB%20format/'
const loader = new GLTFLoader()
const models = new Map<string, Promise<Object3D>>()

/** The model of a kind of car. Shared; clone it before use. */
export function loadCarModel(name: string): Promise<Object3D> {
  let model = models.get(name)
  if (!model) {
    model = loader.loadAsync(`${MODELS}${name}.glb`).then(({ scene }) => {
      scene.traverse((part) => {
        if (part instanceof Mesh) part.castShadow = part.receiveShadow = true
      })
      return scene
    })
    // Let a failed download be tried again.
    model.catch(() => models.delete(name))
    models.set(name, model)
  }
  return model
}

/** Download all cars ahead of time. */
export function preloadCars() {
  for (const { model } of VEHICLE_KINDS) loadCarModel(model).catch(() => {})
}
