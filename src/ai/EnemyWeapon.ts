import { Object3D, type BufferGeometry, type Mesh } from 'three'
import { coarseGeometry } from '../character/coarseGeometry'
import { WEAPONS } from '../weapon/WeaponData'
import { createWeaponModel, mountWeapon } from '../weapon/weaponModel'

/** Size of the smallest detail on guns far away, of a gun that is 1 long. */
const COARSE_DETAIL = 0.014

export interface EnemyGun {
  /** Where bullets start. */
  readonly muzzle: Object3D
  /** Null until its file is ready. */
  readonly model: Object3D | null
  /** Draw a rougher gun, for soldiers farther from the player. */
  setCoarse(coarse: boolean): void
}

/** Rougher versions of the gun's geometries, shared by all enemies. */
const coarseVersions = new Map<BufferGeometry, BufferGeometry>()

/**
 * Put an AK in an enemy's hand.
 *
 * The model is attached once its GLB is ready, which is immediate after
 * `preloadEnemyWeapon()`. Until then the muzzle sits at the hand.
 */
export function attachEnemyGun(hand: Object3D): EnemyGun {
  const muzzle = new Object3D()
  hand.add(muzzle)
  const parts: Array<[mesh: Mesh, fine: BufferGeometry, coarse: BufferGeometry]> = []
  let isCoarse = false
  let model: Object3D | null = null
  const show = () => {
    for (const [mesh, fine, coarse] of parts) mesh.geometry = isCoarse ? coarse : fine
  }
  void createWeaponModel('ak47').then((gun) => {
    for (const mesh of meshesOf(gun)) parts.push([mesh, mesh.geometry, coarseOf(mesh)])
    mountWeapon(gun, hand, WEAPONS.ak47.mount)
    gun.getObjectByName('muzzle')?.add(muzzle)
    model = gun
    show()
  })
  return {
    muzzle,
    get model() { return model },
    setCoarse(coarse) {
      if (coarse === isCoarse) return
      isCoarse = coarse
      show()
    },
  }
}

/** Load the enemy weapon ahead of the first spawn. */
export async function preloadEnemyWeapon() {
  for (const mesh of meshesOf(await createWeaponModel('ak47'))) coarseOf(mesh)
}

function meshesOf(model: Object3D): Mesh[] {
  const meshes: Mesh[] = []
  model.traverse((node) => {
    if ((node as Mesh).isMesh) meshes.push(node as Mesh)
  })
  return meshes
}

function coarseOf(mesh: Mesh): BufferGeometry {
  let coarse = coarseVersions.get(mesh.geometry)
  if (!coarse) {
    const { boundingBox } = mesh.geometry
    if (!boundingBox) mesh.geometry.computeBoundingBox()
    const { min, max } = mesh.geometry.boundingBox!
    coarse = coarseGeometry(mesh.geometry, COARSE_DETAIL * Math.max(max.x - min.x, max.y - min.y, max.z - min.z))
    coarseVersions.set(mesh.geometry, coarse)
  }
  return coarse
}
