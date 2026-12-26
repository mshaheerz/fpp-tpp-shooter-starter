import { spawn, spawnSync } from 'node:child_process'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Plays online from this computer: `npm run online` builds the game, serves it with its rooms and
 * opens a Cloudflare quick tunnel to it. The link is new each time. Ctrl + C stops everything.
 */
const PORT = Number(process.env.PORT) || 8080
/** Cloudflare sometimes refuses the first try. */
const TRIES = 3

const NO_CLOUDFLARED = `
cloudflared makes the public link, and it isn't installed. It is free and needs no account:

  Windows   winget install --id Cloudflare.cloudflared
  macOS     brew install cloudflared
  Others    https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/

Then open a new terminal and run this again. If it is somewhere unusual, set CLOUDFLARED to its path.
To play without a link, use "npm run build" and "npm start".`

function findCloudflared(): string | undefined {
  const name = process.platform === 'win32' ? 'cloudflared.exe' : 'cloudflared'
  const places = [
    process.env.CLOUDFLARED,
    'cloudflared',
    join(homedir(), 'cloudflared', name),
    ...[process.env['ProgramFiles(x86)'], process.env.ProgramFiles].map((folder) => folder && join(folder, 'cloudflared', name)),
  ]
  return places.find((place) => place && spawnSync(place, ['--version'], { windowsHide: true }).status === 0)
}

/** Asks for an answer rather than trying to listen: Windows lets two programs share a port. */
const isPortFree = () => new Promise<boolean>((done) => {
  const probe = connect({ port: PORT, host: 'localhost' })
  probe.once('error', () => done(true))
  probe.once('connect', () => {
    probe.destroy()
    done(false)
  })
})

function stop(message: string): never {
  console.error(message)
  process.exit(1)
}

/** Resolves when the tunnel closes: with its log if it never opened, or with nothing if it did. */
function openTunnel(cloudflared: string): Promise<string | undefined> {
  return new Promise((done) => {
    // HTTP/2 works on networks that block or slow down cloudflared's usual QUIC. Without the
    // short grace period, the link stays open for up to 30 seconds after Ctrl + C.
    const tunnel = spawn(cloudflared, ['tunnel', '--protocol', 'http2', '--grace-period', '1s', '--url', `http://localhost:${PORT}`], {
      stdio: ['ignore', 'ignore', 'pipe'],
    })
    const close = () => tunnel.kill()
    process.once('exit', close)
    let log = ''
    let isOpen = false
    tunnel.stderr.setEncoding('utf8').on('data', (text: string) => {
      if (isOpen) return
      log += text
      const link = log.match(/https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/)?.[0]
      if (!link || !log.includes('Registered tunnel connection')) return
      isOpen = true
      console.log(`
  Play and share:    ${link}
  On this computer:  http://localhost:${PORT}

  Anyone with the link can open the game while this runs. It can take a minute to work.
  Press Ctrl + C to stop.
`)
    })
    tunnel.on('error', (error) => { log += error.message })
    tunnel.on('close', () => {
      process.off('exit', close)
      done(isOpen ? undefined : log)
    })
  })
}

// Leaving through exit() closes the tunnel too, also when the terminal window is closed.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(signal, () => process.exit(0))

const cloudflared = findCloudflared()
if (!cloudflared) stop(NO_CLOUDFLARED)
if (!(await isPortFree())) stop(`Port ${PORT} is already in use. Stop what is using it, or set PORT to another number.`)
const build = spawnSync('npm run build', { shell: true, stdio: 'inherit' })
if (build.status !== 0) stop('The game could not be built, so nothing was started.')

await import('../server/index')
console.log('Opening the link...')
let log: string | undefined
for (let tries = 0; tries < TRIES; tries++) {
  log = await openTunnel(cloudflared)
  if (log === undefined) stop('The link closed. Run this again for a new one.')
}
stop(`${log}\nCloudflare did not open a link. Check the internet connection and try again.`)
