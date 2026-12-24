import { copyFile, mkdir, readFile, rename } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { listProps, writeGuide } from '../src/maps/build/guide'
import { drawMap, summarize } from '../src/maps/build/overview'
import { findLayoutProblems } from '../src/maps/build/problems'
import { applySteps, StepError } from '../src/maps/build/steps'
import { MAPS } from '../src/maps/index'
import type { MapLayout } from '../src/maps/layoutTypes'
import { getMapScene, playAreaOf } from '../src/maps/mapScenes'
import { newMapId } from '../src/maps/newMapId'
import { createMap, layoutPath, Refusal, setDraft, writeLayout } from './map-files'
import { createBoundsReader } from './model-bounds'
import { takePicture } from './map-picture'

/** The Map Studio for AIs and scripts: `npm run map -- <command>`. */

const HELP = `Build maps without a mouse. Run with: npm run map -- <command>

  guide                     how to write steps, and every prop with its size (read this first)
  props [search]            the props, with their sizes
  list                      the maps
  new <name>                create a map; it is a draft, which the game's menus don't show
      --ground grass|concrete|sand   (default grass)
      --size <metres>       width of the ground (default 220)
      --play <metres>       how far from the middle characters can walk (default 60)
      --copy <map>          start as a copy of another map
  build <map> <steps.json>  run steps on a map; use - to read them from standard input
      --dry-run             only show what would happen
  check <map>               look for mistakes
  show <map>                what is on a map, and the map drawn as text
  picture <map> <file.png>  a picture from the Studio; needs "npm run dev" and Chrome or Edge
      --view top|corner     (default corner)
      --url <address>       of the dev server (default http://localhost:5173)
  publish <map>             show a finished map in the game's menus
  draft <map>               take it out of the menus again
  undo <map>                go back to before the last build; again to redo it`

const GROUNDS: Record<string, number> = { grass: 0x6d7c62, concrete: 0x595c52, sand: 0xb59a6a }
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const boundsOf = createBoundsReader(root)
const backupPath = (id: string) => resolve(root, 'node_modules/.cache/map-studio', `${id}.layout.json`)

function findMap(name: string | undefined): string {
  if (!name) throw new Refusal('Which map? See: npm run map -- list')
  const map = MAPS.find((candidate) => candidate.id === name) ?? MAPS.find((candidate) => candidate.name.toLowerCase() === name.toLowerCase())
  if (!map) throw new Refusal(`There is no map "${name}". The maps are: ${MAPS.map(({ id }) => id).join(', ')}`)
  return map.id
}

async function readLayout(id: string): Promise<MapLayout> {
  try {
    return JSON.parse(await readFile(layoutPath(root, id), 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, mapId: id }
    throw error
  }
}

async function readSteps(file: string | undefined): Promise<unknown> {
  if (!file) throw new Refusal('Which file has the steps? Use - for standard input.')
  let text = ''
  if (file === '-') for await (const chunk of process.stdin) text += chunk
  else text = await readFile(file, 'utf8')
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new Refusal(`The steps are not valid JSON: ${(error as Error).message}`)
  }
}

function describeProblems(layout: MapLayout, id: string): string {
  const problems = findLayoutProblems(layout, boundsOf, playAreaOf(id))
  return problems.length ? `Problems (${problems.length}):\n${problems.map(({ text }) => `- ${text}`).join('\n')}` : 'No problems found.'
}

const describe = (layout: MapLayout, id: string) => `${summarize(layout)}\n\n${drawMap(layout, boundsOf, playAreaOf(id))}`

function positive(value: string | undefined, fallback: number, name: string): number {
  const number = value === undefined ? fallback : Number(value)
  if (!(number > 0)) throw new Refusal(`--${name} must be a number of metres`)
  return number
}

