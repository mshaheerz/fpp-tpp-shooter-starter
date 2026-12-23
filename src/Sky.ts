import { Color, Mesh, PlaneGeometry, ShaderMaterial, SRGBColorSpace, Vector3 } from 'three'
import { noiseTexture } from './common/noiseTexture'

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

const vec3 ZENITH = vec3(0.21, 0.43, 0.73);
const vec3 MIDDLE = vec3(0.42, 0.64, 0.88);
const vec3 SUNLIGHT = vec3(1.0, 0.93, 0.78);

float cloudAt(vec2 p) {
  vec2 wind = vec2(uTime * 0.0011, uTime * 0.0004);
  float shape = texture2D(uNoise, p * 0.075 + wind).r;
  float detail = texture2D(uNoise, p * 0.31 + wind * 2.3).r;
  float edges = texture2D(uNoise, p * 0.97 + wind * 4.1).r;
  return smoothstep(0.59, 0.77, shape * 0.62 + detail * 0.30 + edges * 0.12);
}

void main() {
  vec3 dir = normalize(vDirection);
  float up = max(dir.y, 0.0);
  float toSun = max(dot(dir, uSun), 0.0);

  vec3 color = mix(MIDDLE, ZENITH, smoothstep(0.08, 0.75, up));
  color += SUNLIGHT * (0.10 * pow(toSun, 6.0) + 0.28 * pow(toSun, 90.0));

  if (dir.y > 0.01) {
    // Flat layers of cloud, seen from below: low ones bunch up toward the horizon.
    vec2 p = dir.xz / (dir.y + 0.10) * 1.7;
    float cloud = cloudAt(p);
    // Thicker towards the sun means this part is in the shade.
    float shade = clamp(cloud - cloudAt(p + uSun.xz * 0.35) + 0.55, 0.0, 1.0);
    vec3 cloudColor = mix(vec3(0.72, 0.78, 0.86), vec3(1.0, 0.99, 0.97), shade * (1.0 - cloud * 0.12));
    cloudColor += SUNLIGHT * 0.22 * pow(toSun, 10.0) * (1.0 - cloud);

    // Thin streaks much higher up.
    float streaks = texture2D(uNoise, vec2(p.x * 0.022 + p.y * 0.012, p.y * 0.10 - p.x * 0.05) + uTime * 0.0003).r;
    color = mix(color, vec3(0.93, 0.96, 1.0), 0.45 * smoothstep(0.5, 0.95, streaks) * smoothstep(0.05, 0.4, up));

    color += vec3(1.0, 0.97, 0.88) * smoothstep(0.99935, 0.99965, toSun);
    color = mix(color, cloudColor, cloud * 0.94);
  }

  color = mix(uHaze, color, smoothstep(0.0, 0.24, dir.y));
  // A little noise hides the bands in the gradient.
  color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
`

/** A blue sky with a sun and drifting clouds, fading into the haze at the horizon. */
export class Sky {
  readonly object: Mesh
  private readonly material: ShaderMaterial

  constructor(toSun: Vector3, haze: Color) {
    const { r, g, b } = haze.getRGB({ r: 0, g: 0, b: 0 }, SRGBColorSpace)
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uNoise: { value: noiseTexture() },
        uSun: { value: toSun.clone().normalize() },
        uHaze: { value: new Vector3(r, g, b) },
        uTime: { value: Math.random() * 1000 },
      },
      depthWrite: false,
    })
    this.object = new Mesh(new PlaneGeometry(2, 2), this.material)
    this.object.frustumCulled = false
    // After the solid things, so only the visible part of the sky is worked out.
    this.object.renderOrder = 1
  }

  update(dt: number) {
    this.material.uniforms.uTime.value += dt
  }
}
