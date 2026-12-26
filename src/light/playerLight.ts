import { MeshStandardMaterial, type Material, type Mesh, type Object3D } from 'three'
import { withBounce } from './bounceShader'

/** How strong the extra light on players is; set by the time of day. */
export const playerLight = { value: 0 }

/**
 * Players in the shade get some light of their own, more along their outline,
 * so that they stand out from the wall behind them. The sun leaves no room for it.
 */
const ADDED = /* glsl */ `
#ifdef USE_FOG // The menu's character stands in a scene without haze.
  {
    vec3 playerColor = material.diffuseColor;
    float playerLit = dot( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3( 0.333 ) ) / max( dot( playerColor, vec3( 0.333 ) ), 0.02 );
    float playerShade = playerLight * ( 1.0 - smoothstep( 0.35, 0.95, playerLit ) );
    float playerEdge = 1.0 - saturate( dot( normal, geometryViewDir ) );
    // Dark clothes throw back little light, so part of it doesn't depend on their colour.
    reflectedLight.indirectDiffuse += playerShade * ( playerColor * 0.24 + 0.01 + 0.05 * playerEdge * playerEdge );
  }
#endif
`

const withPlayerLight: Material['onBeforeCompile'] = (shader, renderer) => {
  withBounce(shader, renderer)
  shader.uniforms.playerLight = playerLight
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float playerLight;')
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>${ADDED}`)
}

/** Make a character easy to see in the shade. */
export function lightPlayer(root: Object3D) {
  root.traverse((object) => {
    for (const material of [(object as Mesh).material].flat()) {
      if (material instanceof MeshStandardMaterial) material.onBeforeCompile = withPlayerLight
    }
  })
}
