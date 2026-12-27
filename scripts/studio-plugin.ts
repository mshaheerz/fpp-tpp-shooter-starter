import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, resolve } from 'node:path'
import type { Plugin } from 'vite'
import { writeCorrections } from './gun-corrections'
import { createMap, layoutPath, Refusal, setDraft, writeLayout } from './map-files'

const PAGE = '/studio'
const SAVE_ENDPOINT = '/__studio/layout'
const CREATE_ENDPOINT = '/__studio/maps'
const DRAFT_ENDPOINT = '/__studio/draft'
const GUNS_ENDPOINT = '/__studio/guns'
/** Beside the Studio and not below it, so the game's own code finds its files. */
const GUNS_PAGE = '/studio-guns'
const MAX_LAYOUT_BYTES = 5_000_000

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

/** Serve the Map Studio at `/studio` only; its other addresses redirect there. */
const studioAddress: Middleware = (req, res, next) => {
  const [path, query] = (req.url ?? '').split('?')
  const search = query === undefined ? '' : `?${query}`
  if (path === PAGE) {
    req.url = `${PAGE}/index.html${search}`
  } else if (path === GUNS_PAGE) {
    req.url = `${PAGE}/guns.html${search}`
  } else if (path === `${PAGE}/` || path === `${PAGE}/index.html` || path === `${PAGE}.html`) {
    res.writeHead(302, { Location: PAGE + search }).end()
    return
  }
  next()
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_LAYOUT_BYTES) throw new Error('The layout is too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/** Answers the Studio's requests to write files into the project. */
function writeEndpoint(write: (body: unknown, url: URL) => Promise<void>): Middleware {
  return async (req, res) => {
    const reply = (status: number, message: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' }).end(message)
    }
    try {
      if (req.method !== 'POST') return reply(405, 'Use POST')
      // Only the Studio's own page may write files, not other sites the user has open.
      const { origin, host } = req.headers
      if (!origin || new URL(origin).host !== host) return reply(403, 'Not allowed from this page')
      await write(JSON.parse(await readBody(req)), new URL(req.url ?? '', 'http://localhost'))
      reply(200, 'Saved')
    } catch (error) {
      reply(error instanceof Refusal ? 400 : 500, error instanceof Error ? error.message : 'Could not save')
    }
  }
}

export function studioPlugin(): Plugin {
  return {
    name: 'map-studio',
    configureServer(server) {
      server.middlewares.use(studioAddress)
      const { root } = server.config
      server.middlewares.use(SAVE_ENDPOINT, writeEndpoint((layout, url) => writeLayout(root, url.searchParams.get('map'), layout)))
      server.middlewares.use(CREATE_ENDPOINT, writeEndpoint((map: any) => createMap(root, map ?? {})))
      server.middlewares.use(DRAFT_ENDPOINT, writeEndpoint((map: any) => setDraft(root, map?.id, map?.isDraft)))
      server.middlewares.use(GUNS_ENDPOINT, writeEndpoint((all) => writeCorrections(root, all)))
      // Lets an open Studio show what `npm run map` or an editor wrote.
      server.watcher.on('change', (file) => {
        const mapId = basename(file).replace(/\.layout\.json$/, '')
        if (resolve(file) === layoutPath(root, mapId)) server.ws.send('studio:layout-changed', { mapId })
      })
    },
    configurePreviewServer(server) {
      server.middlewares.use(studioAddress)
    },
  }
}
