import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three'
import type { SoftSpawn } from '../maps/layoutTypes'

/** Pictures for cloth and rope, drawn here so that there is nothing to download. */

function draw(width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** The same numbers every time. */
function randomFrom(seed: number) {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

const FLAG_COLORS = { red: ['#8f2a1f', '#d9c9a3'], blue: ['#234a6b', '#d9c9a3'] } as const

/** A worn flag with a cogwheel. */
export function flagPicture(color: NonNullable<SoftSpawn['color']>) {
  const [ground, mark] = FLAG_COLORS[color]
  return draw(512, 320, (c) => {
    const random = randomFrom(7)
    c.fillStyle = ground
    c.fillRect(0, 0, 512, 320)
    c.fillStyle = mark
    c.fillRect(0, 34, 512, 16)
    c.fillRect(0, 270, 512, 16)
    c.translate(256, 160)
    for (let i = 0; i < 10; i++) {
      c.rotate(Math.PI / 5)
      c.fillRect(-13, -84, 26, 32)
    }
    c.beginPath()
    c.arc(0, 0, 64, 0, Math.PI * 2)
    c.arc(0, 0, 30, 0, Math.PI * 2, true)
    c.fill()
    c.setTransform(1, 0, 0, 1, 0, 0)
    // Threads and dirt.
    for (let i = 0; i < 320; i += 2) {
      c.fillStyle = `rgba(0, 0, 0, ${0.04 + random() * 0.07})`
      c.fillRect(0, i, 512, 1)
    }
    for (let i = 0; i < 60; i++) {
      const [x, y, size] = [random() * 512, random() * 320, 15 + random() * 60]
      const stain = c.createRadialGradient(x, y, 0, x, y, size)
      stain.addColorStop(0, 'rgba(40, 28, 14, 0.16)')
      stain.addColorStop(1, 'rgba(40, 28, 14, 0)')
      c.fillStyle = stain
      c.fillRect(x - size, y - size, size * 2, size * 2)
    }
  })
}

/** Strips of cloth tied into a net, with holes between them. */
export function netPicture() {
  const texture = draw(512, 512, (c) => {
    const random = randomFrom(21)
    c.strokeStyle = '#4b4a33'
    c.lineWidth = 3
    for (let i = 0; i <= 512; i += 32) {
      c.beginPath()
      c.moveTo(i, 0)
      c.lineTo(i, 512)
      c.moveTo(0, i)
      c.lineTo(512, i)
      c.stroke()
    }
    const colors = ['#4d5a32', '#39452a', '#6b6a42', '#5a4a30', '#77704a']
    for (let i = 0; i < 520; i++) {
      const [x, y] = [random() * 512, random() * 512]
      const [long, wide, turn] = [18 + random() * 26, 7 + random() * 9, random() * Math.PI]
      c.fillStyle = colors[Math.floor(random() * colors.length)]
      // Again on the other side, so that the picture can repeat.
      for (const dx of [-512, 0, 512]) {
        for (const dy of [-512, 0, 512]) {
          c.beginPath()
          c.ellipse(x + dx, y + dy, long, wide, turn, 0, Math.PI * 2)
          c.fill()
        }
      }
    }
  })
  texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

/** Strands that run around a rope. */
export function ropePicture() {
  const texture = draw(64, 64, (c) => {
    c.fillStyle = '#8d7650'
    c.fillRect(0, 0, 64, 64)
    for (let i = -64; i < 128; i += 16) {
      for (const [shift, color, width] of [[0, '#4e3f28', 5], [6, '#b79d70', 4]] as const) {
        c.strokeStyle = color
        c.lineWidth = width
        c.beginPath()
        c.moveTo(i + shift, -4)
        c.lineTo(i + shift + 68, 68)
        c.stroke()
      }
    }
  })
  texture.wrapS = texture.wrapT = RepeatWrapping
  return texture
}

/** Folds and threads over what is already drawn. */
function wear(c: CanvasRenderingContext2D, width: number, height: number, seed: number) {
  const random = randomFrom(seed)
  c.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 26; i++) {
    c.fillStyle = `rgba(${random() < 0.5 ? '0, 0, 0' : '255, 255, 255'}, ${0.03 + random() * 0.05})`
    c.fillRect(random() * width, 0, 4 + random() * 22, height)
  }
  for (let i = 0; i < height; i += 2) {
    c.fillStyle = 'rgba(0, 0, 0, 0.05)'
    c.fillRect(0, i, width, 1)
  }
}

/** A bed sheet with a striped border. */
export const linenPicture = () => draw(256, 256, (c) => {
  c.fillStyle = '#d9d5c8'
  c.fillRect(0, 0, 256, 256)
  c.fillStyle = '#5d7f94'
  for (const y of [196, 212, 228]) c.fillRect(0, y, 256, 8)
  wear(c, 256, 256, 5)
})

function cutOut(color: string, outline: [x: number, y: number][]) {
  return draw(256, 256, (c) => {
    c.fillStyle = color
    c.beginPath()
    for (const [x, y] of outline) c.lineTo(x * 256, y * 256)
    c.fill()
    wear(c, 256, 256, 9)
  })
}

/** Both hang upside down, held at the hem and at the waist. */
export const shirtPicture = (color: string) =>
  cutOut(color, [[0.24, 0], [0.76, 0], [0.76, 0.58], [0.93, 0.44], [1, 0.62], [0.78, 0.94], [0.62, 1], [0.5, 0.93], [0.38, 1], [0.22, 0.94], [0, 0.62], [0.07, 0.44], [0.24, 0.58]])
export const trousersPicture = () =>
  cutOut('#3d4f68', [[0.08, 0], [0.92, 0], [0.98, 1], [0.58, 1], [0.5, 0.36], [0.42, 1], [0.02, 1]])

/** Orange and white rings. */
export const sockPicture = () => draw(250, 64, (c) => {
  for (let i = 0; i < 5; i++) {
    c.fillStyle = i % 2 ? '#e4ded0' : '#d2601f'
    c.fillRect(i * 50, 0, 50, 64)
  }
  wear(c, 250, 64, 3)
})

/** The black and white patches of a football, for a `SphereGeometry`. */
export function ballPicture() {
  const golden = (1 + Math.sqrt(5)) / 2
  const patches: { at: number[]; isBlack: boolean }[] = []
  const add = (at: number[], isBlack: boolean) => {
    const length = Math.hypot(...at)
    patches.push({ at: at.map((value) => value / length), isBlack })
  }
  for (const a of [-1, 1]) {
    for (const b of [-1, 1]) {
      // Corners of an icosahedron are black, and the middles of its sides white.
      for (const [x, y, z] of [[0, a, b * golden], [a, b * golden, 0], [b * golden, 0, a]]) add([x, y, z], true)
      for (const [x, y, z] of [[0, a * golden, b / golden], [a * golden, b / golden, 0], [a / golden, 0, b * golden]]) add([x, y, z], false)
      for (const c of [-1, 1]) add([a, b, c], false)
    }
  }
  return draw(256, 128, (c) => {
    const picture = c.createImageData(256, 128)
    for (let row = 0; row < 128; row++) {
      for (let column = 0; column < 256; column++) {
        const [around, down] = [((column + 0.5) / 256) * Math.PI * 2, ((row + 0.5) / 128) * Math.PI]
        const [x, y, z] = [-Math.cos(around) * Math.sin(down), Math.cos(down), Math.sin(around) * Math.sin(down)]
        // White patches are larger than black ones.
        const near = patches.map(({ at, isBlack }) => ({ close: x * at[0] + y * at[1] + z * at[2] - (isBlack ? 0.012 : 0), isBlack })).sort((a, b) => b.close - a.close)
        const shade = near[0].close - near[1].close < 0.008 ? 70 : near[0].isBlack ? 32 : 218
        picture.data.set([shade, shade, shade * 0.97, 255], (row * 256 + column) * 4)
      }
    }
    c.putImageData(picture, 0, 0)
  })
}
