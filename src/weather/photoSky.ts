import { EquirectangularReflectionMapping, PMREMGenerator, SRGBColorSpace, TextureLoader, type Texture, type WebGLRenderer } from 'three'
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js'

/** A photographed sky, and the light it gives. */
export interface PhotoSky {
  /** The whole sky as display values, so it isn't tone mapped again. */
  picture: Texture
  /** Lights every material from all sides. The sun is held back in it: the sun lamp gives that, with shadows. */
  light: Texture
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
  const generator = new PMREMGenerator(gl)
  const light = generator.fromEquirectangular(hdr).texture
  generator.dispose()
  hdr.dispose()
  return { picture, light }
}
