import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { attachRooms } from './rooms'

/**
 * Serves the built game (`npm run build`) and its rooms from one address:
 * `npm start`, with `PORT` to use another port than 8080.
 */
const ROOT = resolve('dist')
const PORT = Number(process.env.PORT) || 8080

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4',
}

/** Files worth sending compressed; the sounds and pictures already are, or hardly shrink. */
const COMPRESSED = new Set(['.glb', '.bin', '.html', '.js', '.css', '.json', '.svg', '.gltf'])
const compress = promisify(gzip)
/** The build doesn't change while the server runs, so each file is compressed once. */
const compressed = new Map<string, Promise<Buffer>>()
function readCompressed(file: string, tag: string): Promise<Buffer> {
  const key = file + tag
  let content = compressed.get(key)
  if (!content) {
    content = readFile(file).then((data) => compress(data))
    content.catch(() => compressed.delete(key))
    compressed.set(key, content)
  }
  return content
}

const server = createServer(async (request, response) => {
  const refuse = (status: number) => response.writeHead(status, { 'Content-Type': 'text/plain' }).end(String(status))
  if (request.method !== 'GET' && request.method !== 'HEAD') return refuse(405)
  let path: string
  try {
    path = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname)
  } catch {
    return refuse(400)
  }
  if (path.includes('\0')) return refuse(400)
  if (path.endsWith('/')) path += 'index.html'
  const file = normalize(join(ROOT, path))
  if (!file.startsWith(ROOT + sep)) return refuse(404)
  try {
    const info = await stat(file)
    if (!info.isFile()) return refuse(404)
    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
    const headers = {
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      // Names in /assets of the build are not all unique per version, so let browsers check back.
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      ETag: tag,
      Vary: 'Accept-Encoding',
    }
    if (request.headers['if-none-match'] === tag) return void response.writeHead(304, headers).end()
    if (COMPRESSED.has(extname(file).toLowerCase()) && /\bgzip\b/.test(String(request.headers['accept-encoding']))) {
      const content = await readCompressed(file, tag)
      response.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': content.length })
      return void response.end(request.method === 'HEAD' ? undefined : content)
    }
    response.writeHead(200, { ...headers, 'Content-Length': info.size })
    if (request.method === 'HEAD') return void response.end()
    createReadStream(file).on('error', () => response.destroy()).pipe(response)
  } catch {
    refuse(404)
  }
})

attachRooms(server)
server.listen(PORT, () => console.log(`The game is at http://localhost:${PORT}`))
