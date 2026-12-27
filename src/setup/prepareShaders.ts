import type { Camera, Mesh, Scene, Texture, WebGLProgram, WebGLRenderer } from 'three'

/** Longest wait (s); after that, drawing goes ahead and the driver finishes what is left. */
const PATIENCE = 20
/** How often to look whether the driver is done (ms). */
const INTERVAL = 15

/**
 * Let the graphics driver build the shaders for everything in the scene, hidden
 * things included. It works in the background, while drawing right away would
 * freeze the page until each one is done. The lights must be as they will be.
 */
export async function prepareShaders(gl: WebGLRenderer, scene: Scene, camera: Camera, onProgress?: (done: number) => void) {
  gl.compile(scene, camera)
  const giveUp = performance.now() + PATIENCE * 1000
  // Those from before are ready already, and would make it look further than it is.
  const waiting = unready(gl)
  let left = waiting
  while (left > 0 && performance.now() < giveUp) {
    onProgress?.(1 - left / waiting)
    await new Promise((resolve) => setTimeout(resolve, INTERVAL))
    left = unready(gl)
  }
  onProgress?.(1)
}

/** How many shaders the driver is still working on. */
function unready({ info }: WebGLRenderer): number {
  // three's types leave out `isReady`.
  return (info.programs ?? []).filter((program) => !(program as WebGLProgram & { isReady(): boolean }).isReady()).length
}

/** Send the scene's pictures to the graphics chip, a few at a time so the page stays responsive. */
export async function uploadTextures(gl: WebGLRenderer, scene: Scene, onProgress?: (done: number) => void) {
  const textures = new Set<Texture>()
  scene.traverse((node) => {
    for (const material of [(node as Mesh).material ?? []].flat()) {
      for (const value of Object.values(material)) if ((value as Texture | null)?.isTexture) textures.add(value as Texture)
    }
  })
  let start = performance.now()
  let sent = 0
  for (const texture of textures) {
    onProgress?.(sent++ / textures.size)
    if (texture.image) gl.initTexture(texture)
    if (performance.now() - start < 30) continue
    await new Promise((resolve) => setTimeout(resolve))
    start = performance.now()
  }
}
