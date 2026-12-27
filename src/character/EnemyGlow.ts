import { BackSide, Color, MeshBasicMaterial, SkinnedMesh, type Object3D } from 'three'

/** Widest it gets, as a share of the screen's height. Someone far away has a thinner one, of this many metres. */
const EDGE = 0.0032
const WIDEST = 0.03
/** Never thinner than this (px), or there would be gaps. */
const THINNEST = 1.2
/** It gets fainter between these distances (m). */
const FADE = [8, 30]
const FAINTEST = 0.25
/** How far (m) behind the soldier it is drawn, so that clothes don't break it up. */
const BEHIND = 0.06

function edgeMaterial() {
  const material = new MeshBasicMaterial({
    color: new Color(1, 0.03, 0.02), side: BackSide, transparent: true, opacity: 0.9, depthWrite: false, fog: false, toneMapped: false,
  })
  const pixel = { value: 1 / 900 }
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPixel = pixel
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uPixel;\nvarying float vShown;\nvoid main() {')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec2 outward = (projectionMatrix * vec4(transformedNormal, 0.0)).xy;
        outward.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
        outward = normalize(outward + 1e-6);
        outward.x *= projectionMatrix[0][0] / projectionMatrix[1][1];
        gl_Position.xy += outward * clamp(${WIDEST} * projectionMatrix[1][1], ${THINNEST} * uPixel * 2.0 * gl_Position.w, max(${EDGE}, ${THINNEST} * uPixel) * 2.0 * gl_Position.w);
        vShown = mix(1.0, ${FAINTEST.toFixed(1)}, smoothstep(${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, -mvPosition.z));
        vec4 behind = projectionMatrix * (mvPosition - vec4(0.0, 0.0, ${BEHIND}, 0.0));
        gl_Position.z = behind.z / behind.w * gl_Position.w;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'varying float vShown;\nvoid main() {')
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.a *= vShown;')
  }
  material.customProgramCacheKey = () => 'enemy-glow'
  return { material, pixel }
}

const { material, pixel } = edgeMaterial()

interface Outline {
  mesh: SkinnedMesh
  edge: SkinnedMesh
}

/** A thin red line around enemies, so that they can be told from teammates. Walls hide it. */
export class EnemyGlow {
  private outlines = new Map<Object3D, Outline[]>()

  /** Put the edge on these soldiers and take it off all others. Call every frame. */
  update(soldiers: Object3D[], screenHeight: number) {
    pixel.value = 1 / screenHeight
    for (const [soldier, outlines] of this.outlines) {
      if (soldiers.includes(soldier)) continue
      for (const { edge } of outlines) edge.removeFromParent()
      this.outlines.delete(soldier)
    }
    for (const soldier of soldiers) {
      if (!this.outlines.has(soldier)) this.outlines.set(soldier, outline(soldier))
      for (const { mesh, edge } of this.outlines.get(soldier)!) {
        // Soldiers far away get a rougher shape.
        edge.geometry = mesh.geometry
        edge.visible = mesh.visible
      }
    }
  }
}

function outline(soldier: Object3D): Outline[] {
  const meshes: SkinnedMesh[] = []
  soldier.traverse((node) => { if ((node as SkinnedMesh).isSkinnedMesh) meshes.push(node as SkinnedMesh) })
  return meshes.map((mesh) => {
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
    return { mesh, edge }
  })
}
