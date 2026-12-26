import {
  DataUtils, EquirectangularReflectionMapping, HalfFloatType, PMREMGenerator, SRGBColorSpace, TextureLoader,
  type DataTexture, type Texture, type WebGLRenderer,
} from 'three'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'

/** A photographed sky, and the light it gives. */
export interface PhotoSky {
  /** The whole sky as display values, so it isn't tone mapped again. */
  picture: Texture
  /** Lights every material from all sides. The sun is held back in it: the sun lamp gives that, with shadows. */
  light: Texture
  /** The same light in a few pixels, to calculate with. */
  coarse: { width: number; height: number; data: Float32Array }
}

const loaded = new Map<string, Promise<PhotoSky>>()

/** Load `sky/<name>.webp` and `sky/<name>-light.hdr` once. */
export function loadPhotoSky(gl: WebGLRenderer, name: string): Promise<PhotoSky> {
  let sky = loaded.get(name)
  if (!sky) {
    sky = load(gl, name)
    // Let a failed download be tried again.
    sky.catch(() => loaded.delete(name))
    loaded.set(name, sky)
  }
  return sky
}

async function load(gl: WebGLRenderer, name: string): Promise<PhotoSky> {
  const [picture, hdr] = await Promise.all([
    new TextureLoader().loadAsync(`./assets/sky/${name}.webp`),
    new RGBELoader().loadAsync(`./assets/sky/${name}-light.hdr`),
  ])
  picture.colorSpace = SRGBColorSpace
  // The seam where the picture meets itself would show with smaller versions.
  picture.generateMipmaps = false
  picture.minFilter = picture.magFilter
  hdr.mapping = EquirectangularReflectionMapping
  const coarse = shrink(hdr)
  const generator = new PMREMGenerator(gl)
  const light = generator.fromEquirectangular(hdr).texture
  generator.dispose()
  hdr.dispose()
  return { picture, light, coarse }
}

/** Linear colours of the picture in 32 by 16 pixels, rows from the top. */
function shrink({ image, type }: DataTexture): PhotoSky['coarse'] {
  const [width, height] = [32, 16]
  const data = new Float32Array(width * height * 3)
  const counts = new Float32Array(width * height)
  const pixels = image.data as unknown as ArrayLike<number>
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const at = Math.floor((y / image.height) * height) * width + Math.floor((x / image.width) * width)
      counts[at]++
      for (let c = 0; c < 3; c++) {
        const value = pixels[(y * image.width + x) * 4 + c]
        data[at * 3 + c] += type === HalfFloatType ? DataUtils.fromHalfFloat(value) : value
      }
    }
  }
  return { width, height, data: data.map((sum, i) => sum / counts[Math.floor(i / 3)]) }
}
