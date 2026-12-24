import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping } from 'three'
import { lerp } from './math'

const SIZE = 256
/** Bumps across the texture in the coarsest layer; each next layer has twice as many. */
const COARSEST = 4
const LAYERS = 6

let shared: DataTexture | null = null

/** Cloudy noise in the red channel that repeats without seams. Used by the sky and explosions. */
export function noiseTexture(): DataTexture {
  if (shared) return shared
  const values = new Float32Array(SIZE * SIZE)
  const random = createRandom(7)
  for (let layer = 0, cells = COARSEST, weight = 0.5; layer < LAYERS; layer++, cells *= 2, weight /= 2) {
    addLayer(values, cells, weight, random)
  }
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const pixels = Uint8Array.from(values, (value) => ((value - min) / (max - min)) * 255)

  shared = new DataTexture(pixels, SIZE, SIZE, RedFormat)
  shared.wrapS = shared.wrapT = RepeatWrapping
  shared.magFilter = LinearFilter
  shared.minFilter = LinearMipmapLinearFilter
  shared.generateMipmaps = true
  shared.needsUpdate = true
  return shared
}

/** Repeatable, so the clouds look the same on every visit. */
function createRandom(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function addLayer(values: Float32Array, cells: number, weight: number, random: () => number) {
  const grid = Float32Array.from({ length: cells * cells }, random)
  const at = (x: number, y: number) => grid[(y % cells) * cells + (x % cells)]
  const smooth = (t: number) => t * t * (3 - 2 * t)
  for (let y = 0; y < SIZE; y++) {
    const gy = (y / SIZE) * cells
    const row = Math.floor(gy)
    const ty = smooth(gy - row)
    for (let x = 0; x < SIZE; x++) {
      const gx = (x / SIZE) * cells
      const col = Math.floor(gx)
      const tx = smooth(gx - col)
      const top = lerp(at(col, row), at(col + 1, row), tx)
      const bottom = lerp(at(col, row + 1), at(col + 1, row + 1), tx)
      values[y * SIZE + x] += lerp(top, bottom, ty) * weight
    }
  }
}
