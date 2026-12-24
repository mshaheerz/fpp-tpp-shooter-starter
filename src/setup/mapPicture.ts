import { NoToneMapping, OrthographicCamera, WebGLRenderTarget, type Fog, type Object3D, type WebGLRenderer } from 'three'
import type { Scene } from '../Scene'
import { prepareShaders } from './prepareShaders'

const SIZE = 1024
const CAMERA_HEIGHT = 200

/** Linear light to display values, for each of 256 levels. */
const toDisplay = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
  const light = i / 255
  return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055)
})

/** The map seen from straight above, north (-z) up, for the minimap. Leaves out what is in `hidden`. */
export async function drawMapPicture(gl: WebGLRenderer, scene: Scene, halfExtent: number, hidden: Object3D[]): Promise<HTMLCanvasElement> {
  const camera = new OrthographicCamera(-halfExtent, halfExtent, halfExtent, -halfExtent, 1, CAMERA_HEIGHT * 2)
  camera.position.set(0, CAMERA_HEIGHT, 0)
  camera.up.set(0, 0, -1)
  camera.lookAt(0, 0, 0)

  const target = new WebGLRenderTarget(SIZE, SIZE, { samples: 4 })
  // Drawing into a picture takes shaders of its own.
  gl.setRenderTarget(target)
  const prepared = prepareShaders(gl, scene.three, camera)
  gl.setRenderTarget(null)
  await prepared
  const visible = hidden.map((object) => object.visible)
  const { fog } = scene.three
  const { toneMapping } = gl
  const pixels = new Uint8Array(SIZE * SIZE * 4)
  try {
    for (const object of hidden) object.visible = false
    // Changing the fog itself instead of removing it keeps the shaders as they are.
    const { near, far } = fog as Fog
    Object.assign(fog as Fog, { near: 1e5, far: 2e5 })
    gl.toneMapping = NoToneMapping
    gl.setRenderTarget(target)
    gl.render(scene.three, camera)
    gl.readRenderTargetPixels(target, 0, 0, SIZE, SIZE, pixels)
    Object.assign(fog as Fog, { near, far })
  } finally {
    gl.setRenderTarget(null)
    gl.toneMapping = toneMapping
    hidden.forEach((object, i) => { object.visible = visible[i] })
    target.dispose()
  }

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIZE
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(SIZE, SIZE)
  for (let row = 0; row < SIZE; row++) {
    // The first row of the target is the bottom of the picture.
    let from = (SIZE - 1 - row) * SIZE * 4
    let to = row * SIZE * 4
    for (let col = 0; col < SIZE; col++, from += 4, to += 4) {
      image.data[to] = toDisplay[pixels[from]]
      image.data[to + 1] = toDisplay[pixels[from + 1]]
      image.data[to + 2] = toDisplay[pixels[from + 2]]
      image.data[to + 3] = 255
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
