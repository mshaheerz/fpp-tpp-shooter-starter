import { BoxGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, Vector3 } from 'three'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import type { MapLayout } from '../maps/layoutTypes'
import type { WeaponId } from '../weapon/WeaponData'
import { createWeaponModel } from '../weapon/weaponModel'

export type ItemKind = 'rifle' | 'vx9' | 'launcher' | 'rocket' | 'rifleAmmo' | 'pistolAmmo' | 'medkit' | 'vest'

export const ITEM_NAMES: Record<ItemKind, string> = {
  rifle: 'AK-47',
  vx9: 'VX-9',
  launcher: 'M7 rocket launcher',
  rocket: 'rocket',
  rifleAmmo: 'rifle ammo',
  pistolAmmo: 'pistol ammo',
  medkit: 'med kit',
  vest: 'vest',
}

export interface Item {
  id: number
  kind: ItemKind
  /** On the floor. */
  position: Vector3
  object: Object3D
}

/** How often each kind is found. */
const ODDS: Array<[ItemKind, number]> = [
  ['rifle', 0.09], ['vx9', 0.07], ['launcher', 0.015], ['rocket', 0.025], ['rifleAmmo', 0.29], ['pistolAmmo', 0.16], ['medkit', 0.2], ['vest', 0.15],
]
/** What people would keep things in or around, and how far (m) from its middle to look for a free spot. */
const HIDEOUTS: Array<[RegExp, reach: number, items: number]> = [
  [/\/(building-)/, 10, 3],
  [/\/(structure|tent|workbench|campfire|container|platform)/, 5, 1.5],
  [/cars\/.*\/(truck|van|delivery)/, 4, 1],
]
const ITEMS_IN_THE_OPEN = 30
const PICK_UP_REACH = 2
const DRAW_RANGE = 70
const FLOAT_HEIGHT = 0.4
/** The guns that lie around, and how long they are there (m). */
const GUNS: Partial<Record<ItemKind, [WeaponId, number]>> = { rifle: ['ak47', 0.85], vx9: ['vx9', 0.8], launcher: ['launcher', 1] }

const steel = new MeshStandardMaterial({ color: 0x4d5a3c, roughness: 0.7 })
const brass = new MeshStandardMaterial({ color: 0xe0a83a, roughness: 0.45, metalness: 0.3 })
const slate = new MeshStandardMaterial({ color: 0x3e4c60, roughness: 0.6 })
const white = new MeshStandardMaterial({ color: 0xf3f4f1, roughness: 0.6 })
const green = new MeshStandardMaterial({ color: 0x2f9a57, roughness: 0.6 })
const cloth = new MeshStandardMaterial({ color: 0x2c3440, roughness: 0.95 })
const glow = new MeshBasicMaterial({ color: 0xffc233, transparent: true, opacity: 0.45, depthWrite: false })
const cube = new BoxGeometry(1, 1, 1)
const disc = new CircleGeometry(0.42, 24).rotateX(-Math.PI / 2)

type Box = [material: MeshStandardMaterial, size: [number, number, number], at: [number, number, number]]

const MODELS: Record<Exclude<ItemKind, 'rifle' | 'vx9' | 'launcher'>, Box[]> = {
  rocket: [[steel, [0.5, 0.12, 0.12], [0, 0, 0]], [brass, [0.12, 0.13, 0.13], [0.2, 0, 0]], [slate, [0.08, 0.2, 0.2], [-0.24, 0, 0]]],
  rifleAmmo: [[steel, [0.42, 0.26, 0.24], [0, 0, 0]], [brass, [0.43, 0.06, 0.25], [0, 0.03, 0]], [steel, [0.16, 0.05, 0.05], [0, 0.17, 0]]],
  pistolAmmo: [[slate, [0.28, 0.17, 0.2], [0, 0, 0]], [brass, [0.29, 0.05, 0.21], [0, 0.02, 0]]],
  medkit: [[white, [0.42, 0.3, 0.18], [0, 0, 0]], [green, [0.2, 0.065, 0.19], [0, 0, 0]], [green, [0.065, 0.2, 0.19], [0, 0, 0]], [slate, [0.14, 0.04, 0.05], [0, 0.17, 0]]],
  vest: [
    [cloth, [0.44, 0.4, 0.2], [0, 0, 0]], [cloth, [0.09, 0.16, 0.2], [-0.14, 0.26, 0]], [cloth, [0.09, 0.16, 0.2], [0.14, 0.26, 0]],
    [steel, [0.12, 0.14, 0.05], [-0.13, -0.08, 0.12]], [steel, [0.12, 0.14, 0.05], [0.02, -0.08, 0.12]], [steel, [0.1, 0.1, 0.05], [0.15, -0.08, 0.12]],
  ],
}

