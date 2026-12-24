import { BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial, Vector3 } from 'three'
import type { PhysicsSystem } from '../PhysicsSystem'

const DROPS = 7000
/** The rain falls in a box this wide and high (m) around the camera. */
const BOX = { width: 34, height: 13 }
const ROOF_CHECK_INTERVAL = 0.2
const UP = { x: 0, y: 1, z: 0 }

const VERT = /* glsl */ `
attribute vec3 aSeed;
uniform vec3 uEye;
uniform vec3 uBox;
uniform float uTime;
uniform float uDry;
varying float vAlong;
varying float vStrength;
void main() {
  vec3 fall = vec3(-1.6, -(17.0 + fract(aSeed.x * 91.7) * 5.0), 0.7);
  vec3 start = aSeed * uBox + fall * uTime;
  // Wrap around the camera, so the drops stay where they are when it moves.
  vec3 at = mod(start - uEye, uBox) - uBox * 0.5 + uEye;
  vec3 toEye = uEye - at;
  vec3 along = normalize(fall);
  vec3 side = normalize(cross(along, toEye));
  float distance = length(toEye);
  vStrength = smoothstep(uBox.x * 0.5, uBox.x * 0.25, distance) * smoothstep(uDry, uDry + 1.0, distance);
  vAlong = position.y;
  at += along * position.y * 0.55 + side * position.x * (0.006 + distance * 0.0009);
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
}
`
const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlong;
varying float vStrength;
void main() {
  float strength = vStrength * vAlong * (1.0 - vAlong) * 4.0 * 0.5;
  if (strength < 0.01) discard;
  gl_FragColor = vec4(uColor, strength);
}
`

/** Falling drops around the camera. */
export class Rain {
  readonly object: Mesh
  /** Whether there is a roof over the camera. */
  isCovered = false
  private readonly material: ShaderMaterial
  private roofTimer = 0
  private dry = 0

  constructor(private physics: PhysicsSystem) {
    const seeds: number[] = []
    const corners: number[] = []
    const indices: number[] = []
    for (let i = 0; i < DROPS; i++) {
      const seed = [Math.random(), Math.random(), Math.random()]
      for (const [x, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) {
        corners.push(x, y, 0)
        seeds.push(...seed)
      }
      indices.push(...[0, 1, 2, 0, 2, 3].map((corner) => i * 4 + corner))
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(corners, 3))
    geometry.setAttribute('aSeed', new Float32BufferAttribute(seeds, 3))
    geometry.setIndex(indices)
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uEye: { value: new Vector3() },
        uBox: { value: new Vector3(BOX.width, BOX.height, BOX.width) },
        uTime: { value: 0 },
        uDry: { value: 0 },
        uColor: { value: new Vector3(0.8, 0.86, 0.94) },
      },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    })
    this.object = new Mesh(geometry, this.material)
    this.object.frustumCulled = false
    this.object.renderOrder = 4
    this.object.visible = false
  }

  /** `brightness` is lower at night. */
  set(isRaining: boolean, brightness: number) {
    this.object.visible = isRaining
    this.material.uniforms.uColor.value.set(0.8, 0.86, 0.94).multiplyScalar(brightness)
  }

  update(dt: number, eye: Vector3) {
    if (!this.object.visible) return
    this.roofTimer -= dt
    if (this.roofTimer <= 0) {
      this.roofTimer = ROOF_CHECK_INTERVAL
      this.isCovered = this.physics.raycastMap(eye, UP, 25) !== null
    }
    // Under a roof the rain starts a few metres away.
    this.dry += ((this.isCovered ? 4 : 0) - this.dry) * Math.min(1, dt * 5)
    const { uniforms } = this.material
    uniforms.uTime.value += dt
    uniforms.uDry.value = this.dry
    uniforms.uEye.value.copy(eye)
  }
}
