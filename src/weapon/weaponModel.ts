import {
  Box3,
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  Euler,
  Group,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Raycaster,
  Vector3,
} from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { WEAPONS, type WeaponId, type WeaponMount } from './WeaponData'
import { glassMaterial } from './scopeModel'
import { dlog } from '../debug/log'
import { noteDownload } from '../setup/downloads'

/**
 * Weapon models, shared by the player and the enemies.
 *
 * Every model is normalized once: centered on the origin, 1 unit long, barrel
 * (or blade) along +X, top of the weapon along +Y. `mountWeapon` then converts
 * the real-world sizes in `WeaponMount` into the hand bone's local space, so a
 * weapon is the same size in every character's hands no matter how that rig is
 * scaled.
 */

const loader = new GLTFLoader()
const templates = new Map<WeaponId, Promise<Object3D>>()

const _handScale = new Vector3()
const _grip = new Vector3()
const _euler = new Euler()
const _quat = new Quaternion()

/** Returns a new instance of the weapon with `muzzle` and `eject` anchors. */
export async function createWeaponModel(id: WeaponId): Promise<Object3D> {
  let template = templates.get(id)
  if (!template) {
    template = loadTemplate(id)
    templates.set(id, template)
  }
  return (await template).clone(true)
}

/** Parent `model` to `hand`, sized and gripped as described by `mount`, and turned in the palm by `tilt`. */
export function mountWeapon(model: Object3D, hand: Object3D, mount: WeaponMount, tilt?: Quaternion) {
  hand.updateWorldMatrix(true, false)
  const handScale = hand.getWorldScale(_handScale).x || 1
  const scale = mount.length / handScale
  _quat.setFromEuler(_euler.set(...mount.rotation, 'XYZ'))
  if (tilt) _quat.multiply(tilt)
  _grip.set(...mount.grip).multiplyScalar(scale).applyQuaternion(_quat)

  model.quaternion.copy(_quat)
  model.scale.setScalar(scale)
  model.position.set(...mount.palm).divideScalar(handScale).sub(_grip)
  // `HandGrip` moves the model with the hand, and needs this place again.
  model.userData.mount = { position: model.position.clone(), quaternion: model.quaternion.clone(), tilt: tilt?.clone() }
  hand.add(model)
}

async function loadTemplate(id: WeaponId): Promise<Object3D> {
  const { modelUrl, name, mount } = WEAPONS[id]
  let raw: Object3D
  try {
    raw = (await loader.loadAsync(modelUrl, noteDownload(modelUrl))).scene
  } catch (error) {
    console.warn(`[weapon] could not load ${modelUrl}, using a placeholder`, error)
    raw = buildPlaceholderWeapon(id)
  }

  const template = new Group()
  template.name = `weapon_${id}`
  template.add(normalize(raw))
  template.add(anchor('muzzle', mount.muzzle), anchor('eject', mount.eject))
  if (mount.rail !== undefined) template.add(anchor('rail', [mount.rail, topAt(template, mount.rail, mount.muzzle[2]), mount.muzzle[2]]))
  if (mount.eyepiece) template.add(eyepiece(mount.eyepiece, mount.length))
  template.traverse((o) => {
    if ((o as Mesh).isMesh) o.castShadow = true
  })
  dlog(`[weapon] ${name} ready, ${mount.length} m long`)
  return template
}

/** The normalizing transform lives on its own node so mounting can't overwrite it. */
function normalize(raw: Object3D): Object3D {
  raw.updateMatrixWorld(true)
  const bounds = new Box3().setFromObject(raw, true)
  const size = bounds.getSize(new Vector3())
  const normalizer = new Group()
  normalizer.scale.setScalar(1 / (Math.max(size.x, size.y, size.z) || 1))
  raw.position.sub(bounds.getCenter(new Vector3()))
  normalizer.add(raw)
  return normalizer
}

/** How high the weapon is `x` along it, where a scope stands. */
function topAt(template: Object3D, x: number, z: number): number {
  template.updateMatrixWorld(true)
  const down = new Raycaster(new Vector3(), new Vector3(0, -1, 0))
  let top = -Infinity
  for (const off of [-0.04, 0, 0.04]) {
    down.ray.origin.set(x + off, 1, z + 0.0005)
    top = Math.max(top, down.intersectObject(template, true)[0]?.point.y ?? -Infinity)
  }
  return Number.isFinite(top) ? top : 0.1
}

/** The glass of a sight that is part of the gun, for `ScopeRaise`. */
function eyepiece({ at, radius }: NonNullable<WeaponMount['eyepiece']>, length: number): Object3D {
  const lens = new Mesh(new CircleGeometry(radius / length, 40).rotateY(-Math.PI / 2), glassMaterial())
  lens.name = 'lens'
  lens.userData.radius = radius
  lens.position.set(...at)
  return lens
}

function anchor(name: string, position: readonly [number, number, number]): Object3D {
  const node = new Object3D()
  node.name = name
  node.position.set(...position)
  return node
}

/** Simple box weapon, so the game stays playable without the GLB files. */
function buildPlaceholderWeapon(id: WeaponId): Object3D {
  const dark = new MeshStandardMaterial({ color: 0x2a2a2a, roughness: 0.55 })
  const wood = new MeshStandardMaterial({ color: 0x6b4a25, roughness: 0.85 })
  const root = new Group()
  const box = (material: MeshStandardMaterial, size: [number, number, number], at: [number, number, number]) => {
    const mesh = new Mesh(new BoxGeometry(...size), material)
    mesh.position.set(...at)
    root.add(mesh)
  }

  if (id === 'knife') {
    box(wood, [0.12, 0.04, 0.04], [-0.09, 0, 0])
    box(dark, [0.18, 0.03, 0.01], [0.06, 0, 0])
    return root
  }

  const isPistol = id === 'pistol'
  const bodyLength = isPistol ? 0.2 : 0.45
  box(dark, [bodyLength, 0.07, 0.05], [0, 0, 0])
  box(wood, [0.05, 0.12, 0.04], [-bodyLength * 0.35, -0.08, 0])
  if (!isPistol) {
    box(dark, [0.06, 0.16, 0.04], [0.02, -0.1, 0])
    const barrel = new Mesh(new CylinderGeometry(0.012, 0.012, 0.25, 10), dark)
    barrel.rotation.z = Math.PI / 2
    barrel.position.set(bodyLength / 2 + 0.12, 0.01, 0)
    root.add(barrel)
  }
  return root
}
