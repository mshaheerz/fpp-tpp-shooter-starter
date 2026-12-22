import type { MapMenu } from '../MapMenu'
import { MAPS } from '../maps'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { CharacterSelection } from '../character/characterRegistry'
import { dlog } from '../debug/log'
import type { TdmConfig } from '../modes/TdmMatch'

export interface LoadingUi {
  show(text: string): void
  hide(): void
}

export interface InitialSelection {
  currentMapId: string
  pendingMatch: TdmConfig | null
  characterSelection: CharacterSelection
}

export function createMapLoader(
  scene: Scene,
  physics: PhysicsSystem,
  loadingUi: LoadingUi,
  setCurrentMapId: (id: string) => void,
) {
  return async function loadMap(id: string) {
    loadingUi.show(`Loading ${MAPS.find((map) => map.id === id)?.name ?? id}`)
    const ok = await scene.loadMapById(id, physics)
    if (!ok) {
      scene.addProceduralGround(physics)
      dlog('[map] assets missing for', id, '— using procedural fallback')
    } else {
      dlog('[map] loaded', id)
    }
    setCurrentMapId(id)
    loadingUi.hide()
  }
}

export async function pickInitialMap(
  mapMenu: MapMenu,
  loadMap: (id: string) => Promise<void>,
  onPicked: () => void,
) {
  const firstPick = await mapMenu.show()
  onPicked()
  await loadMap(firstPick.mapId)
  return {
    currentMapId: firstPick.mapId,
    pendingMatch: firstPick.mode === 'tdm' ? firstPick.tdm ?? null : null,
    characterSelection: firstPick.characters,
  } satisfies InitialSelection
}

/** The match picked in the menu, or requested with `?tdm=<bots>`. */
export function getRequestedMatch(picked: TdmConfig | null, params: URLSearchParams): TdmConfig | null {
  if (picked) return picked
  const tdmParam = params.get('tdm')
  if (!tdmParam) return null
  return { bots: Math.max(1, Math.min(12, Number(tdmParam) || 4)), roundsToWin: 2 }
}
