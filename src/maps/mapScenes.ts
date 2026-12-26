import customMaps from './customMaps.json'
import type { GameMode } from '../modes/session'
import type { Ground } from './realistic/surfaces'

/**
 * What each map is made of. Shared by the game and the Map Studio, so the
 * Studio always shows a map at the size and place the game plays it.
 */
export type MapScene = (
  /**
   * A flat ground; everything on it comes from the map's layout file. With
   * `realistic` the game draws detailed models in place of the simple props,
   * on a ground made of that.
   */
  | { kind: 'props'; groundSize: number; groundColor: number; realistic?: Ground }
  /** One pre-authored model, with the layout's props added on top. */
  | { kind: 'glb'; file: string; scale: number; realistic?: boolean }
) & {
  /** How far from the centre characters can walk, in metres. */
  playArea?: number
  /** False leaves out the light that surfaces throw onto each other; see `light/BouncedLight.ts`. Only realistic maps have it. */
  bouncedLight?: boolean
}

/** From this play area (m from the centre) on, a map is an open one. */
export const OPEN_MAP_PLAY_AREA = 120
export const DEFAULT_PLAY_AREA = 60

export const MAP_SCENES = {
  shootRange: { kind: 'props', groundSize: 220, groundColor: 0x6d7c62, realistic: { surface: 'dirt', tint: 0xe0dccc } },
  suburbanStreet: { kind: 'props', groundSize: 260, groundColor: 0x7a8a66, realistic: { surface: 'grass', tint: 0xa8c078 } },
  industrialYard: { kind: 'props', groundSize: 220, groundColor: 0x595c52, realistic: { surface: 'gravel', tint: 0xb4b2ae } },
  deathmatch1: { kind: 'glb', file: 'lowpoly__fps__tdm__game__map_by_resoforge.glb', scale: 4, realistic: true },
  deathmatch2: { kind: 'glb', file: 'RP_MAP_1.glb', scale: 0.7, realistic: true },
} as const satisfies Record<string, MapScene>

export interface CustomMap {
  id: string
  name: string
  /** Shown in the menu; maps made in the Studio have none. */
  description?: string
  /** Not finished: only the Studio shows it, not the game's menus. */
  isDraft?: boolean
  /** The modes it is made for; going by its size if left out. */
  modes?: GameMode[]
  scene: MapScene
}

/** Maps made with "New map" in the Studio, which writes `customMaps.json`. */
export const CUSTOM_MAPS = customMaps as CustomMap[]

export function getMapScene(id: string): MapScene | undefined {
  if (Object.hasOwn(MAP_SCENES, id)) return MAP_SCENES[id as keyof typeof MAP_SCENES]
  return CUSTOM_MAPS.find((map) => map.id === id)?.scene
}

export const playAreaOf = (id: string): number => getMapScene(id)?.playArea ?? DEFAULT_PLAY_AREA
