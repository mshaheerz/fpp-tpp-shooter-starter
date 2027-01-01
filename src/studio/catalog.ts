import type { Reactive } from './entity'

/** The Kenney models that can be placed, by category. */
const kit = (folder: string, models: Record<string, string>) =>
  Object.entries(models).map(([label, file]) => ({ label, asset: `${folder}/Models/GLB format/${file}.glb` }))

const letters = (prefix: string, file: string, list: string) =>
  Object.fromEntries([...list].map((letter) => [`${prefix} ${letter}`, `${file}-${letter.toLowerCase()}`]))

export const CATALOG: Record<string, { label: string; asset: string }[]> = {
  'Factories': kit('industrial', {
    ...letters('Building', 'building', 'ABCDFHJLNPR'),
    'Chimney large': 'chimney-large',
    'Chimney medium': 'chimney-medium',
    'Chimney small': 'chimney-small',
    'Barrel tank': 'detail-tank',
  }),
  'Suburb': kit('suburban', {
    ...letters('House', 'building-type', 'ABCEGIKM'),
    'Driveway': 'driveway-short',
    'Fence 1x3': 'fence-1x3',
    'Fence 1x4': 'fence-1x4',
    'Tree large': 'tree-large',
    'Tree small': 'tree-small',
  }),
  'Walls and targets': kit('prototype', {
    'Wall': 'wall',
    'Wall low': 'wall-low',
    'Wall corner': 'wall-corner',
    'Wall window': 'wall-window-medium',
    'Wall window small': 'wall-window-small',
    'Crate colour': 'crate-color',
    'Crate': 'crate',
    'Target A round': 'target-a-round',
    'Target A square': 'target-a-square',
    'Target B round': 'target-b-round',
    'Target B square': 'target-b-square',
  }),
  'Roads': kit('roads', {
    'Tile': 'tile-low',
    'Road straight': 'road-straight',
    'Road crossroad': 'road-crossroad',
    'Road intersection': 'road-intersection',
    'Road end barrier': 'road-end-barrier',
    'Street light': 'light-curved',
    'Cone': 'construction-cone',
    'Barrier': 'construction-barrier',
    'Warning light': 'construction-light',
  }),
  'Nature': kit('nature', {
    'Pine round': 'tree_pineRoundA',
    'Pine round slim': 'tree_pineRoundC',
    'Pine tall': 'tree_pineTallA_detailed',
    'Pine very tall': 'tree_pineTallB_detailed',
    'Pine': 'tree_pineDefaultA',
    'Oak': 'tree_oak',
    'Leafy tree': 'tree_detailed',
    'Plain tree': 'tree_default',
    'Bush': 'plant_bush',
    'Bush large': 'plant_bushLarge',
    'Bush wide': 'plant_bushDetailed',
    'Grass': 'grass',
    'Grass large': 'grass_large',
    'Grass leaves': 'grass_leafs',
    'Rock flat A': 'rock_largeA',
    'Rock flat B': 'rock_largeC',
    'Rock flat C': 'rock_largeE',
    'Rock tall A': 'rock_tallA',
    'Rock tall B': 'rock_tallD',
    'Rock tall C': 'rock_tallH',
    'Rock small': 'rock_smallA',
    'Cliff': 'cliff_large_rock',
    'Log': 'log',
    'Log stack': 'log_stack',
    'Log stack large': 'log_stackLarge',
    'Stump': 'stump_old',
    'Corn': 'crops_cornStageD',
    'Wheat': 'crops_wheatStageB',
    'Dirt row': 'crops_dirtRow',
    'Tent closed': 'tent_detailedClosed',
    'Tent open': 'tent_smallOpen',
    'Campfire': 'campfire_stones',
    'Farm fence': 'fence_simple',
    'Plank fence': 'fence_planks',
    'Sign': 'sign',
  }),
  'Camp and shacks': kit('survival', {
    'Barrel': 'barrel',
    'Box': 'box',
    'Box long': 'box-large',
    'Tent': 'tent',
    'Tent canvas': 'tent-canvas',
    'Frame wood': 'structure',
    'Frame metal': 'structure-metal',
    'Metal wall': 'structure-metal-wall',
    'Metal doorway': 'structure-metal-doorway',
    'Metal roof': 'structure-metal-roof',
    'Canvas roof': 'structure-canvas',
    'Fortified fence': 'fence-fortified',
    'Metal panel': 'metal-panel',
    'Planks': 'resource-planks',
    'Workbench': 'workbench',
    'Campfire pit': 'campfire-pit',
  }),
  'Ramps and heights': kit('structures', {
    'Ramp wood': 'ramp-wood',
    'Ramp concrete': 'ramp-concrete',
    'Stairs': 'stairs-metal',
    'Platform wood': 'platform-wood',
    'Platform metal': 'platform-metal',
    'Bridge': 'bridge-wood',
    'Container red': 'container-red',
    'Container blue': 'container-blue',
    'Sandbags': 'sandbags',
    'Hill small': 'hill-small',
    'Hill large': 'hill-large',
    'Hill long': 'hill-long',
  }),
  'Parkour': kit('structures', {
    'Plank': 'plank-wood',
    'Beam': 'beam-wood',
    'Beam long': 'beam-long-wood',
    'Beam ramp': 'ramp-beam-wood',
    'Trestle': 'trestle-wood',
    'Hanging bridge': 'bridge-hanging-wood',
    'Block low': 'block-wood-low',
    'Block middle': 'block-wood-middle',
    'Block high': 'block-wood-high',
    'Block tall': 'block-wood-tall',
    'Hurdle': 'hurdle-wood',
    'Wedge': 'wedge-wood',
    'Post': 'post-wood',
    'Post low': 'post-wood-low',
    'Post six-sided': 'post-hexagon',
    'Cone': 'cone-concrete',
    'Uneven steps': 'steps-uneven',
    'Dome': 'dome-concrete',
    'Pipe': 'pipe-concrete',
    'Window low': 'window-wood',
    'Window high': 'window-wood-high',
  }),
  'Vehicles': kit('cars', {
    'Sedan': 'sedan',
    'SUV': 'suv',
    'Van': 'van',
    'Pickup': 'truck',
    'Pickup flat': 'truck-flat',
    'Delivery truck': 'delivery',
    'Tractor': 'tractor',
    'Police car': 'police',
    'Hatchback': 'hatchback-sports',
    'Tyre': 'debris-tire',
  }),
}

