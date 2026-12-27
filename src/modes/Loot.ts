import { BoxGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, type Object3D, Vector3 } from 'three'
import { distXZ } from '../ai/enemyConstants'
import type { NavGrid } from '../ai/NavGrid'
import type { MapLayout } from '../maps/layoutTypes'
import { createScopeModel } from '../weapon/scopeModel'
import { ALL_SCOPES, SCOPES, type ScopeId } from '../weapon/scopes'
import { ALL_THROWABLES, createThrowableModel, type ThrowableId } from '../weapon/throwables'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import { createWeaponModel } from '../weapon/weaponModel'

export type ItemKind = 'rifle' | 'vx9' | 'sniper' | 'launcher' | 'rocket' | 'rifleAmmo' | 'pistolAmmo' | 'medkit' | 'vest' | ScopeId | ThrowableId

export const ITEM_NAMES: Record<ItemKind, string> = {
  rifle: 'AK-47',
  vx9: 'VX-9',
  sniper: 'sniper rifle',
  launcher: 'M7 rocket launcher',
  rocket: 'rocket',
  rifleAmmo: 'rifle ammo',
  pistolAmmo: 'pistol ammo',
  medkit: 'med kit',
  vest: 'vest',
  grenade: 'grenade',
  smoke: 'smoke grenade',
  x2: SCOPES.x2.name,
  x3: SCOPES.x3.name,
  x4: SCOPES.x4.name,
  x8: SCOPES.x8.name,
}

/** The guns among them. */
export const GUN_KINDS: Partial<Record<ItemKind, WeaponId>> = { rifle: 'ak47', vx9: 'vx9', sniper: 'sniper', launcher: 'launcher' }

/** Rounds in a new box or gun, and 1 for everything else. */
export function fullCount(kind: ItemKind): number {
  const gun = GUN_KINDS[kind]
  if (gun) return WEAPONS[gun].magSize
  return kind === 'rifleAmmo' ? 30 : kind === 'pistolAmmo' ? 15 : 1
}

/** For the hint to pick it up: ammunition with its number of rounds. */
export function describeItem({ kind, count }: Pick<Item, 'kind' | 'count'>): string {
  return kind === 'rifleAmmo' || kind === 'pistolAmmo' ? `${count} ${ITEM_NAMES[kind]}` : ITEM_NAMES[kind]
}

export interface Item {
  id: number
  kind: ItemKind
  /** Rounds, for ammunition and in guns. */
  count: number
  /** On the floor. */
  position: Vector3
  object: Object3D
}

/** How often each kind is found, compared with the others. */
const ODDS: Array<[ItemKind, number]> = [
  ['rifle', 0.09], ['vx9', 0.07], ['sniper', 0.03], ['launcher', 0.015], ['rocket', 0.025], ['rifleAmmo', 0.29], ['pistolAmmo', 0.16], ['medkit', 0.2], ['vest', 0.15],
  ['grenade', 0.08], ['smoke', 0.06], ['x2', 0.06], ['x3', 0.05], ['x4', 0.04], ['x8', 0.02],
]
const ALL_ODDS = ODDS.reduce((sum, [, odds]) => sum + odds, 0)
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
/** How long the guns that lie around are (m). */
const GUN_LENGTHS: Partial<Record<ItemKind, number>> = { rifle: 0.85, vx9: 0.8, sniper: 1.1, launcher: 1 }
/** Scopes would be hard to spot in their real size. */
const SCOPE_SCALE = 2.4
const THROWABLE_SCALE = 2.6

export const isScope = (kind: ItemKind): kind is ScopeId => (ALL_SCOPES as readonly ItemKind[]).includes(kind)

export const isThrowable = (kind: ItemKind): kind is ThrowableId => (ALL_THROWABLES as readonly ItemKind[]).includes(kind)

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

