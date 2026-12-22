import { Object3D } from 'three'
import { WEAPONS } from '../weapon/WeaponData'
import { createWeaponModel, mountWeapon } from '../weapon/weaponModel'

/**
 * Put an AK in an enemy's hand and return its muzzle (the bullet origin).
 *
 * The model is attached once its GLB is ready, which is immediate after
 * `preloadEnemyWeapon()`. Until then the returned muzzle sits at the hand.
 */
export function attachEnemyGun(hand: Object3D): Object3D {
  const muzzle = new Object3D()
  hand.add(muzzle)
  void createWeaponModel('ak47').then((gun) => {
    mountWeapon(gun, hand, WEAPONS.ak47.mount)
    gun.getObjectByName('muzzle')?.add(muzzle)
  })
  return muzzle
}

/** Load the enemy weapon ahead of the first spawn. */
export async function preloadEnemyWeapon() {
  await createWeaponModel('ak47')
}
