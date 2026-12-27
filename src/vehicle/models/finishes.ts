import {
  CanvasTexture, DataTexture, MeshStandardMaterial, NearestFilter, RepeatWrapping, RGBAFormat, SRGBColorSpace, type Texture,
} from 'three'

/**
 * What the parts of a vehicle are made of. All of them share one material,
 * so a whole body is drawn at once: `uv` points into a strip with a pixel for
 * each finish, and the picture of dust and scratches lies on `uv1`.
 */
interface Surface {
  roughness: number
  metalness: number
  /** Light that it gives off, for lamps. */
  glow?: [r: number, g: number, b: number]
}

const FINISHES = {
  paint: { roughness: 0.3, metalness: 0.22 },
  /** Paint that doesn't shine, as armies use. */
  matte: { roughness: 0.82, metalness: 0.08 },
  plastic: { roughness: 0.72, metalness: 0 },
  rubber: { roughness: 0.94, metalness: 0 },
  chrome: { roughness: 0.16, metalness: 0.85 },
  steel: { roughness: 0.46, metalness: 0.65 },
  cloth: { roughness: 1, metalness: 0 },
  /** Windows that can't be looked through. */
  darkGlass: { roughness: 0.07, metalness: 0.55 },
  lamp: { roughness: 0.12, metalness: 0.1, glow: [120, 114, 100] },
  tail: { roughness: 0.2, metalness: 0, glow: [96, 4, 3] },
  amber: { roughness: 0.2, metalness: 0, glow: [70, 26, 2] },
} as const satisfies Record<string, Surface>

export type Finish = keyof typeof FINISHES
const NAMES = Object.keys(FINISHES) as Finish[]
const STRIP = 16

/** Where on the strip a finish is. */
export const placeOf = (finish: Finish): number => (NAMES.indexOf(finish) + 0.5) / STRIP

function strip(pixelOf: (surface: Surface) => number[]): DataTexture {
  const pixels = new Uint8Array(STRIP * 4)
  NAMES.forEach((name, i) => pixels.set([...pixelOf(FINISHES[name]), 255], i * 4))
  const texture = new DataTexture(pixels, STRIP, 1, RGBAFormat)
  texture.magFilter = texture.minFilter = NearestFilter
  texture.needsUpdate = true
  return texture
}

/** Repeatable, so every visit shows the same scratches. */
function createRandom(seed: number) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

function picture(size: number, draw: (ctx: CanvasRenderingContext2D, random: () => number) => void): Texture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!, createRandom(11))
  const texture = new CanvasTexture(canvas)
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  // Laid on `uv1`.
  texture.channel = 1
  return texture
}

/** Draw a spot so that it goes on at the opposite edge. */
function around(size: number, x: number, y: number, reach: number, draw: (x: number, y: number) => void) {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      if (x + dx > -reach && x + dx < size + reach && y + dy > -reach && y + dy < size + reach) draw(x + dx, y + dy)
    }
  }
}

function drawWear(ctx: CanvasRenderingContext2D, random: () => number, size: number) {
  for (let i = 0; i < 130; i++) {
    const [x, y, r] = [random() * size, random() * size, 14 + random() * 46]
    const shade = random() < 0.6 ? '120, 98, 70' : '255, 250, 240'
    around(size, x, y, r, (px, py) => {
      const spot = ctx.createRadialGradient(px, py, 0, px, py, r)
      spot.addColorStop(0, `rgba(${shade}, ${0.05 + random() * 0.05})`)
      spot.addColorStop(1, `rgba(${shade}, 0)`)
      ctx.fillStyle = spot
      ctx.fillRect(px - r, py - r, r * 2, r * 2)
    })
  }
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(70, 56, 40, ${random() * 0.16})`
    ctx.fillRect(random() * size, random() * size, 1 + random(), 1 + random())
  }
  for (let i = 0; i < 26; i++) {
    const [x, y, angle, length] = [random() * size, random() * size, random() * 0.5 - 0.25, 6 + random() * 26]
    ctx.strokeStyle = `rgba(255, 255, 255, ${random() * 0.2})`
    ctx.lineWidth = 0.7
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + Math.cos(angle) * length, y + Math.sin(angle) * length)
    ctx.stroke()
  }
}

const wear = () => picture(256, (ctx, random) => {
  ctx.fillStyle = '#f6f4f0'
  ctx.fillRect(0, 0, 256, 256)
  drawWear(ctx, random, 256)
})

/** Large blots of three colours, with the same wear on top. */
const camouflage = () => picture(512, (ctx, random) => {
  const size = 512
  ctx.fillStyle = '#565a3c'
  ctx.fillRect(0, 0, size, size)
  for (const [color, count] of [['#38422d', 12], ['#4a3d2d', 8], ['#25281f', 6]] as const) {
    ctx.fillStyle = color
    for (let i = 0; i < count; i++) {
      // A chain of overlapping spots makes a long blot with a wavy edge.
      let [x, y, angle] = [random() * size, random() * size, random() * 6.28]
      for (let k = 0; k < 9; k++) {
        const r = 13 + random() * 21
        around(size, x, y, r, (px, py) => {
          ctx.beginPath()
          ctx.arc(px, py, r, 0, 7)
          ctx.fill()
        })
        angle += (random() - 0.5) * 1.5
        x = (x + Math.cos(angle) * 19 + size) % size
        y = (y + Math.sin(angle) * 14 + size) % size
      }
    }
  }
  drawWear(ctx, random, size)
})

let shared: { plain: MeshStandardMaterial; camo: MeshStandardMaterial; glass: MeshStandardMaterial } | null = null

export function vehicleMaterials() {
  if (shared) return shared
  const surface = strip(({ roughness, metalness }) => [0, roughness * 255, metalness * 255])
  const glow = strip(({ glow = [0, 0, 0] }) => glow)
  glow.colorSpace = SRGBColorSpace
  const make = (map: Texture) => new MeshStandardMaterial({
    map, vertexColors: true, roughness: 1, metalness: 1, roughnessMap: surface, metalnessMap: surface, emissive: 0xffffff, emissiveMap: glow,
  })
  shared = {
    plain: make(wear()),
    camo: make(camouflage()),
    glass: new MeshStandardMaterial({ color: 0x0d1417, roughness: 0.05, metalness: 0.35, transparent: true, opacity: 0.66, depthWrite: false }),
  }
  return shared
}
