import { Color, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3, type Texture } from 'three'
import { noiseTexture } from './common/noiseTexture'
import type { Conditions } from './weather/conditions'

const VERT = /* glsl */ `
varying vec3 vDirection;
void main() {
  // Covers the whole screen, behind everything else.
  gl_Position = vec4(position.xy, 1.0, 1.0);
  vec4 view = inverse(projectionMatrix) * gl_Position;
  vDirection = transpose(mat3(viewMatrix)) * (view.xyz / view.w);
}
`

// Colours are display values, like the haze: neither goes through tone mapping,
// so the sky meets the hazy distance without a line.
const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform vec3 uSun;
uniform vec3 uHaze;
uniform float uTime;
varying vec3 vDirection;

uniform vec3 uZenith;
uniform vec3 uMiddle;
uniform vec3 uGlow;
uniform vec3 uCloudLight;
uniform vec3 uCloudShade;
uniform float uCover;
uniform float uStars;
uniform sampler2D uPhoto;
uniform bool uHasPhoto;

float cloudAt(vec2 p) {
  vec2 wind = vec2(uTime * 0.0011, uTime * 0.0004);
  float shape = texture2D(uNoise, p * 0.075 + wind).r;
  float detail = texture2D(uNoise, p * 0.31 + wind * 2.3).r;
  float edges = texture2D(uNoise, p * 0.97 + wind * 4.1).r;
  return smoothstep(0.59 - uCover, 0.77 - uCover, shape * 0.62 + detail * 0.30 + edges * 0.12);
}

void main() {
  vec3 dir = normalize(vDirection);
  float up = max(dir.y, 0.0);
  float toSun = max(dot(dir, uSun), 0.0);

  vec3 color = mix(uMiddle, uZenith, smoothstep(0.08, 0.75, up));
  if (uStars > 0.0 && dir.y > 0.0) {
    // One star at most in each cell of a grid around the sky.
    vec3 cell = floor(dir * 95.0);
    vec3 random = fract(sin(vec3(dot(cell, vec3(127.1, 311.7, 74.7)), dot(cell, vec3(269.5, 183.3, 246.1)), dot(cell, vec3(113.5, 271.9, 124.6)))) * 43758.5453);
    float off = length(fract(dir * 95.0) - 0.25 - random * 0.5);
    color += vec3(0.85, 0.9, 1.0) * uStars * step(0.93, random.x) * smoothstep(0.16, 0.0, off) * (0.35 + 0.65 * random.y);
  }
  color += uGlow * (0.10 * pow(toSun, 6.0) + 0.28 * pow(toSun, 90.0));

  if (dir.y > 0.01) {
    // Flat layers of cloud, seen from below: low ones bunch up toward the horizon.
    vec2 p = dir.xz / (dir.y + 0.10) * 1.7;
    float cloud = cloudAt(p);
    // Thicker towards the sun means this part is in the shade.
    float shade = clamp(cloud - cloudAt(p + uSun.xz * 0.35) + 0.55, 0.0, 1.0);
    vec3 cloudColor = mix(uCloudShade, uCloudLight, shade * (1.0 - cloud * 0.12));
    cloudColor += uGlow * 0.22 * pow(toSun, 10.0) * (1.0 - cloud);

    // Thin streaks much higher up.
    float streaks = texture2D(uNoise, vec2(p.x * 0.022 + p.y * 0.012, p.y * 0.10 - p.x * 0.05) + uTime * 0.0003).r;
    color = mix(color, uCloudLight, 0.45 * smoothstep(0.5, 0.95, streaks) * smoothstep(0.05, 0.4, up));

    color += uGlow * smoothstep(0.99935, 0.99965, toSun);
    color = mix(color, cloudColor, cloud * 0.94);
  }

  float clear = smoothstep(0.0, 0.24, dir.y);
  if (uHasPhoto) {
    vec2 at = vec2(atan(dir.z, dir.x) * 0.15915494 + 0.5, asin(clamp(dir.y, -1.0, 1.0)) * 0.31830989 + 0.5);
    color = sRGBTransferOETF(texture2D(uPhoto, at)).rgb;
    clear = smoothstep(0.0, 0.07, dir.y);
  }
  color = mix(uHaze, color, clear);
  // A little noise hides the bands in the gradient.
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
`

const _color = new Color()

/** The sky with its sun or moon, stars and drifting clouds, fading into the haze at the horizon. */
export class Sky {
  readonly object: Mesh
  private readonly material: ShaderMaterial

  /** What the picture is made of; the debug menu changes it, too. */
  get uniforms(): ShaderMaterial['uniforms'] {
    return this.material.uniforms
  }

  constructor() {
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uNoise: { value: noiseTexture() },
        uSun: { value: new Vector3(0, 1, 0) },
        uHaze: { value: new Vector3() },
        uZenith: { value: new Vector3() },
        uMiddle: { value: new Vector3() },
        uGlow: { value: new Vector3() },
        uCloudLight: { value: new Vector3() },
        uCloudShade: { value: new Vector3() },
        uCover: { value: 0 },
        uStars: { value: 0 },
        uPhoto: { value: null },
        uHasPhoto: { value: false },
        uTime: { value: Math.random() * 1000 },
      },
      depthWrite: false,
    })
    this.object = new Mesh(new PlaneGeometry(2, 2), this.material)
    this.object.frustumCulled = false
    // After the solid things, so only the visible part of the sky is worked out.
    this.object.renderOrder = 1
  }

  setConditions({ sky, haze, toSun }: Conditions) {
    const { uniforms } = this.material
    const setColor = (name: string, color: number) => {
      const { r, g, b } = _color.set(color).getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
      uniforms[name].value.set(r, g, b)
    }
    setColor('uHaze', haze)
    setColor('uZenith', sky.zenith)
    setColor('uMiddle', sky.middle)
    setColor('uGlow', sky.glow)
    setColor('uCloudLight', sky.cloudLight)
    setColor('uCloudShade', sky.cloudShade)
    uniforms.uCover.value = sky.cover
    uniforms.uStars.value = sky.stars
    uniforms.uSun.value.set(...toSun).normalize()
  }

  /** Show a photograph of a whole sky, or the drawn sky with null. */
  setPhoto(picture: Texture | null) {
    this.material.uniforms.uPhoto.value = picture
    this.material.uniforms.uHasPhoto.value = picture !== null
  }

  update(dt: number) {
    this.material.uniforms.uTime.value += dt
  }
}
