import { BackSide, Color, MeshBasicMaterial, SkinnedMesh, type Object3D } from 'three'

/** How far (px) the edge and the light around it reach. */
const EDGE = 1.6
const LIGHT = 5
/** How far (m) behind the soldier it is drawn, so that it doesn't show between the parts of the body. */
const BEHIND = 0.45

/** Red, and as wide on the screen wherever the soldier is. */
function edgeMaterial(width: number, opacity: number) {
  const material = new MeshBasicMaterial({
    color: new Color(1, 0.06, 0.03), side: BackSide, transparent: true, opacity, depthWrite: false, fog: false, toneMapped: false,
  })
  const pixel = { value: 1 / 900 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPixel = pixel
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uPixel;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec2 outward = (projectionMatrix * vec4(transformedNormal, 0.0)).xy;
        outward.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
        outward = normalize(outward + 1e-6);
        outward.x *= projectionMatrix[0][0] / projectionMatrix[1][1];
        gl_Position.xy += outward * ${width.toFixed(2)} * uPixel * 2.0 * gl_Position.w;
        vec4 behind = projectionMatrix * (mvPosition - vec4(0.0, 0.0, ${BEHIND}, 0.0));
        gl_Position.z = behind.z / behind.w * gl_Position.w;`)
  }
  material.customProgramCacheKey = () => `enemy-glow-${width}`
  return { material, pixel }
}

const EDGES = [edgeMaterial(LIGHT, 0.3), edgeMaterial(EDGE, 0.95)]

interface Outline {
  mesh: SkinnedMesh
  edges: SkinnedMesh[]
}

/** A red edge around enemies, so that they can be told from teammates. Walls hide it. */
export class EnemyGlow {
  private outlines = new Map<Object3D, Outline[]>()

  /** Put the edge on these soldiers and take it off all others. Call every frame. */
  update(soldiers: Object3D[], screenHeight: number) {
    // As wide as on a screen 900 px high.
    for (const { pixel } of EDGES) pixel.value = 1 / Math.max(500, Math.min(900, screenHeight))
    for (const [soldier, outlines] of this.outlines) {
      if (soldiers.includes(soldier)) continue
      for (const { edges } of outlines) for (const edge of edges) edge.removeFromParent()
      this.outlines.delete(soldier)
    }
    for (const soldier of soldiers) {
      if (!this.outlines.has(soldier)) this.outlines.set(soldier, outline(soldier))
      for (const { mesh, edges } of this.outlines.get(soldier)!) {
        // Soldiers far away get a rougher shape.
        for (const edge of edges) {
          edge.geometry = mesh.geometry
          edge.visible = mesh.visible
        }
      }
    }
  }
}

function outline(soldier: Object3D): Outline[] {
  const meshes: SkinnedMesh[] = []
  soldier.traverse((node) => { if ((node as SkinnedMesh).isSkinnedMesh) meshes.push(node as SkinnedMesh) })
  return meshes.map((mesh) => ({
    mesh,
    edges: EDGES.map(({ material }) => {
      const edge = new SkinnedMesh(mesh.geometry, material)
      edge.name = 'enemy-glow'
      edge.bindMode = mesh.bindMode
      edge.bind(mesh.skeleton, mesh.bindMatrix)
      edge.position.copy(mesh.position)
      edge.quaternion.copy(mesh.quaternion)
      edge.scale.copy(mesh.scale)
      edge.boundingSphere = mesh.boundingSphere
      edge.frustumCulled = mesh.frustumCulled && mesh.boundingSphere !== null
      mesh.parent!.add(edge)
      return edge
    }),
  }))
}
