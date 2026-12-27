import {
  BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, RepeatWrapping,
  SRGBColorSpace, Vector2, type BufferGeometry, type Object3D,
} from 'three'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { WeaponId } from './WeaponData'
import { SCOPES, type ScopeId } from './scopes'

/** Colors of the housing, and of its rings and knobs, to go with each gun. */
interface Finish {
  housing: number
  metal: number
  /** 1 is painted, below that bare metal shows through. */
  paint: number
}

const GUNMETAL: Finish = { housing: 0x5c6066, metal: 0x787c82, paint: 0.35 }
const FINISHES: Partial<Record<WeaponId, Finish>> = {
  // Worn steel like its receiver.
  ak47: { housing: 0x63615c, metal: 0x8b8982, paint: 0.25 },
  // The green of its shell.
  vx9: { housing: 0x4d594b, metal: 0x5f6468, paint: 0.95 },
  pistol: { housing: 0x505358, metal: 0x6c7076, paint: 0.6 },
  // Old blued steel, with rings of brass.
  sniper: { housing: 0x4b5057, metal: 0xa58a55, paint: 0.2 },
}

const templates = new Map<string, Group>()

/** A scope in metres that looks along +X and stands on the origin, in the colors of the gun it is for. */
export function createScopeModel(id: ScopeId, weapon?: WeaponId): Object3D {
  const key = `${id} ${weapon ?? ''}`
  let template = templates.get(key)
  if (!template) {
    template = build(id, (weapon && FINISHES[weapon]) ?? GUNMETAL)
    templates.set(key, template)
  }
  return template.clone(true)
}

type Part = 'housing' | 'metal' | 'rubber'

function build(id: ScopeId, finish: Finish): Group {
  const { length, radius } = SCOPES[id]
  const root = new Group()
  root.name = `scope_${id}`
  const parts: Record<Part, BufferGeometry[]> = { housing: [], metal: [], rubber: [] }
  const add = (part: Part, geometry: BufferGeometry, x: number, y: number, z = 0) => {
    const plain = geometry.index ? geometry.toNonIndexed() : geometry
    parts[part].push(toCreasedNormals(plain.translate(x, y, z), 0.6))
  }
  /** A turned part along the scope, from [place along it, radius] pairs. */
  const turned = (part: Part, profile: Array<[x: number, radius: number]>) =>
    add(part, new LatheGeometry(profile.map(([x, r]) => new Vector2(r, x)), 36).rotateZ(-Math.PI / 2), 0, middle)
  /** A ring with notches for the fingers. */
  const knurled = (part: Part, r: number, height: number, notches: number) => {
    const knob = new CylinderGeometry(r, r, height, notches * 2)
    const { position } = knob.attributes
    for (let i = 0; i < position.count; i++) {
      const around = Math.round((Math.atan2(position.getZ(i), position.getX(i)) / Math.PI) * notches)
      if (around % 2) position.setXYZ(i, position.getX(i) * 0.93, position.getY(i), position.getZ(i) * 0.93)
    }
    return [part, knob] as const
  }

  const tube = radius * 0.68
  const eye = radius * 0.86
  const half = length / 2
  const middle = radius + 0.012
  const wall = 0.0016

  // One tube from the eye to the front, open at both ends down to the glass.
  const bell = length * 0.27
  turned('housing', [
    [-half + 0.007, eye - wall], [-half + 0.003, eye - wall], [-half + 0.003, eye], [-half + bell * 0.75, eye],
    [-half + bell, tube], [half - bell, tube], [half - bell * 0.35, radius], [half - 0.004, radius],
    [half - 0.0035, radius * 1.05], [half - 0.0005, radius * 1.05], [half, radius * 1.02], [half, radius - wall], [half - 0.009, radius - wall],
  ])
  // A soft ring around the eye, and one to turn the magnification.
  turned('rubber', [[-half + 0.005, eye - wall], [-half, eye - wall], [-half - 0.001, eye], [-half, eye * 1.07], [-half + 0.008, eye * 1.08], [-half + 0.009, eye]])
  const [, zoomRing] = knurled('rubber', eye * 1.05, bell * 0.32, 18)
  add('rubber', zoomRing.rotateZ(Math.PI / 2), -half + bell * 0.48, middle)
  // Thin bright lines where the parts are screwed together.
  for (const [x, r] of [[-half + bell * 0.72, eye], [half - bell * 0.3, radius]]) turned('metal', [[x - 0.0008, r], [x - 0.0006, r + 0.0005], [x + 0.0006, r + 0.0005], [x + 0.0008, r]])

  // The block in the middle with its knobs on top and on the right.
  const block = tube * 2.1
  add('housing', new CylinderGeometry(block / 2, block / 2, block, 24).rotateZ(Math.PI / 2), 0, middle)
  const knob = radius * 0.44
  for (const turn of [0, Math.PI / 2]) {
    const place = (part: Part, geometry: BufferGeometry, out: number) =>
      add(part, geometry.rotateX(turn), 0, middle + Math.cos(turn) * out, Math.sin(turn) * out)
    const foot = block / 2
    place('housing', new CylinderGeometry(knob * 1.12, knob * 1.2, radius * 0.24, 24), foot)
    place('metal', knurled('metal', knob, radius * 0.42, 14)[1], foot + radius * 0.32)
    place('housing', new CylinderGeometry(knob * 0.82, knob * 0.92, radius * 0.06, 24), foot + radius * 0.56)
  }

  // Two rings hold the tube, each with a foot and screws, on a rail.
  const ringAt = Math.max(block / 2 + length * 0.05, length * 0.155)
  const ringWide = Math.max(0.007, length * 0.055)
  for (const side of [-1, 1]) {
    const x = side * ringAt
    turned('metal', [[x - ringWide / 2, tube], [x - ringWide / 2, tube + 0.0026], [x + ringWide / 2, tube + 0.0026], [x + ringWide / 2, tube]])
    const height = middle - tube
    add('metal', new BoxGeometry(ringWide, height, tube * 1.25), x, height / 2)
    for (const z of [-1, 1]) {
      add('metal', new BoxGeometry(ringWide * 0.9, 0.006, 0.0045), x, middle, z * (tube + 0.003))
      add('rubber', new CylinderGeometry(0.0014, 0.0014, 0.0012, 6), x, middle + 0.0034, z * (tube + 0.0034))
    }
    add('metal', new CylinderGeometry(0.0034, 0.0034, tube * 1.9, 6).rotateX(Math.PI / 2), x, 0.004)
  }
  add('housing', new BoxGeometry(ringAt * 2 + ringWide * 1.6, 0.007, tube * 1.45), 0, 0)
  const slots = Math.floor((ringAt * 2) / 0.01)
  for (let i = 0; i < slots; i++) {
    const x = (i - (slots - 1) / 2) * 0.01
    if (Math.abs(Math.abs(x) - ringAt) > ringWide * 0.8) add('housing', new BoxGeometry(0.005, 0.003, tube * 1.45), x, 0.0045)
  }

  const materials = materialsOf(finish)
  for (const part of Object.keys(parts) as Part[]) {
    const mesh = new Mesh(mergeGeometries(parts[part])!, materials[part])
    mesh.castShadow = mesh.receiveShadow = true
    root.add(mesh)
  }

  const front = new Mesh(new CircleGeometry(radius - wall, 36).rotateY(Math.PI / 2), glassMaterial())
  front.position.set(half - 0.007, middle, 0)
  // The one the eye goes to; see `ScopeRaise`.
  const lens = new Mesh(new CircleGeometry(eye - wall, 40).rotateY(-Math.PI / 2), glassMaterial())
  lens.position.set(-half + 0.0055, middle, 0)
  lens.name = 'lens'
  lens.userData.radius = eye - wall
  root.add(front, lens)
  return root
}

