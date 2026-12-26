import { Vector3, type WebGLProgramParametersWithUniforms } from 'three'

/**
 * Lets shadows start right under things. The soft edge of a shadow otherwise
 * leaves a lit line between an object and the ground, so it seems to float.
 */

/** How wide the soft edge is, in pixels of the shadow picture. */
const EDGE = 2
/** Low suns stretch the edge, but a shadow shouldn't lose more than this at its far end. */
const MIN_HEIGHT = 0.25

/** Level surfaces look up their shadow this far (m) away from the sun, where it is fully dark. Shared by all materials. */
const shadowShift = { value: new Vector3() }

/** `texel` is the size (m) of a pixel of the shadow picture. */
export function setShadowShift(toSun: Vector3, texel: number) {
  const { value } = shadowShift
  const height = toSun.y / toSun.length()
  value.set(-toSun.x, 0, -toSun.z).normalize().multiplyScalar((EDGE * texel) / Math.max(MIN_HEIGHT, height))
}

export function withShadowContact(shader: WebGLProgramParametersWithUniforms) {
  shader.uniforms.shadowShift = shadowShift
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform vec3 shadowShift;')
    .replace('#include <shadowmap_vertex>', `
#ifdef USE_SHADOWMAP
  worldPosition.xyz += shadowShift * smoothstep( 0.8, 0.95, inverseTransformDirection( transformedNormal, viewMatrix ).y );
#endif
#include <shadowmap_vertex>`)
}