/**
 * Life size for the toy-sized models. Matches `scripts/generate-layouts.cjs`.
 * Boxes, barrels and low walls are 1.3 m tall, to hide a crouching player's head.
 */
const SCALES: Array<[RegExp, number]> = [
  [/structures\//, 1],
  [/nature\/.*\/tree_/, 6.5],
  [/cliff_/, 10],
  [/rock_largeA/, 5],
  [/rock_largeC/, 4.1],
  [/rock_largeE/, 4.5],
  [/nature\/.*\/(rock_|log_|stump_|sign)/, 4],
  [/nature\/.*\/(plant_|tent_|log\.)/, 4.5],
  [/nature\/.*\/grass|campfire/, 3],
  [/crops_/, 2],
  [/nature\/.*\/fence_/, 3.4],
  [/survival\/.*\/structure/, 6],
  [/survival\/.*\/barrel/, 3.8],
  [/survival\/.*\/tent/, 5],
  [/survival\/.*\/box/, 5.2],
  [/survival\//, 4],
  [/cars\//, 1.6],
  [/target-/, 2.4],
  [/wall-low|crate/, 2.6],
  [/detail-tank/, 3.1],
  [/prototype\//, 4],
  [/industrial\//, 6],
  [/driveway/, 16],
  [/construction-light/, 15],
  [/construction-barrier/, 11],
  [/light-curved/, 7.5],
  [/fence|tree-small|construction-cone/, 7],
]

export const defaultScale = (asset: string) => SCALES.find(([pattern]) => pattern.test(asset))?.[1] ?? 8

/** Road tiles lie on the ground, sunk in to leave a low kerb. */
export const isRoadTile = (asset: string) => /\/(road-|tile-)/.test(asset)
export const ROAD_TILE_Y = -0.05

/** Things to walk on, whose shape is far from the box around them. */
export const isClimbable = (asset: string) => /structures\/.*\/(ramp|stairs|platform|bridge|hill|plank|beam|trestle|block|wedge|post|steps|dome)-/.test(asset)

export const REACTIVE_HP: Record<Reactive, number> = { crate: 70, barrel: 120, target: 40 }

/** What a new prop does when shot, if anything. */
export function defaultReactive(asset: string): Reactive | undefined {
  if (asset.includes('crate')) return 'crate'
  if (asset.includes('detail-tank')) return 'barrel'
  if (asset.includes('target-')) return 'target'
  return undefined
}