async function main() {
  const { positionals: [command, target, file], values } = parseArgs({
    allowPositionals: true,
    options: {
      ground: { type: 'string', default: 'grass' },
      size: { type: 'string' },
      play: { type: 'string' },
      copy: { type: 'string' },
      view: { type: 'string', default: 'corner' },
      url: { type: 'string', default: 'http://localhost:5173' },
      'dry-run': { type: 'boolean', default: false },
    },
  })
  switch (command) {
    case undefined:
    case 'help':
      return HELP
    case 'guide':
      return writeGuide(boundsOf)
    case 'props':
      return listProps(boundsOf, target)
    case 'list':
      return MAPS.map(({ id, name, isDraft }) => `${id}: ${name}${isDraft ? ' (draft)' : ''}`).join('\n')

    case 'new': {
      if (!target) throw new Refusal('Give the map a name: npm run map -- new "Dust Town"')
      const id = newMapId(target, MAPS.map((map) => map.id))
      const groundColor = GROUNDS[values.ground]
      if (groundColor === undefined) throw new Refusal(`--ground must be ${Object.keys(GROUNDS).join(', ')}`)
      const playArea = positive(values.play, 60, 'play')
      const groundSize = positive(values.size, Math.max(220, playArea * 2 + 40), 'size')
      if (groundSize < playArea * 2) throw new Refusal('The ground must be at least twice as wide as --play')
      const source = values.copy === undefined ? null : findMap(values.copy)
      await createMap(root, {
        id,
        name: target,
        scene: source ? getMapScene(source)! : { kind: 'props', groundSize, groundColor, playArea },
        layout: source ? { ...(await readLayout(source)), mapId: id } : { version: 1, mapId: id, playerSpawn: { x: 0, y: 0, z: 0 } },
      })
      return `Created "${id}" as a draft. Build on it with: npm run map -- build ${id} steps.json`
    }

    case 'build': {
      const id = findMap(target)
      const { layout, notes } = applySteps(await readLayout(id), await readSteps(file), boundsOf)
      // Maps without a layout file yet, or an old one, lack these.
      const complete: MapLayout = { ...layout, version: 1, mapId: id }
      if (!values['dry-run']) {
        await mkdir(dirname(backupPath(id)), { recursive: true })
        await copyFile(layoutPath(root, id), backupPath(id)).catch(() => {})
        await writeLayout(root, id, complete)
      }
      return [values['dry-run'] ? 'Dry run, nothing saved.' : `Saved ${id}.`, ...notes, describe(complete, id), describeProblems(complete, id)].join('\n\n')
    }
    case 'undo': {
      const id = findMap(target)
      const [current, backup, temporary] = [layoutPath(root, id), backupPath(id), `${backupPath(id)}.swap`]
      await copyFile(current, temporary)
      try {
        await copyFile(backup, current)
      } catch {
        throw new Refusal(`There is no earlier build of ${id}.`)
      }
      await rename(temporary, backup)
      return `Went back to the version of ${id} before the last build.`
    }

    case 'publish':
    case 'draft': {
      const id = findMap(target)
      await setDraft(root, id, command === 'draft')
      return command === 'draft' ? `${id} is a draft now. Only the Studio shows it.` : `${id} is in the game's menus now.`
    }

    case 'check': {
      const id = findMap(target)
      return describeProblems(await readLayout(id), id)
    }
    case 'show': {
      const id = findMap(target)
      return describe(await readLayout(id), id)
    }
    case 'picture': {
      const id = findMap(target)
      if (!file) throw new Refusal('Where should the picture go? For example: npm run map -- picture man man.png')
      if (values.view !== 'top' && values.view !== 'corner') throw new Refusal('--view must be top or corner')
      await takePicture(`${values.url}/studio?map=${id}&view=${values.view}&picture`, resolve(file))
      return `Saved ${file}`
    }
    default:
      throw new Refusal(`Unknown command "${command}".\n\n${HELP}`)
  }
}

main().then(console.log, (error) => {
  // These explain themselves; anything else is a bug and needs its stack.
  console.error(error instanceof StepError ? `${error.message}\nNothing was changed.` : error instanceof Refusal ? error.message : error)
  process.exitCode = 1
})
