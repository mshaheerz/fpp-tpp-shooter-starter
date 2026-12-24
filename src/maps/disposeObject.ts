import type { Material, Mesh, Object3D, Texture } from 'three'

/**
 * Free the graphics memory of everything in `root`. Models that are used again
 * later are sent to the graphics chip again by themselves.
 */
export function disposeObject(root: Object3D) {
  const materials = new Set<Material>()
  root.traverse((node) => {
    const mesh = node as Mesh
    if (!mesh.isMesh) return
    mesh.geometry.dispose()
    for (const material of [mesh.material].flat()) materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) (value as Texture).dispose()
    material.dispose()
  }
}
