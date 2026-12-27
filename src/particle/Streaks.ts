import { Color, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, type Vector3 } from 'three'

const VERT = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVelocity;
/** Start time, seconds it lasts, width (m), and how many seconds of its way it covers. */
attribute vec4 aLife;
/** Drag, and how fast it falls. */
attribute vec2 aFall;
/** The last number is 1 for what glows. */
attribute vec4 aColor;
uniform float uTime;
varying vec4 vColor;
varying float vAge;
varying vec2 vUv;

vec3 at(float seconds) {
  vec3 place = aOrigin + aVelocity * (1.0 - exp(-aFall.x * seconds)) / aFall.x;
  place.y -= 0.5 * aFall.y * seconds * seconds;
  return place;
}

void main() {
  float seconds = uTime - aLife.x;
  vAge = seconds / aLife.y;
  vColor = aColor;
  vUv = position.xy * 2.0;
  if (vAge < 0.0 || vAge >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec4 front = viewMatrix * vec4(at(seconds), 1.0);
  vec4 back = viewMatrix * vec4(at(max(0.0, seconds - aLife.w)), 1.0);
  vec2 along = front.xy - back.xy;
  float length_ = length(along);
  along = length_ > 0.0001 ? along / length_ : vec2(0.0, 1.0);
  // Far away they would be thinner than a pixel.
  float width = max(aLife.z, -front.z * 0.0016);
  vec4 view = mix(back, front, position.y + 0.5);
  view.xy += along * (position.y * width) + vec2(along.y, -along.x) * (position.x * width);
  gl_Position = projectionMatrix * view;
}
`

const FRAG = /* glsl */ `
precision highp float;
uniform float uLight;
varying vec4 vColor;
varying float vAge;
varying vec2 vUv;
void main() {
  float glow = vColor.a;
  float alpha = (1.0 - smoothstep(0.6, 1.0, vAge)) * mix(1.0, 1.0 - 0.7 * abs(vUv.x), glow);
  vec3 color = vColor.rgb * mix(uLight, 1.0 + 1.5 * (1.0 - vAge), glow);
  gl_FragColor = vec4(color * alpha, alpha * (1.0 - glow));
}
`

export interface Streak {
  time: number
  width: number
  /** How many seconds of its way it covers. */
  stretch: number
  drag?: number
  color: Color
  glows?: boolean
}

/** Sparks, chips and drops that fly off and fall, drawn all at once. */
export class Streaks {
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private next = 0
  private time = 0

  constructor(private readonly count: number) {
    const geometry = new InstancedBufferGeometry()
    const quad = new PlaneGeometry(1, 1)
    geometry.setIndex(quad.index)
    geometry.setAttribute('position', quad.getAttribute('position'))
    for (const [name, size] of [['aOrigin', 3], ['aVelocity', 3], ['aLife', 4], ['aFall', 2], ['aColor', 4]] as const) {
      geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(DynamicDrawUsage))
    }
    geometry.instanceCount = count
    this.object = new Mesh(geometry, new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 }, uLight: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    }))
    this.object.frustumCulled = false
    this.object.renderOrder = 3
  }

  add(at: Vector3, velocity: Vector3, { time, width, stretch, drag = 1, color, glows = false }: Streak) {
    const i = this.next
    this.next = (i + 1) % this.count
    const set = (name: string, ...values: number[]) => {
      const attribute = this.object.geometry.getAttribute(name) as InstancedBufferAttribute
      attribute.set(values, i * attribute.itemSize)
      attribute.needsUpdate = true
    }
    set('aOrigin', at.x, at.y, at.z)
    set('aVelocity', velocity.x, velocity.y, velocity.z)
    set('aLife', this.time, time, width, stretch)
    set('aFall', drag, 9.8)
    set('aColor', color.r, color.g, color.b, glows ? 1 : 0)
  }

  set light(light: number) {
    this.object.material.uniforms.uLight.value = light
  }

  update(dt: number) {
    this.time += dt
    this.object.material.uniforms.uTime.value = this.time
  }
}
