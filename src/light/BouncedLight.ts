import {
  Color, Data3DTexture, DataUtils, DoubleSide, HalfFloatType, LinearFilter, Vector3,
  type BufferGeometry, type Mesh, type MeshStandardMaterial, type Object3D, type Scene, type Texture,
} from 'three'
import type { Conditions } from '../weather/conditions'
import { buffersOf, type BakeJob, type Bounce, type Grid, type SkyLight, type Traced } from './bakeBounce'
import type { BounceQuestion } from './bounceWorker'
import { bounceUniforms, useBounce } from './bounceShader'

/** Distance between the points where light is worked out (m), and how many there are at most across a map. */
const STEP = 1.5
const MAX_ACROSS = 64
/** How far (m) above the ground the lowest points are, and how many lie above each other. */
const LOWEST = 0.3
const LEVELS = 7
/** How far (m) past the edge of the play area they go. */
const MARGIN = 6
/** How long (ms) new light takes to appear, if the game is already running. */
const FADE = 1500
const MAX_WORKERS = 6
/** Nothing real throws back more light than this. */
const MAX_REFLECTED = 0.8

const _step = new Vector3()

export interface LitMap {
  root: Object3D
  playArea: number
  /** Height of its flat ground. */
  floor: number
  /** Whether a thing may not stay where it is, so that it throws no light back. */
  isMoving: (object: Object3D) => boolean
}

interface Weather {
  conditions: Conditions
  photo?: SkyLight['photo']
}

type Surfaces = Pick<BakeJob, 'corners' | 'colors' | 'twoSided'>

/**
 * Light that surfaces throw onto each other: sunlit ground brightens the walls
 * beside it with its colour, and covered corners get darker. It is worked out in
 * the background whenever a map is loaded, so edited maps need no extra step.
 */
export class BouncedLight {
  /** How long the last calculation took (ms). */
  duration = 0
  /** 1 is the full effect, 0 none. */
  strength = 1
  private isEnabled = true
  private map: LitMap | null = null
  private weather: Weather | null = null
  /** What the light was last worked out for. */
  private litFor: Conditions | null = null
  private cancel: (() => void) | null = null
  /** Whether light has to be worked out. */
  private isDue = false
  /** When there was light to draw; null while there is none. */
  private since: number | null = null

  constructor(scene: Scene) {
    // Other scenes, such as the menu's character, are drawn with the same shaders.
    scene.onBeforeRender = () => {
      bounceUniforms.bounceAmount.value = this.since === null ? 0 : this.strength * Math.min(1, (performance.now() - this.since) / FADE)
    }
    scene.onAfterRender = () => { bounceUniforms.bounceAmount.value = 0 }
  }

  /** A new map, or null for none. Its light is worked out once `setLight` tells the weather. */
  setMap(map: LitMap | null) {
    this.stop()
    this.map = map
    this.weather = null
    useBounce(this.isEnabled && map !== null)
  }

  /** Other weather. `photo` is the light of a photographed sky. */
  setLight(conditions: Conditions, photo?: SkyLight['photo']) {
    this.weather = { conditions, photo }
    this.update()
  }

  /** Switched off, it costs nothing. */
  setEnabled(enabled: boolean) {
    if (enabled === this.isEnabled) return
    this.isEnabled = enabled
    useBounce(enabled && this.map !== null)
    if (enabled) this.update()
    else this.stop()
  }

  private update() {
    const { map, weather, isEnabled } = this
    if (!map || !weather || !isEnabled || weather.conditions === this.litFor) return
    this.stop()
    this.litFor = weather.conditions
    this.isDue = true
  }

  /** Start working out light that is due. Called once the game is drawn, so that loading takes no longer. */
  begin() {
    if (!this.isDue || !this.map || !this.weather) return
    this.isDue = false
    const { map, weather: { conditions: { sun, ambient, toSun }, photo } } = this
    const across = (map.playArea + MARGIN) * 2
    const count = Math.min(MAX_ACROSS, Math.ceil(across / STEP) + 1)
    const grid: Grid = {
      min: [-across / 2, map.floor + LOWEST, -across / 2],
      step: [across / (count - 1), STEP, across / (count - 1)],
      count: [count, LEVELS, count],
    }
    const job: BakeJob = {
      ...surfacesOf(map.root, map.isMoving),
      grid,
      toSun: new Vector3(...toSun).normalize().toArray(),
      sun: linear(sun.color, sun.intensity),
      sky: { up: linear(ambient.sky, ambient.intensity), down: linear(ambient.ground, ambient.intensity), photo },
    }
    this.bake(job).then(
      (light) => { if (light) this.show(light, grid) },
      (error) => console.warn('[light] without bounces', error),
    )
  }

