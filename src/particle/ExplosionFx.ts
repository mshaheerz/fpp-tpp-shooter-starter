import {
  BoxGeometry, Color, CustomBlending, DynamicDrawUsage, Euler, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, PointLight,
  Quaternion, ShaderMaterial, Vector3,
} from 'three'
import { lerp } from '../common/math'
import { noiseTexture } from '../common/noiseTexture'
import { GLSLParticleSystem } from './GLSLParticleSystem'

/** Room for about four explosions at once. */
const PUFFS = 256
const CHUNKS = 64
const SCORCHES = 10
const LIGHT_TIME = 0.45
const LIGHT_STRENGTH = 500
const SCORCH_TIME = 40
const CHUNK_TIME = 2.6

const FIRE = 0
const SMOKE = 1
const DUST = 2

const PUFF_VERT = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVelocity;
/** Start time, seconds it lasts, size (m) at the start and at the end. */
attribute vec4 aLife;
/** Kind, random number, drag, speed at which it rises. */
attribute vec4 aLook;
uniform float uTime;
varying vec2 vUv;
varying float vAge;
varying vec2 vLook;

void main() {
  float seconds = uTime - aLife.x;
  vAge = seconds / aLife.y;
  vUv = position.xy * 2.0;
  vLook = aLook.xy;
  if (vAge < 0.0 || vAge >= 1.0) {
    gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
    return;
  }
  vec3 center = aOrigin + aVelocity * (1.0 - exp(-aLook.z * seconds)) / aLook.z;
  center.y += aLook.w * seconds;
  float size = mix(aLife.z, aLife.w, 1.0 - pow(1.0 - vAge, 3.0));
  float angle = aLook.y * 6.283 + (aLook.y - 0.5) * seconds;
  vec2 corner = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * position.xy;
  vec4 view = viewMatrix * vec4(center, 1.0);
  view.xy += corner * size;
  gl_Position = projectionMatrix * view;
}
`

const PUFF_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
varying vec2 vUv;
varying float vAge;
varying vec2 vLook;

void main() {
  vec2 offset = vec2(vLook.y * 7.1, vLook.y * 3.7);
  float noise = texture2D(uNoise, vUv * 0.16 + offset + vec2(0.0, -vAge * 0.10)).r;
  float body = 1.0 - length(vUv) + (noise - 0.5) * (vLook.x < 0.5 ? 0.9 : 1.5);
  // The noise can reach past the edge of the square, so fade out before it.
  float cover = smoothstep(0.05, 0.55, body) * (1.0 - smoothstep(0.65, 1.0, length(vUv)));
  if (cover < 0.01) discard;

  vec3 color;
  float alpha;
  float glow = 0.0;
  if (vLook.x < 0.5) {
    // Fire: white-hot, then orange, then soot, from the outside in.
    float heat = body * 0.9 + noise * 0.55 - vAge * 1.35 + 0.25;
    color = mix(vec3(0.09, 0.075, 0.07), vec3(0.85, 0.20, 0.03), smoothstep(0.0, 0.35, heat));
    color = mix(color, vec3(1.0, 0.62, 0.14), smoothstep(0.3, 0.65, heat));
    color = mix(color, vec3(1.0, 0.95, 0.72), smoothstep(0.65, 1.0, heat));
    alpha = cover * (1.0 - smoothstep(0.55, 1.0, vAge));
    glow = smoothstep(0.2, 0.8, heat);
  } else {
    float shade = 0.65 + 0.5 * noise + vUv.y * 0.10;
    vec3 base = vLook.x < 1.5 ? mix(vec3(0.13, 0.12, 0.12), vec3(0.40, 0.40, 0.42), vAge) : vec3(0.56, 0.51, 0.44);
    color = base * shade;
    alpha = cover * smoothstep(0.0, 0.08, vAge) * (1.0 - vAge) * (vLook.x < 1.5 ? 0.85 : 0.75);
  }
  // Glowing parts add to what is behind them; the rest covers it.
  gl_FragColor = vec4(color * alpha, alpha * (1.0 - glow * 0.3));
}
`

