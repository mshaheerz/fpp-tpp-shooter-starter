import { Data3DTexture, HalfFloatType, MeshStandardMaterial, Vector3, type Material } from 'three'
import { withShadowContact } from './shadowContact'

const nothing = () => {
  const texture = new Data3DTexture(new Uint16Array(4), 1, 1, 1)
  texture.type = HalfFloatType
  texture.needsUpdate = true
  return texture
}

/** Shared by all materials, so that changing a value here changes it everywhere. */
export const bounceUniforms = {
  /** 0 leaves the light as three works it out. */
  bounceAmount: { value: 0 },
  bounceRed: { value: nothing() },
  bounceGreen: { value: nothing() },
  bounceBlue: { value: nothing() },
  /** The outer edges of the grid's first cell, and one over its size. */
  bounceMin: { value: new Vector3() },
  bounceScale: { value: new Vector3(1, 1, 1) },
  /** One cell, as a share of the grid. */
  bounceCell: { value: new Vector3(1, 1, 1) },
}

const DECLARED = /* glsl */ `
uniform float bounceAmount;
uniform mediump sampler3D bounceRed;
uniform mediump sampler3D bounceGreen;
uniform mediump sampler3D bounceBlue;
uniform vec3 bounceMin;
uniform vec3 bounceScale;
uniform vec3 bounceCell;
`

const APPLIED = /* glsl */ `
#if defined( RE_IndirectDiffuse )
  if ( bounceAmount > 0.0 ) {
    // A vector times a matrix undoes the camera's rotation.
    vec3 bounceFlat = nonPerturbedNormal * mat3( viewMatrix );
    vec3 bounceAt = cameraPosition - vViewPosition * mat3( viewMatrix ) + bounceFlat * 0.45;
    bounceAt = ( bounceAt - bounceMin ) * bounceScale;
    // Over the outermost cell it goes over into the light without bounces.
    vec3 bounceEdge = min( bounceAt, 1.0 - bounceAt ) / bounceCell;
    bounceEdge.y = ( 1.0 - bounceAt.y ) / bounceCell.y;
    float bounceShare = bounceAmount * clamp( min( min( bounceEdge.x, bounceEdge.y ), bounceEdge.z ) - 0.5, 0.0, 1.0 );
    if ( bounceShare > 0.0 ) {
      vec4 bounceNormal = vec4( normal * mat3( viewMatrix ), 1.0 );
      vec3 bounced = max( vec3( 0.0 ), vec3(
        dot( texture( bounceRed, bounceAt ), bounceNormal ),
        dot( texture( bounceGreen, bounceAt ), bounceNormal ),
        dot( texture( bounceBlue, bounceAt ), bounceNormal ) ) );
      vec3 openLight = irradiance + iblIrradiance;
      // Eyes get used to a dark room, and players have to see each other in it.
      bounced = max( bounced, openLight * 0.65 );
      #if defined( RE_IndirectSpecular )
        // Where less light arrives, there is less to reflect.
        float bounceShade = dot( bounced, vec3( 0.333 ) ) / max( dot( openLight, vec3( 0.333 ) ), 0.001 );
        radiance *= mix( 1.0, min( bounceShade, 1.0 ), bounceShare );
      #endif
      irradiance = mix( irradiance, bounced, bounceShare );
      iblIrradiance *= 1.0 - bounceShare;
    }
  }
#endif
`

/** Maps without bounced light keep three's own shaders, so it costs them nothing. */
let isUsed = false
const seen = new WeakSet<Material>()
const compiled: WeakRef<Material>[] = []

/** Light a material with the bounced light and keep its shadows in place; for those that change their shader themselves. */
export const withBounce: Material['onBeforeCompile'] = (shader) => {
  // Always: three keeps the uniforms of the last shader it made, also when it goes back to an earlier one.
  Object.assign(shader.uniforms, bounceUniforms)
  withShadowContact(shader)
  if (!isUsed) return
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>${DECLARED}`)
    .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>${APPLIED}`)
}

/** Choose the shaders for the next map. */
export function useBounce(use: boolean) {
  if (use === isUsed) return
  isUsed = use
  for (const material of compiled) {
    const known = material.deref()
    if (known) known.needsUpdate = true
  }
}

const { prototype } = MeshStandardMaterial
/** Every other material: map, characters, guns and cars alike. */
prototype.onBeforeCompile = withBounce
prototype.customProgramCacheKey = function (this: MeshStandardMaterial) {
  // Asked for whenever a shader is chosen, so this meets every material that is drawn.
  if (!seen.has(this)) {
    seen.add(this)
    compiled.push(new WeakRef(this))
  }
  return `${isUsed}|${this.onBeforeCompile}`
}