async function buildModel(kind: ItemKind): Promise<Object3D> {
  const gun = GUNS[kind]
  if (gun) {
    const model = await createWeaponModel(gun[0])
    model.scale.setScalar(gun[1])
    return model
  }
  const model = new Group()
  for (const [material, size, at] of MODELS[kind as keyof typeof MODELS]) {
    const mesh = new Mesh(cube, material)
    mesh.scale.set(...size)
    mesh.position.set(...at)
    mesh.castShadow = true
    model.add(mesh)
  }
  return model
}

/** Things lying around to pick up. */
export class Loot {
  readonly object = new Group()
  private items: Item[] = []
  private clock = 0
  private nextId = 1
  /** Fired for everything that is dropped. */
  onDrop?: (item: Item) => void

  /** Fill a map: most items are around buildings, camps and trucks, some in the open. */
  scatter(nav: NavGrid, layout: MapLayout | null) {
    for (const { asset, x, z } of layout?.props ?? []) {
      const hideout = HIDEOUTS.find(([pattern]) => pattern.test(asset))
      if (!hideout) continue
      const [, reach, count] = hideout
      const items = Math.floor(count * (0.5 + Math.random()) + Math.random() * 0.5)
      for (let i = 0; i < items; i++) this.dropNear(nav, new Vector3(x, 1, z), reach, pickKind())
    }
    for (let i = 0; i < ITEMS_IN_THE_OPEN; i++) {
      const place = nav.randomWalkable()
      if (place) this.drop(pickKind(), place.setY(place.y - 1))
    }
  }

  /** Put something on a free spot within `reach` metres of a place. */
  dropNear(nav: NavGrid, around: Vector3, reach: number, kind: ItemKind) {
    const angle = Math.random() * Math.PI * 2
    const off = reach * (0.35 + Math.random() * 0.65)
    const place = nav.nearestWalkable(new Vector3(around.x + Math.cos(angle) * off, around.y, around.z + Math.sin(angle) * off), 6)
    if (place) this.drop(kind, place.setY(place.y - 1))
  }

  drop(kind: ItemKind, floor: Vector3, id = this.nextId++) {
    const object = new Group()
    object.position.copy(floor)
    const light = new Mesh(disc, glow)
    light.position.y = 0.04
    object.add(light)
    const item: Item = { id, kind, position: floor.clone(), object }
    this.items.push(item)
    this.object.add(object)
    this.onDrop?.(item)
    void buildModel(kind).then((model) => {
      model.position.y = FLOAT_HEIGHT
      object.add(model)
    })
  }

  /** The closest item within reach of someone whose middle is at `body`. */
  reachable(body: Vector3): Item | null {
    let nearest: Item | null = null
    let best = PICK_UP_REACH
    for (const item of this.items) {
      if (Math.abs(item.position.y + 1 - body.y) > 1.5) continue
      const distance = distXZ(item.position, body)
      if (distance < best) [nearest, best] = [item, distance]
    }
    return nearest
  }

  get all(): readonly Item[] {
    return this.items
  }

  find(id: number): Item | undefined {
    return this.items.find((item) => item.id === id)
  }

  take(item: Item) {
    this.items = this.items.filter((other) => other !== item)
    item.object.removeFromParent()
  }

  /** Turn the items slowly, and leave out those too far away to see. */
  animate(dt: number, viewer: Vector3) {
    this.clock += dt
    for (const { object, position } of this.items) {
      object.visible = distXZ(position, viewer) < DRAW_RANGE
      const model = object.children[1]
      if (!object.visible || !model) continue
      model.rotation.y = this.clock * 1.2 + position.x
      model.position.y = FLOAT_HEIGHT + Math.sin(this.clock * 2 + position.z) * 0.05
    }
  }

  get count(): number {
    return this.items.length
  }

  dispose() {
    this.items = []
    this.object.removeFromParent()
  }
}

function pickKind(): ItemKind {
  let left = Math.random()
  for (const [kind, odds] of ODDS) if ((left -= odds) <= 0) return kind
  return 'rifleAmmo'
}
