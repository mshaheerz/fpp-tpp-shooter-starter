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
