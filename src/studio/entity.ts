import * as THREE from 'three'
import type { PropSpawn } from '../maps/layoutTypes'
import { loadModel, type Model } from './models'

export type EntityKind = 'playerSpawn' | 'enemySpawn' | 'waypoint' | 'prop'
export type Reactive = NonNullable<PropSpawn['reactive']>

/** Everything that is saved about an entity, in plain values. */
export interface EntityData {
  id: number
  kind: EntityKind
  x: number
  y: number
  z: number
  rotY: number
  scale: number
  asset?: string
  desiredHeight?: number
  reactive?: Reactive
  hp?: number
  /** Enemies: the route they walk. */
  patrolId?: number
  territoryRadius?: number
  /** Waypoints: the route they belong to. Their order is the order of `state.entities`. */
  routeId?: number
}

export const KIND_LABELS: Record<EntityKind, string> = {
  playerSpawn: 'Player spawn',
  enemySpawn: 'Enemy spawn',
  waypoint: 'Waypoint',
  prop: 'Prop',
}

export const KIND_COLORS: Record<EntityKind, string> = {
  playerSpawn: '#4caf7d',
  enemySpawn: '#e0615d',
  waypoint: '#42a5f5',
  prop: '#8891a0',
}

let nextId = 1

/** `road-straight` for `roads/Models/GLB format/road-straight.glb`. */
export const assetName = (asset: string) => asset.split('/').pop()!.replace(/\.glb$/, '')

/** A placed object: a spawn, a waypoint or a prop. */
export class Entity {
  /** Placed at the entity's position, so moving never depends on a model's pivot. */
  readonly root = new THREE.Group()
  readonly data: EntityData
  /** True once a prop's model turned out to be missing. */
  failed = false
  private body: THREE.Object3D
  private model: Model | null = null
  private label: THREE.Sprite | null = null
  private labelText = ''
  private removed = false

  constructor(data: Omit<EntityData, 'id'> & { id?: number }) {
    this.data = { ...data, id: data.id ?? nextId++ }
    this.body = createMarker(data.kind)
    this.root.add(this.body)
    this.root.userData.entity = this
    this.apply()
    if (data.asset) void this.showModel(data.asset)
  }

  get name(): string {
    return this.data.asset ? assetName(this.data.asset) : KIND_LABELS[this.data.kind]
  }

  /** The visible part, without the name label. */
  get visual(): THREE.Object3D {
    return this.body
  }

  update(changes: Partial<Omit<EntityData, 'id' | 'kind' | 'asset'>>) {
    Object.assign(this.data, changes)
    this.apply()
  }

  /** Go back to earlier values of this same entity. */
  restore(data: EntityData) {
    for (const key of Object.keys(this.data) as (keyof EntityData)[]) {
      if (!(key in data)) delete this.data[key]
    }
    this.update(data)
  }

  bounds(): THREE.Box3 {
    this.root.updateMatrixWorld(true)
    return new THREE.Box3().setFromObject(this.body, true)
  }

  setLabel(text: string) {
    if (text === this.labelText) return
    this.labelText = text
    this.removeLabel()
    this.label = createLabel(text, KIND_COLORS[this.data.kind])
    this.label.position.y = 1.8
    this.root.add(this.label)
  }

  dispose() {
    this.removed = true
    this.root.removeFromParent()
    this.removeLabel()
    if (!this.model) disposeMarker(this.body)
  }

  private apply() {
    const { x, y, z, rotY, scale, desiredHeight } = this.data
    this.root.position.set(x, y, z)
    this.root.rotation.y = rotY
    if (!this.model) return
    // The same sizing and grounding as `MapBuilder.place` in the game.
    const { min, max } = this.model.bounds
    const size = desiredHeight ? (scale * desiredHeight) / Math.max(0.01, max.y - min.y) : scale
    this.body.scale.setScalar(size)
    this.body.position.y = -min.y * size
  }

  private async showModel(asset: string) {
    try {
      const model = await loadModel(asset)
      if (this.removed) return
      disposeMarker(this.body)
      this.body.removeFromParent()
      this.model = model
      // The wrapper takes the scale, so the model keeps its own transform.
      this.body = new THREE.Group().add(model.template.clone(true))
      this.root.add(this.body)
      this.apply()
    } catch (error) {
      this.failed = true
      console.warn('[studio] could not load', asset, error)
    }
    window.dispatchEvent(new Event('studio-model-loaded'))
  }

  private removeLabel() {
    this.label?.removeFromParent()
    this.label?.material.map?.dispose()
    this.label?.material.dispose()
    this.label = null
  }
}

function disposeMarker(marker: THREE.Object3D) {
  marker.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    object.material.dispose()
  })
}

/** The shape for a spawn or waypoint, or a stand-in while a prop loads. */
export function createMarker(kind: EntityKind): THREE.Object3D {
  const color = KIND_COLORS[kind]
  const material = () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25 })
  const group = new THREE.Group()
  const add = (geometry: THREE.BufferGeometry, y: number, z = 0) => {
    const mesh = new THREE.Mesh(geometry, material())
    mesh.position.set(0, y, z)
    group.add(mesh)
    return mesh
  }
  if (kind === 'waypoint') {
    add(new THREE.OctahedronGeometry(0.3), 0.3)
  } else if (kind === 'prop') {
    add(new THREE.BoxGeometry(0.6, 0.6, 0.6), 0.3)
  } else {
    add(new THREE.CylinderGeometry(0.35, 0.35, 0.5, 16), 0.25)
  }
  // Only enemies start out facing a set direction.
  if (kind === 'enemySpawn') add(new THREE.ConeGeometry(0.18, 0.5, 8), 0.25, 0.6).rotation.x = Math.PI / 2
  return group
}

export function createLabel(text: string, color: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 48
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'rgba(0,0,0,0.6)'
  ctx.roundRect(0, 0, 256, 48, 6)
  ctx.fill()
  ctx.fillStyle = color
  ctx.font = 'bold 22px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, 128, 26, 244)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }))
  sprite.scale.set(4, 0.75, 1)
  return sprite
}
