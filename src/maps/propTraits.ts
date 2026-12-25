/**
 * How a prop blocks characters and bullets:
 * - `solid`: exactly as it looks
 * - `trunk`: only a thin column, so people can walk and shoot through the leaves
 * - `stairs`: a smooth slope over the steps, so characters don't bump into each one
 * - `none`: not at all, e.g. grass and flowers
 */
export type PropBody = 'solid' | 'trunk' | 'stairs' | 'none'

const PASSABLE = /\/(grass|flower_|plant_|crops_|crop_|mushroom_|ground_|patch-grass|lily_)/
const STAIRS = /\/stairs-/
const HILL = /\/hill-/
const TREE = /nature\/.*\/tree_/

export function bodyOfAsset(url: string): PropBody {
  if (PASSABLE.test(url)) return 'none'
  if (STAIRS.test(url)) return 'stairs'
  return TREE.test(url) ? 'trunk' : 'solid'
}

/** A steel drum. */
export const isDrum = (url: string) => /\/survival\/.*\/barrel\.glb$/.test(url)

/** A wooden box, large or small. */
export const isBox = (url: string) => /\/survival\/.*\/box(-large)?\.glb$/.test(url)

/** Hills are part of the ground: they take its colour and sound. */
export const isHill = (url: string) => HILL.test(url)