function materialsOf({ housing, metal, paint }: Finish): Record<Part, MeshStandardMaterial> {
  const wear = wearTexture()
  return {
    housing: new MeshStandardMaterial({ color: housing, map: wear, roughnessMap: wear, bumpMap: wear, bumpScale: 0.25, roughness: 0.72, metalness: 0.75 - 0.6 * paint }),
    metal: new MeshStandardMaterial({ color: metal, map: wear, roughnessMap: wear, roughness: 0.55, metalness: 0.75 }),
    rubber: new MeshStandardMaterial({ color: 0x2b2c2e, roughness: 0.92, metalness: 0 }),
  }
}

let glass: MeshStandardMaterial | null = null

/** Coated glass: dark inside, with a violet and amber shine toward the edge. */
export function glassMaterial(): MeshStandardMaterial {
  if (glass) return glass
  const size = 128
  const texture = paint(size, (ctx) => {
    const base = ctx.createRadialGradient(size * 0.46, size * 0.44, 0, size / 2, size / 2, size / 2)
    base.addColorStop(0, '#0d1420')
    base.addColorStop(0.5, '#1d2a55')
    base.addColorStop(0.78, '#5a3a86')
    base.addColorStop(0.93, '#a8683a')
    base.addColorStop(1, '#140f12')
    ctx.fillStyle = base
    ctx.fillRect(0, 0, size, size)
    const shine = ctx.createRadialGradient(size * 0.34, size * 0.28, 0, size * 0.34, size * 0.28, size * 0.22)
    shine.addColorStop(0, 'rgba(210, 228, 255, 0.75)')
    shine.addColorStop(1, 'rgba(210, 228, 255, 0)')
    ctx.fillStyle = shine
    ctx.fillRect(0, 0, size, size)
  })
  glass = new MeshStandardMaterial({ map: texture, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.22, roughness: 0.06, metalness: 0.7 })
  return glass
}

let wear: CanvasTexture | null = null

/** Light grey with fine grain, stains and scratches. Colors are multiplied with it. */
function wearTexture(): CanvasTexture {
  if (wear) return wear
  const size = 256
  // The same marks on every scope.
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  wear = paint(size, (ctx) => {
    ctx.fillStyle = '#c4c4c4'
    ctx.fillRect(0, 0, size, size)
    for (let i = 0; i < 60; i++) {
      const [x, y, r] = [random() * size, random() * size, 8 + random() * 34]
      const stain = ctx.createRadialGradient(x, y, 0, x, y, r)
      const tone = random() < 0.6 ? 60 : 245
      stain.addColorStop(0, `rgba(${tone}, ${tone}, ${tone}, 0.2)`)
      stain.addColorStop(1, `rgba(${tone}, ${tone}, ${tone}, 0)`)
      ctx.fillStyle = stain
      ctx.fillRect(0, 0, size, size)
    }
    for (let i = 0; i < 5000; i++) {
      const tone = 110 + random() * 145
      ctx.fillStyle = `rgba(${tone}, ${tone}, ${tone}, 0.28)`
      ctx.fillRect(random() * size, random() * size, 1, 1)
    }
    for (let i = 0; i < 46; i++) {
      ctx.strokeStyle = `rgba(255, 255, 255, ${0.15 + random() * 0.4})`
      ctx.lineWidth = 0.5 + random() * 0.6
      const [x, y, angle, reach] = [random() * size, random() * size, random() * Math.PI, 5 + random() * 26]
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach)
      ctx.stroke()
    }
  })
  wear.wrapS = wear.wrapT = RepeatWrapping
  return wear
}

function paint(size: number, draw: (ctx: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  draw(canvas.getContext('2d')!)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.anisotropy = 4
  return texture
}
