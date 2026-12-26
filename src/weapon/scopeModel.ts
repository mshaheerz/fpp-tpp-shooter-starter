import { BoxGeometry, CircleGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, type Object3D } from 'three'
import { SCOPES, type ScopeId } from './scopes'

const metal = new MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.42, metalness: 0.65 })
const glass = new MeshStandardMaterial({ color: 0x24405e, roughness: 0.08, metalness: 0.9, emissive: 0x0c1a2c })

const templates = new Map<ScopeId, Group>()

/** A scope in metres that looks along +X and stands on the origin. */
export function createScopeModel(id: ScopeId): Object3D {
  let template = templates.get(id)
  if (!template) {
    template = build(id)
    templates.set(id, template)
  }
  return template.clone(true)
}

function build(id: ScopeId): Group {
  const { length, radius } = SCOPES[id]
  const root = new Group()
  root.name = `scope_${id}`
  const add = (geometry: CylinderGeometry | BoxGeometry | CircleGeometry, x: number, y: number, z = 0, material = metal): Mesh => {
    const mesh = new Mesh(geometry, material)
    mesh.position.set(x, y, z)
    mesh.castShadow = material === metal
    root.add(mesh)
    return mesh
  }
  /** A ring or tube along X, `front` and `back` being its radii at the ends. */
  const tube = (front: number, back: number, size: number) => new CylinderGeometry(front, back, size, 20).rotateZ(-Math.PI / 2)

  const middle = radius + 0.014
  const bell = length * 0.3
  add(tube(radius * 0.72, radius * 0.72, length * 0.6), 0, middle)
  add(tube(radius, radius * 0.72, bell), length / 2 - bell / 2, middle)
  add(tube(radius * 0.72, radius * 0.9, bell * 0.8), -length / 2 + bell * 0.4, middle)
  // The knobs on top and on the right.
  add(new CylinderGeometry(radius * 0.36, radius * 0.36, radius * 0.7, 12), 0, middle + radius * 0.95)
  add(new CylinderGeometry(radius * 0.36, radius * 0.36, radius * 0.7, 12).rotateX(Math.PI / 2), 0, middle, radius * 0.95)
  // The feet, and the rail they clamp on.
  for (const side of [-1, 1]) add(new BoxGeometry(length * 0.12, 0.018, radius * 1.1), side * length * 0.18, 0.009)
  add(new BoxGeometry(length * 0.62, 0.006, radius * 1.2), 0, 0.001)
  add(new CircleGeometry(radius * 0.9, 20).rotateY(Math.PI / 2), length / 2 + 0.0006, middle, 0, glass)
  // The one the eye goes to; see `ScopeRaise`.
  const lens = add(new CircleGeometry(radius * 0.8, 40).rotateY(-Math.PI / 2), -length / 2 - 0.0006, middle, 0, glass)
  lens.name = 'lens'
  lens.userData.radius = radius * 0.8
  return root
}
