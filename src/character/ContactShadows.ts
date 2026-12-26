import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, PlaneGeometry, Quaternion, ShaderMaterial, Vector3, type Object3D,
} from 'three'

/** Most spots drawn at a time: four for each of the nearest characters. */
const CAPACITY = 96
/** Characters further away (m) than this get none; there the spots would be a few pixels. */
const MAX_DISTANCE = 30
const FADE_FROM = 20
const DARKNESS = 0.62
/** Height (m) of the spots above the ground, so they don't flicker. */
const LIFT = 0.006

/** Ground under a character: a point on it and which way it faces. */
export interface Footing {
  y: number
  normal: Vector3
}

export interface FootContact {
  ankle: Object3D
  toes: Object3D | null
  /** Null in the air. */
  ground: Footing | null
}

export interface BodyContact {
  root: Object3D
  feet: FootContact[]
  /** Parts that come down when crouching, sliding or lying. */
  trunk: Object3D[]
}

const UP = new Vector3(0, 1, 0)
const _at = new Vector3()
const _toes = new Vector3()
const _along = new Vector3()
const _size = new Vector3()
const _turn = new Quaternion()
const _yaw = new Quaternion()
const _matrix = new Matrix4()

const bodies = new Set<WeakRef<BodyContact>>()

/** Darken the ground where this body touches it, for as long as the body exists. */
export function trackContact(body: BodyContact) {
  bodies.add(new WeakRef(body))
}

/**
 * Soft dark spots where feet and bodies meet the ground. The sun's shadow is
 * too coarse for the few centimetres under a shoe, and without them everyone
 * seems to float.
 */
export class ContactShadows {
  readonly object: InstancedMesh
  private readonly strength = new InstancedBufferAttribute(new Float32Array(CAPACITY), 1)

  constructor() {
    const geometry = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
    this.strength.setUsage(DynamicDrawUsage)
    geometry.setAttribute('strength', this.strength)
    this.object = new InstancedMesh(geometry, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
      vertexShader: /* glsl */ `
        attribute float strength;
        varying float vStrength;
        varying vec2 vAt;
        void main() {
          vStrength = strength;
          vAt = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        varying float vStrength;
        varying vec2 vAt;
        void main() {
          gl_FragColor = vec4( 0.0, 0.0, 0.0, vStrength * ( 1.0 - smoothstep( 0.25, 1.0, length( vAt ) ) ) );
        }`,
    }), CAPACITY)
    this.object.instanceMatrix.setUsage(DynamicDrawUsage)
    this.object.frustumCulled = false
    this.object.count = 0
  }

  /** Call when everyone is posed for the next picture, seen from `eye`. */
  update(scene: Object3D, eye: Vector3) {
    this.object.count = 0
    for (const known of bodies) {
      const body = known.deref()
      if (!body) {
        bodies.delete(known)
        continue
      }
      if (!body.feet.some(({ ground }) => ground) || !isShown(body.root, scene)) continue
      const distance = body.root.getWorldPosition(_at).distanceTo(eye)
      if (distance > MAX_DISTANCE) continue
      const share = DARKNESS * Math.min(1, (MAX_DISTANCE - distance) / (MAX_DISTANCE - FADE_FROM))
      for (const foot of body.feet) this.addFoot(foot, share)
      const ground = body.feet.find((foot) => foot.ground)!.ground!
      for (const part of body.trunk) {
        part.getWorldPosition(_at)
        this.add(ground, _at.y - 0.14 - ground.y, 0.32, _along.set(0, 0, 1), 0.75, 0.75, share)
      }
    }
    this.object.instanceMatrix.needsUpdate = true
    this.strength.needsUpdate = true
  }

  private addFoot({ ankle, toes, ground }: FootContact, share: number) {
    if (!ground) return
    ankle.getWorldPosition(_at)
    let height = _at.y - 0.1
    if (toes) {
      toes.getWorldPosition(_toes)
      height = Math.min(height, _toes.y - 0.03)
      _along.copy(_toes).sub(_at)
      _at.addScaledVector(_along, 0.6)
    } else _along.set(0, 0, 1)
    this.add(ground, height - ground.y, 0.2, _along, 0.24, 0.44, share)
  }

  /** A spot under `_at`, which is `height` above the ground; it is gone at `reach`. */
  private add({ y, normal }: Footing, height: number, reach: number, along: Vector3, width: number, length: number, share: number) {
    const near = 1 - Math.max(0, height) / reach
    const i = this.object.count
    if (near <= 0 || i >= CAPACITY) return
    _at.y = y
    _at.addScaledVector(normal, LIFT)
    _turn.setFromUnitVectors(UP, normal).multiply(_yaw.setFromAxisAngle(UP, Math.atan2(along.x, along.z)))
    this.object.setMatrixAt(i, _matrix.compose(_at, _turn, _size.set(width, 1, length)))
    this.strength.setX(i, near * share)
    this.object.count++
  }
}

function isShown(object: Object3D, scene: Object3D): boolean {
  for (let at: Object3D | null = object; at; at = at.parent) {
    if (!at.visible) return false
    if (at === scene) return true
  }
  return false
}
