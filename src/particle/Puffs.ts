import {
  Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, ShaderMaterial, type Vector3,
} from 'three'
import { noiseTexture } from '../common/noiseTexture'

const VERT = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVelocity;
/** Start time, seconds it lasts, size (m) at the start and at the end. */
attribute vec4 aLife;
/** Random number, drag, speed at which it rises, opacity. */
attribute vec4 aLook;
/** Seconds to appear, and to fade away. */
attribute vec2 aFade;
attribute vec3 aColor;
uniform float uTime;
uniform float uNear;
varying vec2 vUv;
varying float vAge;
varying float vSeed;
varying vec4 vColor;

void main() {
  float seconds = uTime - aLife.x;
  vAge = seconds / aLife.y;
  vUv = position.xy * 2.0;
  vSeed = aLook.x;
  if (vAge < 0.0 || vAge >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec3 center = aOrigin + aVelocity * (1.0 - exp(-aLook.y * seconds)) / aLook.y;
  center.y += aLook.z * seconds;
  float size = mix(aLife.z, aLife.w, 1.0 - pow(1.0 - vAge, 3.0));
  float angle = aLook.x * 6.283 + (aLook.x - 0.5) * seconds * 0.5;
  vec2 corner = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * position.xy;
  vec4 view = viewMatrix * vec4(center, 1.0);
  float shown = smoothstep(0.0, aFade.x, seconds) * (1.0 - smoothstep(aLife.y - aFade.y, aLife.y, seconds));
  // Right in front of the eye they would cover the whole screen, many times over.
  shown *= smoothstep(uNear, uNear * 2.0, -view.z);
  vColor = vec4(aColor, aLook.w * shown);
  if (vColor.a < 0.004) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  view.xy += corner * size;
  gl_Position = projectionMatrix * view;
}
`

const FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform float uLight;
varying vec2 vUv;
varying float vAge;
varying float vSeed;
varying vec4 vColor;

void main() {
  float noise = texture2D(uNoise, vUv * 0.17 + vec2(vSeed * 7.1, vSeed * 3.7 - vAge * 0.12)).r;
  float edge = length(vUv);
  float cover = smoothstep(0.05, 0.6, 1.0 - edge + (noise - 0.5) * 1.3) * (1.0 - smoothstep(0.65, 1.0, edge));
  float alpha = cover * vColor.a;
  if (alpha < 0.01) discard;
  gl_FragColor = vec4(vColor.rgb * (0.72 + 0.42 * noise + vUv.y * 0.08) * uLight * alpha, alpha);
}
`

export interface Puff {
  /** Seconds until it appears, and how long it lasts. */
  delay?: number
  time: number
  /** Size (m) at the start and at the end. */
  size: [number, number]
  color: Color
  opacity: number
  drag: number
  /** Speed (m/s) at which it rises. */
  rise?: number
  /** Seconds to appear, and to fade away. */
  fade: [number, number]
}

/** Soft clouds of dust or smoke that always face the camera, drawn all at once. */
export class Puffs {
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private next = 0
  private time = 0

  /** Puffs closer to the eye than `near` (m) are left out. */
  constructor(private readonly count: number, near = 0.15) {
    const geometry = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.getAttribute('position'))
    for (const [name, size] of [['aOrigin', 3], ['aVelocity', 3], ['aLife', 4], ['aLook', 4], ['aFade', 2], ['aColor', 3]] as const) {
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage))
    }
    geometry.instanceCount = count
    this.object = new Mesh(geometry, new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uLight: { value: 1 }, uNear: { value: near } },
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    }))
    this.object.frustumCulled = false
    this.object.renderOrder = 2
  }

  add(at: Vector3, velocity: Vector3, { delay = 0, time, size, color, opacity, drag, rise = 0, fade }: Puff) {
    const i = this.next
    this.next = (i + 1) % this.count
    const set = (name: string, ...values: number[]) => {
      const attribute = this.object.geometry.getAttribute(name) as InstancedBufferAttribute
      attribute.set(values, i * attribute.itemSize)
      attribute.needsUpdate = true
    }
    set('aOrigin', at.x, at.y, at.z)
    set('aVelocity', velocity.x, velocity.y, velocity.z)
    set('aLife', this.time + delay, time, ...size)
    set('aLook', Math.random(), drag, rise, opacity)
    set('aFade', ...fade)
    set('aColor', color.r, color.g, color.b)
  }

  /** How bright it is around them, 0 to 1. */
  set light(light: number) {
    this.object.material.uniforms.uLight.value = light
  }

  update(dt: number) {
    this.time += dt
    this.object.material.uniforms.uTime.value = this.time
  }

  clear() {
    const life = this.object.geometry.getAttribute('aLife') as InstancedBufferAttribute
    life.array.fill(0)
    life.needsUpdate = true
  }
}
