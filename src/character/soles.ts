import { Matrix4, Vector3, type BufferGeometry, type Object3D, type SkinnedMesh } from 'three'

/** A point on a shoe that moves with `bone`. */
interface SolePoint {
  bone: Object3D
  local: Vector3
}

/** Directions in which a shoe's outermost points are looked up. */
const DIRECTIONS: Vector3[] = []
for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) DIRECTIONS.push(new Vector3(x, y, z).normalize())

/** The outermost points by geometry and bone, because every bot shares its model. */
const known = new WeakMap<BufferGeometry, Map<number, Vector3[]>>()

/** The outer points of what `bones` (a foot and its toes) carry; the lowest of them is what touches the ground. */
export function solePoints(root: Object3D, bones: (Object3D | null)[]): SolePoint[] {
  const points: SolePoint[] = []
  root.traverse((node) => {
    const mesh = node as SkinnedMesh
    if (!mesh.isSkinnedMesh) return
    for (const bone of bones) {
      const index = bone ? mesh.skeleton.bones.indexOf(bone as SkinnedMesh['skeleton']['bones'][number]) : -1
      if (index >= 0) for (const local of outerPoints(mesh, index)) points.push({ bone: bone!, local })
    }
  })
  return points
}

function outerPoints(mesh: SkinnedMesh, bone: number): Vector3[] {
  const { geometry, skeleton, bindMatrix } = mesh
  let byBone = known.get(geometry)
  if (!byBone) known.set(geometry, (byBone = new Map()))
  let outer = byBone.get(bone)
  if (outer) return outer

  const { position, skinIndex, skinWeight } = geometry.attributes
  const toBone = new Matrix4().multiplyMatrices(skeleton.boneInverses[bone], bindMatrix)
  const best = DIRECTIONS.map(() => ({ reach: -Infinity, point: new Vector3() }))
  const vertex = new Vector3()
  for (let i = 0; i < position.count; i++) {
    let share = 0
    for (let j = 0; j < 4; j++) if (skinIndex.getComponent(i, j) === bone) share += skinWeight.getComponent(i, j)
    if (share < 0.5) continue
    vertex.fromBufferAttribute(position, i).applyMatrix4(toBone)
    DIRECTIONS.forEach((direction, d) => {
      const reach = vertex.dot(direction)
      if (reach > best[d].reach) best[d] = { reach, point: vertex.clone() }
    })
  }
  outer = [...new Map(best.filter(({ reach }) => reach > -Infinity).map(({ point }) => [point.toArray().join(), point])).values()]
  byBone.set(bone, outer)
  return outer
}

const _point = new Vector3()

/** The point that lies furthest in a world direction, relative to `origin`; false without any points. */
export function furthest(points: SolePoint[], direction: Vector3, origin: Vector3, out: Vector3): boolean {
  let most = -Infinity
  for (const { bone, local } of points) {
    _point.copy(local).applyMatrix4(bone.matrixWorld).sub(origin)
    const reach = _point.dot(direction)
    if (reach <= most) continue
    most = reach
    out.copy(_point)
  }
  return most > -Infinity
}
