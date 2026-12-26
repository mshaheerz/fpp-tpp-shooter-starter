import type { MapMenu } from '../MapMenu'
import { MAPS } from '../maps'
import type { PhysicsSystem } from '../PhysicsSystem'
import type { Scene } from '../Scene'
import type { CharacterSelection } from '../character/characterRegistry'
import { dlog } from '../debug/log'
import type { SessionConfig } from '../modes/session'
import type { ConditionsChoice } from '../weather/conditions'

export interface LoadingUi {
  show(text: string): void
  hide(): void
}

export interface InitialSelection {
  currentMapId: string
  session: SessionConfig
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
  /** The room code in the address, from a friend's link. */
  invitation: string | null,
) {
  const picked = mapMenu.show()
  if (invitation) mapMenu.lobby.invite(invitation)
  const firstPick = await picked
  onPicked()
  await loadMap(firstPick.mapId)
  return {
    currentMapId: firstPick.mapId,
    session: firstPick.session,
    characterSelection: firstPick.characters,
  } satisfies InitialSelection
}

/** The session asked for in the address, with `?tdm=<bots>` or `?battleground=<bots>`; otherwise training on
 *  a map made for it, and free roam on any other.
 *  `&weather=` takes an id from `weather/conditions.ts`, or `random`. */
export function getRequestedSession(params: URLSearchParams): SessionConfig {
  const bots = (value: string, max: number, usual: number) => Math.max(1, Math.min(max, Number(value) || usual))
  const conditions = (params.get('weather') ?? undefined) as ConditionsChoice | undefined
  const tdm = params.get('tdm')
  if (tdm) return { mode: 'tdm', bots: bots(tdm, 12, 4), roundsToWin: 2, conditions }
  const battleground = params.get('battleground')
  if (battleground) return { mode: 'battleground', bots: bots(battleground, 40, 20), conditions }
  const map = MAPS.find(({ id }) => id === params.get('map'))
  return { mode: map?.modes.includes('training') ? 'training' : 'roam', conditions }
}
