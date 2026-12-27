import { CapsuleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, type BufferGeometry, type Object3D } from 'three'

export type ThrowableId = 'grenade' | 'smoke'

export interface Throwable {
  name: string
  key: string
  /** Seconds from the throw to the bang, or to the smoke. */
  fuse: number
  /** Seconds from pulling the pin, for one whose countdown can begin in the hand. */
  heldFuse?: number
}

export const THROWABLES: Record<ThrowableId, Throwable> = {
  grenade: { name: 'Grenade', key: 'KeyG', fuse: 3.2, heldFuse: 5 },
  smoke: { name: 'Smoke', key: 'KeyX', fuse: 1.8 },
}
export const ALL_THROWABLES = Object.keys(THROWABLES) as ThrowableId[]

/** How many of each come with a new life where nothing has to be found. */
export const THROWABLES_PER_LIFE = 2

/** Radius (m) of what bounces around. */
export const THROWABLE_RADIUS = 0.045

const green = new MeshStandardMaterial({ color: 0x4a5a34, roughness: 0.7, metalness: 0.15 })
const steel = new MeshStandardMaterial({ color: 0x9aa09c, roughness: 0.4, metalness: 0.7 })
const grey = new MeshStandardMaterial({ color: 0x77807f, roughness: 0.6, metalness: 0.3 })
const band = new MeshStandardMaterial({ color: 0xe8ece6, roughness: 0.7 })
const yellow = new MeshStandardMaterial({ color: 0xd8b13a, roughness: 0.7 })

const shapes = {
  body: new CapsuleGeometry(0.031, 0.022, 6, 16),
  ring: new TorusGeometry(0.0312, 0.0014, 5, 24).rotateX(Math.PI / 2),
  neck: new CylinderGeometry(0.011, 0.014, 0.02, 10),
  lever: new CylinderGeometry(0.0045, 0.0045, 0.062, 6),
  pin: new TorusGeometry(0.0105, 0.0016, 5, 14),
  can: new CylinderGeometry(0.029, 0.029, 0.104, 18),
  stripe: new CylinderGeometry(0.0294, 0.0294, 0.02, 18),
  knob: new SphereGeometry(0.009, 8, 6),
}

type Part = [shape: BufferGeometry, material: MeshStandardMaterial, x: number, y: number, z: number, tilt?: number]
const PARTS: Record<ThrowableId, Part[]> = {
  grenade: [
    [shapes.body, green, 0, 0, 0], [shapes.ring, green, 0, 0.009, 0], [shapes.ring, green, 0, -0.009, 0], [shapes.ring, yellow, 0, 0.02, 0],
    [shapes.neck, steel, 0, 0.05, 0], [shapes.lever, steel, 0.027, 0.032, 0, 0.35], [shapes.pin, steel, -0.017, 0.056, 0], [shapes.knob, steel, 0, 0.06, 0],
  ],
  smoke: [
    [shapes.can, grey, 0, 0, 0], [shapes.stripe, band, 0, 0.018, 0],
    [shapes.neck, steel, 0, 0.06, 0], [shapes.lever, steel, 0.029, 0.04, 0, 0.12], [shapes.pin, steel, -0.017, 0.066, 0], [shapes.knob, steel, 0, 0.07, 0],
  ],
}

/** In its real size, standing up. */
export function createThrowableModel(id: ThrowableId): Object3D {
  const model = new Group()
  for (const [shape, material, x, y, z, tilt = 0] of PARTS[id]) {
    const mesh = new Mesh(shape, material)
    mesh.position.set(x, y, z)
    mesh.rotation.z = tilt
    mesh.castShadow = true
    model.add(mesh)
  }
  return model
}