  /** The result, or null if other light was asked for meanwhile. */
  private async bake(job: BakeJob): Promise<Bounce | null> {
    const start = performance.now()
    // Leave some of the processor to the rest of the loading.
    const count = Math.max(1, Math.min(MAX_WORKERS, Math.floor(navigator.hardwareConcurrency / 2)))
    const workers = Array.from({ length: count }, () => new Worker(new URL('./bounceWorker.ts', import.meta.url), { type: 'module' }))
    const cancelled = new Promise<null>((resolve) => { this.cancel = () => resolve(null) })
    const { cancel } = this
    const ask = <T>(worker: Worker, question: BounceQuestion, transfer: Transferable[] = []) => new Promise<T>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<T>) => resolve(data)
      worker.onerror = ({ message }) => reject(new Error(message))
      worker.postMessage(question, transfer)
    })
    const work = async () => {
      const points = job.grid.count[0] * job.grid.count[1] * job.grid.count[2]
      const shares = workers.map((_, i) => ({ first: Math.floor((points * i) / count), end: Math.floor((points * (i + 1)) / count) }))
      const channels = workers.slice(1).map(() => new MessageChannel())
      const others = channels.map(({ port1 }, i) => ({ port: port1, ...shares[i + 1] }))
      const buffers = [job.corners, job.colors, job.twoSided].map(({ buffer }) => buffer as ArrayBuffer)
      const parts = await Promise.all([
        ask<Traced>(workers[0], { job, ...shares[0], others }, [...buffers, ...others.map(({ port }) => port)]),
        ...channels.map(({ port2 }, i) => ask<Traced>(workers[i + 1], { port: port2 }, [port2])),
      ])
      return ask<Bounce>(workers[0], { parts }, parts.flatMap(buffersOf))
    }
    try {
      const light = await Promise.race([work(), cancelled])
      if (light) this.duration = performance.now() - start
      return light
    } finally {
      for (const worker of workers) worker.terminate()
      if (this.cancel === cancel) this.cancel = null
    }
  }

  private show(light: Bounce, { min, step, count }: Grid) {
    const uniforms = [bounceUniforms.bounceRed, bounceUniforms.bounceGreen, bounceUniforms.bounceBlue]
    uniforms.forEach((uniform, i) => {
      uniform.value.dispose()
      uniform.value = pictureOf(light[i], count)
    })
    bounceUniforms.bounceCell.value.set(1 / count[0], 1 / count[1], 1 / count[2])
    bounceUniforms.bounceScale.value.copy(bounceUniforms.bounceCell.value).divide(_step.fromArray(step))
    bounceUniforms.bounceMin.value.fromArray(min).addScaledVector(_step, -0.5)
    this.since = performance.now()
  }

  private stop() {
    this.isDue = false
    this.cancel?.()
    this.cancel = null
    this.litFor = null
    this.since = null
  }
}

function pictureOf(values: Float32Array, [x, y, z]: Grid['count']): Data3DTexture {
  const texture = new Data3DTexture(Uint16Array.from(values, (value) => DataUtils.toHalfFloat(value)), x, y, z)
  texture.type = HalfFloatType
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  return texture
}

const linear = (color: number, intensity: number) => new Color(color).multiplyScalar(intensity).toArray() as [number, number, number]

/** All solid triangles of the map in the world, each with one colour. */
function surfacesOf(root: Object3D, isMoving: (object: Object3D) => boolean): Surfaces {
  const meshes: Mesh<BufferGeometry, MeshStandardMaterial>[] = []
  const collect = (object: Object3D) => {
    if (isMoving(object)) return
    for (const child of object.children) collect(child)
    const { isMesh, geometry, material: own } = object as Mesh<BufferGeometry, MeshStandardMaterial | MeshStandardMaterial[]>
    // Meshes that only throw shadows repeat what is drawn.
    if (!isMesh || geometry.drawRange.count === 0) return
    const material = [own].flat()[0]
    // Light falls through leaves.
    if (material.transparent || material.alphaTest > 0 || !material.color) return
    meshes.push(object as Mesh<BufferGeometry, MeshStandardMaterial>)
  }
  root.updateMatrixWorld(true)
  collect(root)

  const sizeOf = ({ index, attributes }: BufferGeometry) => Math.floor((index?.count ?? attributes.position.count) / 3)
  const total = meshes.reduce((sum, { geometry }) => sum + sizeOf(geometry), 0)
  const corners = new Float32Array(total * 9)
  const colors = new Float32Array(total * 3)
  const twoSided = new Uint8Array(total)
  const averages = new Map<unknown, Color>()
  const point = new Vector3()
  let triangle = 0
  for (const { geometry, material: own, matrixWorld } of meshes) {
    const material = [own].flat()[0]
    const { index, attributes: { position, color } } = geometry
    const base = averageOf(material.map, averages).clone().multiply(material.color).toArray()
    const isTinted = material.vertexColors && color !== undefined
    for (let i = 0; i < sizeOf(geometry); i++, triangle++) {
      for (let k = 0; k < 3; k++) {
        const corner = index ? index.getX(i * 3 + k) : i * 3 + k
        point.fromBufferAttribute(position, corner).applyMatrix4(matrixWorld).toArray(corners, triangle * 9 + k * 3)
        for (let c = 0; c < 3; c++) colors[triangle * 3 + c] += (base[c] * (isTinted ? color.getComponent(corner, c) : 1)) / 3
      }
      for (let c = 0; c < 3; c++) colors[triangle * 3 + c] = Math.min(MAX_REFLECTED, colors[triangle * 3 + c])
      twoSided[triangle] = material.side === DoubleSide ? 1 : 0
    }
  }
  return { corners, colors, twoSided }
}

/** The colour of a picture as a whole (linear). */
function averageOf(texture: Texture | null, known: Map<unknown, Color>): Color {
  if (!texture?.image) return new Color(1, 1, 1)
  let average = known.get(texture.image)
  if (!average) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 16
    const context = canvas.getContext('2d', { willReadFrequently: true })!
    context.imageSmoothingQuality = 'high'
    context.drawImage(texture.image as CanvasImageSource, 0, 0, 16, 16)
    const { data } = context.getImageData(0, 0, 16, 16)
    average = new Color(0, 0, 0)
    const pixel = new Color()
    for (let i = 0; i < data.length; i += 4) average.add(pixel.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, 'srgb'))
    known.set(texture.image, average.multiplyScalar(4 / data.length))
  }
  return average
}
