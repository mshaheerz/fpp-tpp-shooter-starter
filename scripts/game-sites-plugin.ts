import { copyFileSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { zipSync, type Zippable } from 'three/examples/jsm/libs/fflate.module.js'
import type { Plugin } from 'vite'

const ZIP = 'ravok-game-sites.zip'
/** The game uses files by other people, whose licenses ask for them to be named. */
const LICENSES = ['CREDITS.md', 'LICENSE', 'NOTICE']

/** Packs the build into one file to upload to sites such as itch.io. */
export function gameSitesPlugin(): Plugin {
  let folder = ''
  return {
    name: 'game-sites',
    configResolved: ({ build }) => { folder = build.outDir },
    closeBundle() {
      for (const file of LICENSES) copyFileSync(file, join(folder, file))
      const files: Zippable = {}
      for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue
        const path = join(entry.parentPath, entry.name)
        files[relative(folder, path).split(sep).join('/')] = new Uint8Array(readFileSync(path))
      }
      writeFileSync(ZIP, zipSync(files))
      console.log(`Packed ${Object.keys(files).length} files into ${ZIP}`)
    },
  }
}
