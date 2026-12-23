import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { Refusal } from './map-files'

const BROWSERS = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
]

/** Photograph a page with an installed browser, in a profile of its own. */
export async function takePicture(url: string, file: string) {
  const browser = BROWSERS.find((path) => path && existsSync(path))
  if (!browser) throw new Refusal('No Chrome or Edge found. Set CHROME_PATH to one.')
  await fetch(url).catch(() => { throw new Refusal(`Nothing answers at ${new URL(url).origin}. Start "npm run dev" first.`) })
  const profile = await mkdtemp(join(tmpdir(), 'map-picture-'))
  const startedAt = Date.now()
  try {
    await promisify(execFile)(browser, [
      '--headless', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--enable-unsafe-swiftshader',
      '--window-size=1280,800', '--virtual-time-budget=20000', `--screenshot=${file}`, url,
    ], { timeout: 60_000 })
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {})
  }
  const saved = await stat(file).catch(() => null)
  if (!saved || saved.mtimeMs < startedAt - 1000) throw new Refusal('The browser did not make a picture.')
}
