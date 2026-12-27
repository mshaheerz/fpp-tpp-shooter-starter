import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Refusal } from './map-files'

const FILE = 'src/weapon/corrections.json'
const PARTS = ['rest', 'aim', 'third', 'right', 'left']
/** The most that makes sense, in centimetres and degrees. */
const MOST = { move: 50, turn: 180 }

function checkNumbers(values: unknown, most: number): number[] {
  if (!Array.isArray(values) || values.length !== 3 || !values.every((value) => Number.isFinite(value) && Math.abs(value) <= most)) {
    throw new Refusal('A correction has three numbers for its move and three for its turn')
  }
  return values.map((value) => Math.round(value * 100) / 100)
}

/** Write what was corrected on the Studio's Guns page, without the corrections that change nothing. */
export async function writeCorrections(root: string, all: unknown) {
  if (!all || typeof all !== 'object' || Array.isArray(all)) throw new Refusal('Not a list of corrections')
  const checked: Record<string, Record<string, { move: number[]; turn: number[] }>> = {}
  for (const [weapon, parts] of Object.entries(all)) {
    if (!/^[a-z0-9]+$/.test(weapon)) throw new Refusal('Unknown gun')
    for (const [part, correction] of Object.entries(parts ?? {}) as Array<[string, any]>) {
      if (!PARTS.includes(part)) throw new Refusal('Unknown part')
      const move = checkNumbers(correction?.move, MOST.move)
      const turn = checkNumbers(correction?.turn, MOST.turn)
      if ([...move, ...turn].some(Boolean)) (checked[weapon] ??= {})[part] = { move, turn }
    }
  }
  await writeFile(resolve(root, FILE), JSON.stringify(checked, null, 2) + '\n')
}
