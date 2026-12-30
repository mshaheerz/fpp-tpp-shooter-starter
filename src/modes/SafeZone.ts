import { AdditiveBlending, CylinderGeometry, DoubleSide, Mesh, ShaderMaterial, Vector3 } from 'three'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import { clamp, lerp } from '../common/math'

interface Stage {
  /** Size of the zone after this stage, as a share of the play area. */
  size: number
  /** Seconds before it starts to shrink, and until it is done. */
  wait: number
  shrink: number
  /** Health lost per second outside. */
  damage: number
}

const STAGES: Stage[] = [
  { size: 0.62, wait: 50, shrink: 45, damage: 1 },
  { size: 0.38, wait: 40, shrink: 35, damage: 2 },
  { size: 0.21, wait: 35, shrink: 30, damage: 4 },
  { size: 0.1, wait: 30, shrink: 25, damage: 7 },
  { size: 0.035, wait: 25, shrink: 20, damage: 10 },
  { size: 0, wait: 20, shrink: 20, damage: 14 },
]
const WALL_HEIGHT = 70

const VERT = /* glsl */ `
varying vec3 vWorld;
varying float vUp;
void main() {
  vUp = uv.y;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  // Seen from anywhere, also where the haze ends the view.
  gl_Position.z = min(gl_Position.z, gl_Position.w);
}
`
const FRAG = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying float vUp;
void main() {
  float lines = smoothstep(0.86, 1.0, sin(vWorld.y * 2.2 - uTime * 2.0) * 0.5 + 0.5);
  float near = smoothstep(40.0, 4.0, distance(vWorld, cameraPosition));
  float strength = (0.2 + lines * 0.22 + near * 0.12) * pow(1.0 - vUp, 1.4);
  gl_FragColor = vec4(1.0, 0.36, 0.16, strength);
}
`

export interface Circle {
  readonly center: Vector3
  radius: number
}

/** Everything another computer needs to show the zone. */
export interface ZoneState {
  current: [x: number, z: number, radius: number]
  next: [x: number, z: number, radius: number]
  stage: number
  elapsed: number
}

/** The shrinking circle of a battleground, and the glowing wall around it. */
export class SafeZone {
  readonly object: Mesh
  readonly current: Circle
  /** What it is shrinking to. */
  next: Circle
  private from: Circle
  private stage = 0
  private elapsed = 0
  private readonly material: ShaderMaterial

  constructor(private nav: NavGrid, private playArea: number) {
    // Starts around the whole square map, corners included.
    this.current = { center: new Vector3(), radius: playArea * Math.SQRT2 }
    this.from = { center: new Vector3(), radius: this.current.radius }
    this.next = this.pickNext()
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uTime: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
    })
    this.object = new Mesh(new CylinderGeometry(1, 1, WALL_HEIGHT, 128, 1, true), this.material)
    this.object.frustumCulled = false
    this.object.renderOrder = 3
    this.place()
  }

  get isShrinking(): boolean {
    return this.stage < STAGES.length && this.elapsed >= STAGES[this.stage].wait
  }

  get isClosed(): boolean {
    return this.stage >= STAGES.length
  }

  /** Seconds until it starts or stops shrinking. */
  get timer(): number {
    const stage = STAGES[this.stage]
    if (!stage) return 0
    return this.isShrinking ? stage.wait + stage.shrink - this.elapsed : stage.wait - this.elapsed
  }

  get damagePerSecond(): number {
    return STAGES[Math.min(this.stage, STAGES.length - 1)].damage
  }

  /** How far outside `circle` a place is (m); negative inside. */
  static outside(circle: Circle, place: Vector3): number {
    return distXZ(circle.center, place) - circle.radius
  }

  update(dt: number) {
    const stage = STAGES[this.stage]
    if (!stage) return
    this.elapsed += dt
    const done = clamp((this.elapsed - stage.wait) / stage.shrink, 0, 1)
    this.current.radius = lerp(this.from.radius, this.next.radius, done)
    this.current.center.lerpVectors(this.from.center, this.next.center, done)
    if (done >= 1) {
      this.stage++
      this.elapsed = 0
      this.from = { center: this.next.center.clone(), radius: this.next.radius }
      if (!this.isClosed) this.next = this.pickNext()
    }
    this.place()
  }

  get state(): ZoneState {
    const pack = ({ center, radius }: Circle): [number, number, number] => [center.x, center.z, radius]
    return { current: pack(this.current), next: pack(this.next), stage: this.stage, elapsed: this.elapsed }
  }

  /** Show the zone of another computer. */
  follow({ current, next, stage, elapsed }: ZoneState) {
    this.stage = stage
    this.elapsed = elapsed
    this.current.center.set(current[0], 0, current[1])
    this.current.radius = current[2]
    this.next = { center: new Vector3(next[0], 0, next[1]), radius: next[2] }
    this.place()
  }

  /** Move the wall's pattern; also runs while the game waits. */
  animate(dt: number) {
    this.material.uniforms.uTime.value += dt
  }

  dispose() {
    this.object.removeFromParent()
    this.object.geometry.dispose()
    this.material.dispose()
  }

  private place() {
    const { center, radius } = this.current
    this.object.position.set(center.x, WALL_HEIGHT / 2 - 3, center.z)
    this.object.scale.set(Math.max(0.01, radius), 1, Math.max(0.01, radius))
  }

  /** A smaller circle inside the current one, around a place one can get to. */
  private pickNext(): Circle {
    const radius = STAGES[this.stage].size * this.playArea
    const { center } = this.current
    // The first one also has to be on the map.
    const room = Math.min(this.current.radius, this.stage === 0 ? this.playArea : Infinity) - radius
    for (let tries = 0; tries < 20; tries++) {
      const angle = Math.random() * Math.PI * 2
      const off = Math.sqrt(Math.random()) * room * 0.95
      const wanted = new Vector3(center.x + Math.cos(angle) * off, 1, center.z + Math.sin(angle) * off)
      const place = this.nav.nearestWalkable(wanted, 6)
      if (place && distXZ(place, center) <= room) return { center: place.setY(0), radius }
    }
    return { center: center.clone(), radius }
  }
}
