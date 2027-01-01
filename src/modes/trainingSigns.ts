import { BoxGeometry, CanvasTexture, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { isTouch } from '../common/device'

/** A board on two posts, readable from the south. */
interface SignPlace {
  title: string
  hint?: string
  at: [x: number, z: number]
  /** Radians; it can be read from the south if left out. */
  turn?: number
  /** Width of the board (m). */
  width: number
}

/** Where the shooters stand (z), and the strips of the range on the training ground map. */
const FIRING_LINE = 90
const FIRST_STRIP = -48.5
const STRIP_WIDTH = 7
const DISTANCES = [10, 25, 50, 75, 100, 150, 200]

const SIGNS: SignPlace[] = [
  ...DISTANCES.map((distance, i): SignPlace => ({
    title: `${distance} m`,
    at: [FIRST_STRIP + i * STRIP_WIDTH, FIRING_LINE - distance - 1.2],
    // Larger far away, or nobody could read them.
    width: Math.min(5, 1.5 + distance / 45),
  })),
  { title: 'Slide', hint: 'Sprint, then C', at: [5, 85], width: 2.6 },
  { title: 'Peek', hint: 'Lean with Q and E', at: [22, 85], width: 2.6 },
  { title: 'Climb', hint: 'Jump at an edge', at: [40, 85], width: 2.6 },
  { title: 'Moving targets', hint: 'Dummies that walk and run', at: [18, 25], width: 3.4 },
  { title: 'Grenades', hint: isTouch ? 'Tap it, hold fire, let go' : 'G, then hold and let go left click', at: [-55.2, 89], width: 3.4, turn: Math.PI / 2 },
  { title: 'Smoke', hint: isTouch ? 'Tap the arrow for smoke' : 'X, then left click', at: [-84, 86.5], width: 3.4 },
  { title: 'Grenades', hint: '15, 25 and 35 m', at: [-64, 86.5], width: 3.4 },
  { title: 'Parkour', hint: 'Through the grenade yard', at: [-52.8, 102.6], width: 3.4, turn: Math.PI / 2 },
  { title: 'Parkour', hint: 'Jump to climb, sprint to flow', at: [-92.4, 102.6], width: 3.4, turn: Math.PI / 2 },
  { title: 'High bridge', hint: 'Mind the edge', at: [-113.5, 97.2], width: 2.6 },
  { title: 'Balance', hint: 'Walk slowly on the beams', at: [-109, 97.2], width: 2.6 },
  { title: 'Run and climb', hint: 'Sprint, jump at each one', at: [-104, 97.2], width: 2.6 },
  { title: 'Steps and shapes', hint: 'Watch your feet', at: [-98, 97.2], width: 2.6 },
  { title: 'Race track', hint: 'F to drive', at: [51, 91], width: 3.4, turn: -Math.PI / 2 },
]

const POST = 0.09
/** Height of a board compared with its width. */
const SHAPE = 0.5
const PIXELS = 512

export interface Signs {
  object: Group
  dispose: () => void
}

export function createSigns(): Signs {
  const object = new Group()
  const wood = new MeshStandardMaterial({ color: 0x5b4a38, roughness: 0.9 })
  const made: Array<{ dispose: () => void }> = [wood]
  const part = (geometry: BoxGeometry | PlaneGeometry, material: MeshStandardMaterial) => {
    const mesh = new Mesh(geometry, material)
    mesh.castShadow = mesh.receiveShadow = true
    made.push(geometry)
    return mesh
  }
  for (const sign of SIGNS) {
    const { at: [x, z], width } = sign
    const height = width * SHAPE
    // High enough to be seen over the targets in front of it.
    const top = 2.9 + height
    const holder = new Group()
    holder.position.set(x, 0, z)
    holder.rotation.y = sign.turn ?? 0
    for (const side of [-1, 1]) {
      const post = part(new BoxGeometry(POST, top, POST), wood)
      post.position.set(side * (width / 2 - POST), top / 2, -0.08)
      holder.add(post)
    }
    const back = part(new BoxGeometry(width, height, 0.05), wood)
    back.position.set(0, top - height / 2, -0.01)
    const picture = drawBoard(sign)
    const paint = new MeshStandardMaterial({ map: picture, roughness: 0.7 })
    made.push(picture, paint)
    const face = part(new PlaneGeometry(width, height), paint)
    face.position.set(0, top - height / 2, 0.02)
    face.castShadow = false
    holder.add(back, face)
    object.add(holder)
  }
  return { object, dispose: () => { for (const thing of made) thing.dispose() } }
}

function drawBoard({ title, hint }: SignPlace): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = PIXELS
  canvas.height = PIXELS * SHAPE
  const ctx = canvas.getContext('2d')!
  const { width, height } = canvas
  ctx.fillStyle = '#16202f'
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#ffc233'
  ctx.lineWidth = 12
  ctx.strokeRect(14, 14, width - 28, height - 28)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const write = (text: string, size: number, y: number, color: string) => {
    ctx.fillStyle = color
    ctx.font = `700 ${size}px Bahnschrift, "Arial Narrow", sans-serif`
    ctx.fillText(text, width / 2, y, width - 60)
  }
  write(title, hint ? 100 : 160, hint ? height * 0.4 : height * 0.54, '#f6f8fb')
  if (hint) write(hint, 50, height * 0.74, '#ffc233')
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 8
  return texture
}
