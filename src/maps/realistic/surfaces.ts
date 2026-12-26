import {
  DoubleSide, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, type Material, type Texture,
} from 'three'
import { withBounce } from '../../light/bounceShader'

export const REAL_FOLDER = './assets/real/'

interface PhotoSurface {
  /** How many metres one picture covers. */
  tile: number
  bumps: number
  /** How much brighter than the photo it is. */
  gain: number
  /** How the picture lies: `boards` run along the longer side, `slope` follows a roof down. */
  lay?: 'boards' | 'slope'
}

/** Photo surfaces. */
export const SURFACES = {
  slabs: { tile: 4, bumps: 1.2, gain: 1.15 },
  concrete: { tile: 3, bumps: 1, gain: 1.15 },
  corrugated: { tile: 2.4, bumps: 1.6, gain: 1.9 },
  rust: { tile: 2, bumps: 1, gain: 1.35 },
  wood: { tile: 1.6, bumps: 1, gain: 1.7, lay: 'boards' },
  sack: { tile: 0.5, bumps: 0.7, gain: 1 },
  dirt: { tile: 4.5, bumps: 1.1, gain: 1 },
  brick: { tile: 2.4, bumps: 1.2, gain: 1 },
  plaster: { tile: 3.5, bumps: 1, gain: 1.25 },
  sheet: { tile: 2.4, bumps: 1.3, gain: 1.5 },
  siding: { tile: 1.5, bumps: 1, gain: 4 },
  tiles: { tile: 2.4, bumps: 1.5, gain: 2, lay: 'slope' },
  shingles: { tile: 2.6, bumps: 1.3, gain: 1.8, lay: 'slope' },
  asphalt: { tile: 4, bumps: 1, gain: 0.95 },
  paving: { tile: 2.4, bumps: 1, gain: 1.2 },
  grass: { tile: 4, bumps: 1, gain: 1 },
  gravel: { tile: 3, bumps: 1.2, gain: 0.9 },
  rock: { tile: 4, bumps: 1.6, gain: 1.1 },
  bark: { tile: 1.4, bumps: 1.4, gain: 1 },
} as const satisfies Record<string, PhotoSurface>
type PhotoName = keyof typeof SURFACES

/** Surfaces without a photo. */
const PLAIN = {
  paint: { roughness: 0.55, metalness: 0 },
  rubber: { roughness: 0.92, metalness: 0 },
  glass: { roughness: 0.08, metalness: 0.75 },
} as const

export type SurfaceName = PhotoName | keyof typeof PLAIN | 'leaves'

const loader = new TextureLoader()
const materials = new Map<SurfaceName, Promise<MeshStandardMaterial>>()

/** One material per surface for all props, so they are drawn together. */
export function surface(name: SurfaceName): Promise<MeshStandardMaterial> {
  let material = materials.get(name)
  if (!material) {
    material = loadSurface(name)
    // Let a failed download be tried again.
    material.catch(() => materials.delete(name))
    materials.set(name, material)
  }
  return material
}

async function loadSurface(name: SurfaceName) {
  if (name === 'leaves') return loadLeaves()
  if (!Object.hasOwn(SURFACES, name)) return new MeshStandardMaterial({ ...PLAIN[name as keyof typeof PLAIN], vertexColors: true })
  const { bumps, gain } = SURFACES[name as PhotoName]
  const load = async (suffix: string): Promise<Texture> => {
    const texture = await loader.loadAsync(`${REAL_FOLDER}surfaces/${name}${suffix}.webp`)
    texture.wrapS = texture.wrapT = RepeatWrapping
    return texture
  }
  const [map, normalMap, arm] = await Promise.all([load(''), load('-normal'), load('-arm')])
  map.colorSpace = SRGBColorSpace
  const material = new MeshStandardMaterial({ map, normalMap, roughnessMap: arm, metalness: 0, vertexColors: true })
  material.normalScale.setScalar(bumps)
  material.color.setScalar(gain)
  return material
}

/** Pictures of leaves, needles, grass and wheat on see-through cards. */
async function loadLeaves() {
  const [map, alphaMap] = await Promise.all(['', '-alpha'].map((suffix) => loader.loadAsync(`${REAL_FOLDER}surfaces/leaves${suffix}.webp`)))
  map.colorSpace = SRGBColorSpace
  alphaMap.colorSpace = NoColorSpace
  const material = new MeshStandardMaterial({ map, alphaMap, alphaTest: 0.35, side: DoubleSide, roughness: 0.85, vertexColors: true })
  material.onBeforeCompile = litFromBothSides
  return material
}

/** Leaves are lit by the shape of the whole tree, so the back of a card is no darker than its front. */
const litFromBothSides: Material['onBeforeCompile'] = (shader, gl) => {
  withBounce(shader, gl)
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( vNormal );\nvec3 nonPerturbedNormal = normal;')
}

/** What the open ground of a map is: a surface, and its tint. */
export type Ground = { surface: 'dirt' | 'grass' | 'gravel' | 'asphalt'; tint: number }

const grounds = new Map<string, Promise<MeshStandardMaterial>>()

/** For ground whose picture is laid in metres (see `layGround`), however large it is. */
export function groundMaterial({ surface: name, tint }: Ground): Promise<MeshStandardMaterial> {
  const key = `${name}|${tint}`
  let material = grounds.get(key)
  if (!material) {
    material = surface(name).then((shared) => {
      const own = shared.clone()
      own.vertexColors = false
      own.color.set(tint).multiplyScalar(SURFACES[name].gain)
      // Sharper far away. On everything, or on the bumps too, this would halve the frame rate.
      own.map = own.map!.clone()
      own.map.anisotropy = 4
      own.onBeforeCompile = varied
      return own
    })
    material.catch(() => grounds.delete(key))
    grounds.set(key, material)
  }
  return material
}

/** Darker and lighter patches many metres wide hide that the picture repeats. */
const varied: Material['onBeforeCompile'] = (shader, gl) => {
  withBounce(shader, gl)
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
    vec2 patchAt = mat2( 0.8, 0.6, -0.6, 0.8 ) * vMapUv;
    float patchy = dot( texture2D( map, patchAt * 0.083 ).rgb + texture2D( map, patchAt * 0.029 ).rgb, vec3( 0.333 ) );
    diffuseColor.rgb *= clamp( 0.45 + patchy * 0.9, 0.7, 1.35 );`)
}