const SCORCH_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uNoise;
uniform float uAge;
uniform float uSeed;
varying vec2 vUv;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float noise = texture2D(uNoise, vUv * 0.5 + uSeed).r;
  float mark = smoothstep(0.1, 0.8, 1.0 - length(p) + (noise - 0.5) * 0.8);
  gl_FragColor = vec4(vec3(0.05, 0.045, 0.04), mark * 0.78 * (1.0 - smoothstep(0.75, 1.0, uAge)));
}
`

const _at = new Vector3()
const _velocity = new Vector3()
const _matrix = new Matrix4()
const _size = new Vector3()
const _spin = new Quaternion()
const _euler = new Euler()
const HIDDEN = new Matrix4().makeScale(0, 0, 0)

const between = (min: number, max: number) => lerp(min, max, Math.random())

/** A random direction, at least `minUp` upward. */
function scatter(out: Vector3, minUp: number): Vector3 {
  const y = between(minUp, 1)
  const angle = Math.random() * Math.PI * 2
  const flat = Math.sqrt(1 - y * y)
  return out.set(Math.cos(angle) * flat, y, Math.sin(angle) * flat)
}

interface Chunk {
  position: Vector3
  velocity: Vector3
  size: number
  floor: number
  age: number
}

/**
 * What an explosion looks like: a flash that lights up its surroundings, a
 * fireball, sparks, flying pieces, dust along the ground, a column of smoke and
 * a burnt patch. Everything is made up front, so the first one doesn't stutter.
 */
export class ExplosionFx {
  readonly object = new Group()
  private readonly light = new PointLight(0xff9a45, 0, 26, 1.8)
  private readonly sparks = new GLSLParticleSystem(new Color(0xffb84d), -9)
  private readonly puffs: Mesh<InstancedBufferGeometry, ShaderMaterial>
  private readonly chunkMesh: InstancedMesh
  private readonly chunks: Chunk[] = []
  private readonly scorches: Array<{ mesh: Mesh<PlaneGeometry, ShaderMaterial>; age: number }> = []
  private time = 0
  private lightAge = LIGHT_TIME
  private nextPuff = 0
  private nextChunk = 0
  private nextScorch = 0

  constructor() {
    this.puffs = createPuffs()
    this.chunkMesh = new InstancedMesh(new BoxGeometry(1, 0.35, 0.7), new MeshStandardMaterial({ color: 0x2b2724, roughness: 0.8 }), CHUNKS)
    this.chunkMesh.frustumCulled = false
    for (let i = 0; i < CHUNKS; i++) {
      this.chunks.push({ position: new Vector3(), velocity: new Vector3(), size: 0, floor: 0, age: CHUNK_TIME })
      this.chunkMesh.setMatrixAt(i, HIDDEN)
    }
    const plane = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    for (let i = 0; i < SCORCHES; i++) {
      const mesh = new Mesh(plane, new ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader: SCORCH_FRAG,
        uniforms: { uNoise: { value: noiseTexture() }, uAge: { value: 0 }, uSeed: { value: Math.random() } },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      }))
      mesh.visible = false
      this.scorches.push({ mesh, age: 0 })
      this.object.add(mesh)
    }
    this.object.add(this.puffs, this.sparks.points, this.chunkMesh, this.light)
  }

  /** @param floor height of the ground below, or null in the air */
  spawn(center: Vector3, floor: number | null) {
    const ground = floor ?? center.y - 1
    // Smoke first, so the fire is drawn over it.
    for (let i = 0; i < 16; i++) {
      scatter(_velocity, 0).multiplyScalar(between(1.5, 5))
      this.addPuff(SMOKE, center, _velocity, between(3, 5.5), between(1.2, 2), between(4, 6.5), 1.8, between(0.6, 2))
    }
    if (floor !== null) {
      for (let i = 0; i < 14; i++) {
        const angle = ((i + Math.random()) / 14) * Math.PI * 2
        _velocity.set(Math.cos(angle), 0.06, Math.sin(angle)).multiplyScalar(between(9, 15))
        this.addPuff(DUST, _at.copy(center).setY(ground + 0.3), _velocity, between(0.9, 1.7), 0.6, between(1.8, 2.8), 3, 0.15)
      }
    }
    for (let i = 0; i < 22; i++) {
      scatter(_velocity, -0.15).multiplyScalar(between(4, 15))
      this.addPuff(FIRE, center, _velocity, between(0.5, 1.05), between(0.9, 1.6), between(2.6, 4.6), 5, 1.2)
    }
    this.addPuff(FIRE, center, _velocity.set(0, 0, 0), 0.3, 4, 8, 1, 0)

    for (let i = 0; i < 70; i++) this.sparks.spawn(center, 1, 1.2, between(7, 17), 0.4, scatter(_velocity, 0))
    for (let i = 0; i < 14; i++) {
      const chunk = this.chunks[this.nextChunk]
      this.nextChunk = (this.nextChunk + 1) % CHUNKS
      chunk.position.copy(center)
      scatter(chunk.velocity, 0.25).multiplyScalar(between(5, 11))
      chunk.size = between(0.08, 0.26)
      chunk.floor = ground
      chunk.age = 0
    }

    this.light.position.copy(center).setY(center.y + 1)
    this.lightAge = 0

    if (floor !== null) {
      const scorch = this.scorches[this.nextScorch]
      this.nextScorch = (this.nextScorch + 1) % SCORCHES
      scorch.age = 0
      scorch.mesh.visible = true
      scorch.mesh.position.set(center.x, ground + 0.02, center.z)
      scorch.mesh.rotation.y = Math.random() * Math.PI * 2
      scorch.mesh.scale.setScalar(between(5, 6.5))
    }
  }

  update(dt: number) {
    this.time += dt
    this.puffs.material.uniforms.uTime.value = this.time
    this.sparks.update(dt)
    this.lightAge += dt
    this.light.intensity = LIGHT_STRENGTH * Math.max(0, 1 - this.lightAge / LIGHT_TIME) ** 2
    for (const scorch of this.scorches) {
      if (!scorch.mesh.visible) continue
      scorch.age += dt
      scorch.mesh.material.uniforms.uAge.value = scorch.age / SCORCH_TIME
      scorch.mesh.visible = scorch.age < SCORCH_TIME
    }
    this.moveChunks(dt)
  }

  private addPuff(kind: number, at: Vector3, velocity: Vector3, life: number, from: number, to: number, drag: number, rise: number) {
    const i = this.nextPuff
    this.nextPuff = (this.nextPuff + 1) % PUFFS
    const { aOrigin, aVelocity, aLife, aLook } = this.puffs.geometry.attributes
    aOrigin.setXYZ(i, at.x, at.y, at.z).needsUpdate = true
    aVelocity.setXYZ(i, velocity.x, velocity.y, velocity.z).needsUpdate = true
    aLife.setXYZW(i, this.time, life, from, to).needsUpdate = true
    aLook.setXYZW(i, kind, Math.random(), drag, rise).needsUpdate = true
  }

  private moveChunks(dt: number) {
    this.chunks.forEach((chunk, i) => {
      if (chunk.age >= CHUNK_TIME) return
      chunk.age += dt
      chunk.velocity.y -= 14 * dt
      chunk.position.addScaledVector(chunk.velocity, dt)
      const rest = chunk.floor + chunk.size * 0.2
      if (chunk.position.y < rest && chunk.velocity.y < 0) {
        chunk.position.y = rest
        chunk.velocity.set(chunk.velocity.x * 0.45, chunk.velocity.y * -0.35, chunk.velocity.z * 0.45)
      }
      const turned = Math.min(chunk.age, 1.2) * (4 + (i % 5) * 2)
      _spin.setFromEuler(_euler.set(turned, turned * 0.7, i))
      // Shrink away at the end instead of popping out.
      _size.setScalar(chunk.size * Math.min(1, (CHUNK_TIME - chunk.age) * 3))
      this.chunkMesh.setMatrixAt(i, chunk.age < CHUNK_TIME ? _matrix.compose(chunk.position, _spin, _size) : HIDDEN)
      this.chunkMesh.instanceMatrix.needsUpdate = true
    })
  }
}

function createPuffs() {
  const geometry = new InstancedBufferGeometry()
  const quad = new PlaneGeometry(1, 1)
  geometry.setIndex(quad.index)
  geometry.setAttribute('position', quad.getAttribute('position'))
  for (const [name, size] of [['aOrigin', 3], ['aVelocity', 3], ['aLife', 4], ['aLook', 4]] as const) {
    geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(PUFFS * size), size).setUsage(DynamicDrawUsage))
  }
  geometry.instanceCount = PUFFS
  const material = new ShaderMaterial({
    vertexShader: PUFF_VERT,
    fragmentShader: PUFF_FRAG,
    uniforms: { uNoise: { value: noiseTexture() }, uTime: { value: 0 } },
    transparent: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  mesh.renderOrder = 2
  return mesh
}
