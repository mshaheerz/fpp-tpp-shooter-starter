import { BufferGeometry, MeshBasicMaterial, SkinnedMesh, type Object3D } from 'three'

/** What one sees of oneself: the chest and belly would fill the lower part of the view. */
const SEEN = /(Arm|Hand|Leg|Foot|Toe)/

/** Casts the shadow of the whole body without being seen. */
const unseen = new MeshBasicMaterial({ colorWrite: false, depthWrite: false })
const seenParts = new WeakMap<BufferGeometry, BufferGeometry>()

/** The body of a player who sees through its eyes: only arms and legs, with the shadow of all of it. */
export class FirstPersonBody {
  private readonly parts: Array<{ mesh: SkinnedMesh; whole: BufferGeometry; seen: BufferGeometry; shadow: SkinnedMesh }> = []

  constructor(root: Object3D) {
    const meshes: SkinnedMesh[] = []
    root.traverse((node) => {
      // The head has its own switch.
      if ((node as SkinnedMesh).isSkinnedMesh && node.name !== 'head') meshes.push(node as SkinnedMesh)
    })
    for (const mesh of meshes) {
      const shadow = new SkinnedMesh(mesh.geometry, unseen)
      shadow.name = 'shadow'
      shadow.castShadow = true
      shadow.frustumCulled = false
      shadow.visible = false
      shadow.position.copy(mesh.position)
      shadow.quaternion.copy(mesh.quaternion)
      shadow.scale.copy(mesh.scale)
      shadow.bind(mesh.skeleton, mesh.bindMatrix)
      mesh.parent!.add(shadow)
      this.parts.push({ mesh, whole: mesh.geometry, seen: seenPart(mesh), shadow })
    }
  }

  show(firstPerson: boolean) {
    for (const { mesh, whole, seen, shadow } of this.parts) {
      mesh.geometry = firstPerson ? seen : whole
      mesh.castShadow = !firstPerson
      shadow.visible = firstPerson
    }
  }
}

/** The triangles that hang mostly on the bones of arms and legs. */
function seenPart({ geometry, skeleton }: SkinnedMesh): BufferGeometry {
  let seen = seenParts.get(geometry)
  if (!seen) {
    const { skinIndex, skinWeight, position } = geometry.attributes
    const isSeen = Array.from({ length: position.count }, (_, i) => {
      let share = 0
      for (let c = 0; c < 4; c++) if (SEEN.test(skeleton.bones[skinIndex.getComponent(i, c)].name)) share += skinWeight.getComponent(i, c)
      return share > 0.5
    })
    const count = geometry.index?.count ?? position.count
    const cornerAt = (i: number) => (geometry.index ? geometry.index.getX(i) : i)
    const indices: number[] = []
    for (let i = 0; i + 2 < count; i += 3) {
      const corners = [cornerAt(i), cornerAt(i + 1), cornerAt(i + 2)]
      if (corners.every((corner) => isSeen[corner])) indices.push(...corners)
    }
    seen = new BufferGeometry()
    for (const [name, attribute] of Object.entries(geometry.attributes)) seen.setAttribute(name, attribute)
    seen.setIndex(indices)
    seenParts.set(geometry, seen)
  }
  return seen
}
