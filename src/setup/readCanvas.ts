import type { WebGLRenderer, WebGLRenderTarget } from 'three'

/** Linear light to display values, for each of 256 levels. */
const toDisplay = Uint8ClampedArray.from({ length: 256 }, (_, i) => {
  const light = i / 255
  return 255 * (light <= 0.0031308 ? light * 12.92 : 1.055 * light ** (1 / 2.4) - 0.055)
})

/** Copy what was drawn into `target` to a canvas, without its transparency if `opaque`. */
export function readCanvas(gl: WebGLRenderer, target: WebGLRenderTarget, opaque: boolean): HTMLCanvasElement {
  const { width, height } = target
  const pixels = new Uint8Array(width * height * 4)
  gl.readRenderTargetPixels(target, 0, 0, width, height, pixels)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(width, height)
  for (let row = 0; row < height; row++) {
    // The first row of the target is the bottom of the picture.
    let from = (height - 1 - row) * width * 4
    let to = row * width * 4
    for (let col = 0; col < width; col++, from += 4, to += 4) {
      image.data[to] = toDisplay[pixels[from]]
      image.data[to + 1] = toDisplay[pixels[from + 1]]
      image.data[to + 2] = toDisplay[pixels[from + 2]]
      image.data[to + 3] = opaque ? 255 : pixels[from + 3]
    }
  }
  ctx.putImageData(image, 0, 0)
  return canvas
}
