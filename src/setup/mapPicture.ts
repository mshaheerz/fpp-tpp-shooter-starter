import { NoToneMapping, OrthographicCamera, WebGLRenderTarget, type Fog, type Object3D, type WebGLRenderer } from 'three'
import type { Scene } from '../Scene'
import { prepareShaders } from './prepareShaders'
import { readCanvas } from './readCanvas'

const SIZE = 1024
const CAMERA_HEIGHT = 200

/**
 * The map seen from straight above, north (-z) up, for the minimap. Leaves out what is in `hidden`.
 * `onProgress` is about the shaders. Drawing then freezes the page for seconds, because it sends all
 * pictures to the graphics chip; doing that bit by bit takes even longer.
 */
export async function drawMapPicture(gl: WebGLRenderer, scene: Scene, halfExtent: number, hidden: Object3D[], onProgress?: (done: number) => void, beforeDrawing?: () => Promise<void>): Promise<HTMLCanvasElement> {
  const camera = new OrthographicCamera(-halfExtent, halfExtent, halfExtent, -halfExtent, 1, CAMERA_HEIGHT * 2)
  camera.position.set(0, CAMERA_HEIGHT, 0)
  camera.up.set(0, 0, -1)
  camera.lookAt(0, 0, 0)

  const target = new WebGLRenderTarget(SIZE, SIZE, { samples: 4 })
  // Drawing into a picture takes shaders of its own.
  gl.setRenderTarget(target)
  const prepared = prepareShaders(gl, scene.three, camera, onProgress)
  gl.setRenderTarget(null)
  await prepared
  await beforeDrawing?.()
  const visible = hidden.map((object) => object.visible)
  const { fog } = scene.three
  const { toneMapping } = gl
  try {
    for (const object of hidden) object.visible = false
    // Changing the fog itself instead of removing it keeps the shaders as they are.
    const { near, far } = fog as Fog
    Object.assign(fog as Fog, { near: 1e5, far: 2e5 })
    gl.toneMapping = NoToneMapping
    gl.setRenderTarget(target)
    gl.render(scene.three, camera)
    Object.assign(fog as Fog, { near, far })
    return readCanvas(gl, target, true)
  } finally {
    gl.setRenderTarget(null)
    gl.toneMapping = toneMapping
    hidden.forEach((object, i) => { object.visible = visible[i] })
    target.dispose()
  }
}
