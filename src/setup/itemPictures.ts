import { Box3, DirectionalLight, HemisphereLight, NoToneMapping, OrthographicCamera, Scene, Vector3, WebGLRenderTarget, type Object3D, type WebGLRenderer } from 'three'
import { buildItemModel, GUN_KINDS, isScope, ITEM_NAMES, type ItemKind } from '../modes/Loot'
import type { WeaponId } from '../weapon/WeaponData'
import { createWeaponModel } from '../weapon/weaponModel'
import { prepareShaders } from './prepareShaders'
import { readCanvas } from './readCanvas'

const WIDTH = 320
const HEIGHT = 160

export type PictureId = ItemKind | WeaponId

/** Pictures of everything that can be in the bag, for its screen. */
export async function drawItemPictures(gl: WebGLRenderer, onProgress?: (done: number) => void): Promise<Map<PictureId, string>> {
  const models = new Map<PictureId, Object3D>()
  for (const kind of Object.keys(ITEM_NAMES) as ItemKind[]) models.set(GUN_KINDS[kind] ?? kind, await buildItemModel(kind))
  for (const id of ['pistol', 'knife'] as const) models.set(id, await createWeaponModel(id))

  const scene = new Scene()
  const light = new DirectionalLight(0xffffff, 3)
  light.position.set(-2, 4, 5)
  scene.add(light, new HemisphereLight(0xffffff, 0x8794a8, 2.4))
  const camera = new OrthographicCamera(-1, 1, 0.5, -0.5, 0.1, 20)
  const target = new WebGLRenderTarget(WIDTH, HEIGHT, { samples: 4 })
  const pictures = new Map<PictureId, string>()
  const { toneMapping } = gl
  const alpha = gl.getClearAlpha()

  scene.add(...models.values())
  gl.setRenderTarget(target)
  const prepared = prepareShaders(gl, scene, camera, onProgress)
  gl.setRenderTarget(null)
  await prepared
  scene.remove(...models.values())

  try {
    gl.toneMapping = NoToneMapping
    gl.setClearAlpha(0)
    for (const [id, model] of models) {
      // Guns from the side; things with a front a little from above.
      const isGun = id in GUN_SIDES || Object.values(GUN_KINDS).includes(id as WeaponId)
      model.rotation.set(0, isGun ? 0 : isScope(id as ItemKind) ? -0.5 : -0.55, 0)
      scene.add(model)
      const bounds = new Box3().setFromObject(model)
      const middle = bounds.getCenter(new Vector3())
      const size = bounds.getSize(new Vector3())
      const half = Math.max(size.x / 2, size.y) * 0.56
      Object.assign(camera, { left: -half * 2, right: half * 2, top: half, bottom: -half })
      camera.updateProjectionMatrix()
      camera.position.copy(middle).add(isGun ? new Vector3(0, 0, 5) : new Vector3(0, 2, 5))
      camera.lookAt(middle)
      gl.setRenderTarget(target)
      gl.render(scene, camera)
      pictures.set(id, readCanvas(gl, target, false).toDataURL())
      // Reading leaves another buffer in place, which the next picture would go to.
      gl.setRenderTarget(null)
      scene.remove(model)
    }
  } finally {
    gl.setRenderTarget(null)
    gl.toneMapping = toneMapping
    gl.setClearAlpha(alpha)
    target.dispose()
  }
  return pictures
}

const GUN_SIDES = { pistol: true, knife: true }
