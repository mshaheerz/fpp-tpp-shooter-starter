import {
  AdditiveBlending, CanvasTexture, Color, ConeGeometry, DoubleSide, Group, Mesh, ShaderMaterial, SpotLight, Sprite, SpriteMaterial, Vector3,
  type PerspectiveCamera, type Scene as ThreeScene,
} from 'three'
import { isTouch } from '../common/device'

/** Someone's torch: where it is and where it shines. */
export interface TorchPose {
  at: Vector3
  direction: Vector3
}

/** The nearest ones are drawn, and only the very nearest light up what is around them. */
const MOST = 12
const LIGHTS = isTouch ? 1 : 2
/** Length and radius (m) of the beam that can be seen in the air. */
const LENGTH = 9
const RADIUS = 1.9
const COLOR = new Color(1, 0.93, 0.8)

const VERT = /* glsl */ `
varying float vAlong;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  vAlong = 0.5 - position.y / ${LENGTH.toFixed(1)};
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalMatrix * normal;
  vToEye = -view.xyz;
  gl_Position = projectionMatrix * view;
}
`
const FRAG = /* glsl */ `
uniform vec3 uColor;
varying float vAlong;
varying vec3 vNormalView;
varying vec3 vToEye;
void main() {
  // Soft at the sides, and weaker with the distance.
  float side = abs(dot(normalize(vNormalView), normalize(vToEye)));
  float strength = pow(side, 1.6) * pow(1.0 - vAlong, 2.0) * 0.55;
  gl_FragColor = vec4(uColor * strength, 1.0);
}
`

function glareTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const shade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32)
  shade.addColorStop(0, 'rgba(255, 255, 255, 1)')
  shade.addColorStop(0.12, 'rgba(255, 246, 224, 0.75)')
  shade.addColorStop(0.4, 'rgba(255, 236, 200, 0.16)')
  shade.addColorStop(1, 'rgba(255, 230, 190, 0)')
  ctx.fillStyle = shade
  ctx.fillRect(0, 0, 64, 64)
  return new CanvasTexture(canvas)
}

const DOWN = new Vector3(0, -1, 0)
const _toEye = new Vector3()

/** The torches of everyone but the player, seen at night. */
export class TorchBeams {
  private readonly object = new Group()
  private readonly beams: Array<{ cone: Mesh; glare: Sprite }> = []
  private readonly lights = Array.from({ length: LIGHTS }, () => new SpotLight(0xffeccb, 0, 26, 0.36, 0.8, 1.4))

  constructor() {
    const cone = new ConeGeometry(RADIUS, LENGTH, 20, 1, true)
    const air = new ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uColor: { value: COLOR } }, transparent: true, depthWrite: false, side: DoubleSide, blending: AdditiveBlending })
    const map = glareTexture()
    for (let i = 0; i < MOST; i++) {
      const beam = { cone: new Mesh(cone, air), glare: new Sprite(new SpriteMaterial({ map, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false })) }
      beam.cone.renderOrder = beam.glare.renderOrder = 4
      this.beams.push(beam)
      this.object.add(beam.cone, beam.glare)
    }
    for (const light of this.lights) this.object.add(light, light.target)
  }

  /** In daylight they would only cost time. */
  use(scene: ThreeScene, isDark: boolean) {
    if (isDark) scene.add(this.object)
    else this.object.removeFromParent()
  }

  update(torches: TorchPose[], camera: PerspectiveCamera) {
    const eye = camera.position
    const near = torches.sort((a, b) => a.at.distanceToSquared(eye) - b.at.distanceToSquared(eye))
    this.beams.forEach(({ cone, glare }, i) => {
      const torch = near[i]
      cone.visible = glare.visible = torch !== undefined
      if (!torch) return
      const { at, direction } = torch
      cone.position.copy(at).addScaledVector(direction, LENGTH / 2)
      cone.quaternion.setFromUnitVectors(DOWN, direction)
      const distance = _toEye.subVectors(eye, at).length()
      const facing = Math.max(0, _toEye.dot(direction) / Math.max(distance, 0.01))
      // A small light from behind or the side, and dazzling when it points this way.
      glare.position.copy(at).addScaledVector(direction, 0.04)
      glare.scale.setScalar((0.45 + distance * 0.028) * (0.7 + 1.8 * facing ** 4))
      glare.material.opacity = 0.6 + 0.4 * facing ** 2
    })
    this.lights.forEach((light, i) => {
      const torch = near[i]
      light.intensity = torch ? 12 : 0
      if (!torch) return
      light.position.copy(torch.at).addScaledVector(torch.direction, 0.3)
      light.target.position.copy(torch.at).addScaledVector(torch.direction, 10)
    })
  }
}
