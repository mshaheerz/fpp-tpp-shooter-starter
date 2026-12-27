import { loadCharacterAssets } from '../character/characterAssets'
import { getCharacterDefinitionForSelection, loadStoredCharacterSelection } from '../character/characterRegistry'
import type { MapMenu } from '../MapMenu'
import { OPEN_MAP_PLAY_AREA, playAreaOf } from '../maps/mapScenes'
import type { Scene } from '../Scene'
import { prepareVehicleModels } from '../vehicle/vehicleModel'
import { WEAPONS, type WeaponId } from '../weapon/WeaponData'
import { createWeaponModel } from '../weapon/weaponModel'

/** A map must be selected for this long (ms), so looking through the list doesn't download them all. */
const PAUSE = 600

/** Download what a match needs while the player is still in the menu. */
export function preloadDuringMenu(menu: MapMenu, scene: Scene) {
  let everyMatch: Promise<unknown> | null = null
  let timer = 0
  menu.onShowMap = (id) => {
    clearTimeout(timer)
    timer = window.setTimeout(async () => {
      everyMatch ??= loadForEveryMatch()
      await everyMatch
      // Started meanwhile, or looking at another map.
      if (!menu.isOpen() || menu.shownMap !== id) return
      void scene.preloadMap(id)
      if (playAreaOf(id) >= OPEN_MAP_PLAY_AREA) void prepareVehicleModels()
    }, PAUSE)
  }
}

async function loadForEveryMatch() {
  const selection = loadStoredCharacterSelection()
  // The menu shows the player's own soldier, so that one goes first.
  await Promise.allSettled([loadCharacterAssets(getCharacterDefinitionForSelection(selection, 'player'))])
  await Promise.allSettled([
    loadCharacterAssets(getCharacterDefinitionForSelection(selection, 'enemy')),
    ...(Object.keys(WEAPONS) as WeaponId[]).map(createWeaponModel),
  ])
}