const MODELS: Record<Exclude<ItemKind, 'rifle' | 'vx9' | 'sniper' | 'launcher' | ScopeId | ThrowableId>, Box[]> = {
  rocket: [[steel, [0.5, 0.12, 0.12], [0, 0, 0]], [brass, [0.12, 0.13, 0.13], [0.2, 0, 0]], [slate, [0.08, 0.2, 0.2], [-0.24, 0, 0]]],
  rifleAmmo: [[steel, [0.42, 0.26, 0.24], [0, 0, 0]], [brass, [0.43, 0.06, 0.25], [0, 0.03, 0]], [steel, [0.16, 0.05, 0.05], [0, 0.17, 0]]],
  pistolAmmo: [[slate, [0.28, 0.17, 0.2], [0, 0, 0]], [brass, [0.29, 0.05, 0.21], [0, 0.02, 0]]],
  medkit: [[white, [0.42, 0.3, 0.18], [0, 0, 0]], [green, [0.2, 0.065, 0.19], [0, 0, 0]], [green, [0.065, 0.2, 0.19], [0, 0, 0]], [slate, [0.14, 0.04, 0.05], [0, 0.17, 0]]],
  vest: [
    [cloth, [0.44, 0.4, 0.2], [0, 0, 0]], [cloth, [0.09, 0.16, 0.2], [-0.14, 0.26, 0]], [cloth, [0.09, 0.16, 0.2], [0.14, 0.26, 0]],
    [steel, [0.12, 0.14, 0.05], [-0.13, -0.08, 0.12]], [steel, [0.12, 0.14, 0.05], [0.02, -0.08, 0.12]], [steel, [0.1, 0.1, 0.05], [0.15, -0.08, 0.12]],
  ],
}

export async function buildItemModel(kind: ItemKind): Promise<Object3D> {
  const gun = GUN_KINDS[kind]
  if (gun) {
    const model = await createWeaponModel(gun)
    model.scale.setScalar(GUN_LENGTHS[kind]!)
    return model
  }
  if (isScope(kind)) {
    const model = createScopeModel(kind)
    model.scale.setScalar(SCOPE_SCALE)
    return model
  }
  if (isThrowable(kind)) {
    const model = createThrowableModel(kind)
    model.scale.setScalar(THROWABLE_SCALE)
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
      for (let i = 0; i < items; i++) this.leaveNear(nav, new Vector3(x, 1, z), reach, pickKind())
    }
    for (let i = 0; i < ITEMS_IN_THE_OPEN; i++) {
      const place = nav.randomWalkable()
      if (place) this.leaveNear(nav, place, 0, pickKind())
    }
  }

  /** Like `dropNear`, for something new: a sniper rifle comes with its scope next to it. */
  leaveNear(nav: NavGrid, around: Vector3, reach: number, kind: ItemKind) {
    const place = this.dropNear(nav, around, reach, kind)
    if (place && kind === 'sniper') this.dropNear(nav, place.clone().setY(place.y + 1), 1.2, 'x8')
  }

  /** Put something on a free spot within `reach` metres of a place, and return where on the floor that is. */
  dropNear(nav: NavGrid, around: Vector3, reach: number, kind: ItemKind, count = fullCount(kind)): Vector3 | null {
    const angle = Math.random() * Math.PI * 2
    const off = reach * (0.35 + Math.random() * 0.65)
    const place = nav.nearestWalkable(new Vector3(around.x + Math.cos(angle) * off, around.y, around.z + Math.sin(angle) * off), 6)
    if (place) this.drop(kind, place.setY(place.y - 1), count)
    return place
  }

  drop(kind: ItemKind, floor: Vector3, count = fullCount(kind), id = this.nextId++) {
    const object = new Group()
    object.position.copy(floor)
    const light = new Mesh(disc, glow)
    light.position.y = 0.04
    object.add(light)
    const item: Item = { id, kind, count, position: floor.clone(), object }
    this.items.push(item)
    this.object.add(object)
    this.onDrop?.(item)
    void buildItemModel(kind).then((model) => {
      model.position.y = FLOAT_HEIGHT
      object.add(model)
    })
  }

  /** Everything within reach of someone whose middle is at `body`, the closest first. */
  around(body: Vector3): Item[] {
    return this.items
      .filter(({ position }) => Math.abs(position.y + 1 - body.y) <= 1.5 && distXZ(position, body) < PICK_UP_REACH)
      .sort((a, b) => distXZ(a.position, body) - distXZ(b.position, body))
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
  let left = Math.random() * ALL_ODDS
  for (const [kind, odds] of ODDS) if ((left -= odds) <= 0) return kind
  return 'rifleAmmo'
}
