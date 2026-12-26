/**
 * Measures the physics engine inside the running game, always in the same way,
 * so that two engines or versions can be compared:
 *
 *   npx tsx scripts/physics-bench.ts http://localhost:5190 [http://localhost:5191 ...] [--rounds 2] [--json file]
 *
 * It only uses the game's own `PhysicsSystem`, `Player` and `Vehicle`, so a
 * different engine behind them is measured by the same work. With several
 * addresses it takes them in turn, because this computer's speed changes from
 * one minute to the next. Needs the dev server: a build has no `__game`.
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PAGE = '/?map=pine-valley&battleground=20&weather=clear'
const PORT = 9391
const BROWSERS = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium']

/** `Math.random` that gives the same numbers every time, so cars and bots start in the same places. */
const SEEDED_RANDOM = `{ let s = 12345; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }`

/** Runs in the page without a break, so the game's own loop can't get in between. */
function measureEngine() {
  const { physics, player, garage, input, cam } = (window as any).__game
  const DT = 1 / 60
  const round = (n: number, digits = 3) => Number(n.toFixed(digits))
  const spread = (times: number[]) => {
    const sorted = [...times].sort((a, b) => a - b)
    const at = (share: number) => round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))])
    return { mean: round(times.reduce((a, b) => a + b, 0) / times.length), median: at(0.5), p95: at(0.95), max: at(1) }
  }
  const timeSteps = (count: number, before?: (i: number) => void) => {
    const times: number[] = []
    for (let i = 0; i < count; i++) {
      before?.(i)
      const start = performance.now()
      physics.step(DT)
      times.push(performance.now() - start)
    }
    return spread(times)
  }
  let seed = 99
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const result: Record<string, any> = {}

  // Cars settle and fall asleep first.
  for (let i = 0; i < 240; i++) { garage.update(DT, input, []); physics.step(DT) }
  result.stepMs = timeSteps(900)

  // The same questions about the map every time.
  const origins = Array.from({ length: 20000 }, () => ({ x: (random() - 0.5) * 300, y: 0.6 + random() * 6, z: (random() - 0.5) * 300 }))
  const directions = origins.map(() => {
    const angle = random() * Math.PI * 2
    const y = (random() - 0.6) * 0.8
    const flat = Math.sqrt(1 - y * y)
    return { x: Math.cos(angle) * flat, y, z: Math.sin(angle) * flat }
  })
  const ask = (count: number, question: (i: number) => number) => {
    const answers: number[] = []
    const start = performance.now()
    for (let i = 0; i < count; i++) answers.push(question(i))
    return { microseconds: round(((performance.now() - start) * 1000) / count, 2), answers }
  }
  const down = { x: 0, y: -1, z: 0 }
  const queries = {
    ray: ask(20000, (i) => physics.raycastMap(origins[i], directions[i], 200)?.toi ?? -1),
    sphere: ask(4000, (i) => physics.spherecast(origins[i], directions[i], 0.2, 5, player.body)),
    capsuleDown: ask(4000, (i) => physics.sweepCapsule(origins[i], down, 0.5, 0.33, 3, player.body)?.toi ?? -1),
    overlap: ask(4000, (i) => (physics.overlapCapsule(origins[i], 0.5, 0.33, player.body) ? 1 : 0)),
  }
  result.queryMicroseconds = Object.fromEntries(Object.entries(queries).map(([name, { microseconds }]) => [name, microseconds]))
  const answers = Object.fromEntries(Object.entries(queries).map(([name, value]) => [name, value.answers.map((n) => round(n, 4))]))

  // Walking: hold keys and note where that leads.
  const press = (type: string, ...codes: string[]) => { for (const code of codes) document.dispatchEvent(new KeyboardEvent(type, { code })) }
  const walk = (x: number, y: number, z: number, yaw: number, seconds: number, keys: string[], jumpEvery = 0) => {
    const wasYaw = cam.yaw
    player.placeAt({ x, y, z })
    cam.yaw = yaw
    for (let i = 0; i < 60; i++) { player.update(DT, input, cam); physics.step(DT); input.endStep() }
    press('keydown', ...keys)
    const path: number[][] = []
    let inAir = 0
    let bounce = 0
    let last = player.body.translation()
    for (let i = 0; i < seconds * 60; i++) {
      if (jumpEvery && i % jumpEvery === 0) { press('keyup', 'Space'); press('keydown', 'Space') }
      player.update(DT, input, cam)
      physics.step(DT)
      input.endStep()
      const now = player.body.translation()
      if (!player.grounded) inAir++
      bounce = Math.max(bounce, Math.abs(now.y - last.y))
      last = { x: now.x, y: now.y, z: now.z }
      if (i % 15 === 14) path.push([round(now.x, 2), round(now.y, 2), round(now.z, 2)])
    }
    press('keyup', ...keys, 'Space')
    cam.yaw = wasYaw
    return { path, stepsInAir: inAir, largestRise: round(bounce) }
  }
  result.walking = {
    stand: walk(8, 1.5, 176, 0, 3, []),
    walk: walk(8, 1.5, 176, 0, 8, ['KeyW']),
    sprint: walk(8, 1.5, 176, 0.6, 8, ['KeyW', 'ShiftLeft']),
    jumps: walk(8, 1.5, 176, -0.8, 6, ['KeyW', 'ShiftLeft'], 70),
    // Up a metal staircase onto the container at 39, -35.9.
    stairs: walk(31, 1.5, -35.9, -Math.PI / 2, 5, ['KeyW']),
    ramp: walk(48.5, 1.5, -27.1, Math.PI / 2, 5, ['KeyW']),
  }

  // Driving the same car over open ground, high above everything else on the map's flat edge.
  const car = garage.cars[0]
  const drive = (seconds: number, controls: any, from?: number[]) => {
    if (from) {
      car.release([from[0], car.kind.middle + 0.1, from[1], 0, Math.sin(from[2] / 2), 0, Math.cos(from[2] / 2), 0, 0, 0, 0, 0])
      car.body.setAngvel({ x: 0, y: 0, z: 0 }, true)
      car.steering = 0
      for (let i = 0; i < 90; i++) { car.update(DT, { throttle: 0, steer: 0, handbrake: false }); physics.step(DT) }
    }
    const speeds: number[] = []
    const start = car.position.clone()
    let tilt = 1
    let stopAfter = null as number | null
    for (let i = 0; i < seconds * 60; i++) {
      car.update(DT, controls)
      physics.step(DT)
      const { x, z } = car.body.rotation()
      tilt = Math.min(tilt, 1 - 2 * (x * x + z * z))
      if (stopAfter === null && Math.abs(car.speed) < 0.3 && i > 10) stopAfter = round((i + 1) / 60, 2)
      if (i % 30 === 29) speeds.push(round(car.speed, 2))
    }
    const { x, y, z } = car.position
    return { speeds, metres: round(Math.hypot(x - start.x, z - start.z), 2), end: [round(x, 2), round(y, 3), round(z, 2)], yaw: round(car.cameraYaw, 3), tilt: round(tilt), stopAfter }
  }
  if (car) {
    const lane = [8, 170, Math.PI]
    const straight = { throttle: 1, steer: 0, handbrake: false }
    result.driving = {
      start: drive(4, straight, lane),
      brake: drive(3, { throttle: -1, steer: 0, handbrake: false }),
      startAgain: drive(3, straight, lane),
      handbrake: drive(3, { throttle: 0, steer: 0, handbrake: true }),
      startThird: drive(2.5, straight, lane),
      coast: drive(3, { throttle: 0, steer: 0, handbrake: false }),
      turn: drive(4, { throttle: 0.6, steer: 1, handbrake: false }, lane),
      reverse: drive(3, { throttle: -1, steer: 0, handbrake: false }, lane),
    }
    result.driving.stepMs = (() => {
      drive(0, straight, lane)
      return timeSteps(300, () => car.update(DT, { throttle: 0.6, steer: 1, handbrake: false }))
    })()
  }

  // Building the map's shapes.
  const shapes: any[] = []
  physics.world.forEachCollider((c: any) => { if (c.vertices?.() && c.indices?.()) shapes.push([c.vertices(), c.indices()]) })
  result.map = { shapes: shapes.length, triangles: shapes.reduce((sum, [, i]) => sum + i.length / 3, 0) }
  const start = performance.now()
  const made = shapes.map(([v, i]) => physics.createTrimesh(v, i))
  result.map.buildMs = round(performance.now() - start, 1)
  for (const collider of made) physics.world.removeCollider(collider, false)
  physics.step(DT)
  return { result, answers }
}

/** Play for a while and measure what the engine takes of each frame. */
async function measurePlay() {
  const { physics, player, garage, input, getSquad, damage } = (window as any).__game
  player.placeAt({ x: 8, y: 1.5, z: 176 })
  // Bots move and fight, but nobody dies and ends the measurement.
  damage.applyDamage = () => {}
  let spent = 0
  let stepping = 0
  let steps = 0
  let depth = 0
  const originals: Array<[any, string, any]> = []
  const wrap = (object: any, name: string, isStep = false) => {
    const own = object[name]
    originals.push([object, name, own])
    object[name] = function (...args: unknown[]) {
      const start = performance.now()
      depth++
      try { return own.apply(this, args) } finally {
        depth--
        const time = performance.now() - start
        if (depth === 0) spent += time
        if (isStep) { stepping += time; steps++ }
      }
    }
  }
  wrap(physics, 'step', true)
  for (const name of ['raycast', 'raycastMap', 'spherecast', 'sweepSphere', 'sweepCapsule', 'overlapBox', 'overlapCapsule']) wrap(physics, name)
  for (const car of garage.cars) wrap(car, 'update')
  input.engaged = true
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW' }))
  const frames: number[] = []
  const costs: number[] = []
  await new Promise<void>((done) => {
    let last = performance.now()
    const begin = last
    const next = () => {
      const now = performance.now()
      if (now - begin > 2000) { frames.push(now - last); costs.push(spent) }
      else { stepping = 0; steps = 0 }
      last = now
      spent = 0
      if (now - begin > 14000) done()
      else requestAnimationFrame(next)
    }
    requestAnimationFrame(next)
  })
  document.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW' }))
  for (const [object, name, own] of originals) object[name] = own
  const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
  const slow = [...frames].sort((a, b) => b - a)[Math.floor(frames.length * 0.05)]
  return {
    fps: Number((1000 / mean(frames)).toFixed(1)), slowFrameMs: Number(slow.toFixed(1)),
    physicsMsPerFrame: Number(mean(costs).toFixed(2)), stepMs: Number((stepping / steps).toFixed(3)), stepsPerFrame: Number((steps / frames.length).toFixed(2)),
    bots: getSquad().members.length, cars: garage.cars.length,
  }
}

type Send = (method: string, params?: object) => Promise<any>

async function openBrowser() {
  const program = BROWSERS.find((path) => path && existsSync(path))
  if (!program) throw new Error('No Chrome found. Set CHROME_PATH to one.')
  const profile = await mkdtemp(join(tmpdir(), 'physics-bench-'))
  const chrome = spawn(program, ['--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`, '--no-first-run',
    '--mute-audio', '--window-size=1280,720', '--disable-gpu-vsync', '--disable-frame-rate-limit', 'about:blank'], { stdio: 'ignore' })
  for (let i = 0; i < 60; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/json/version`).then(() => true, () => false)) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  return async () => {
    const gone = new Promise((resolve) => chrome.once('exit', resolve))
    chrome.kill()
    await gone
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {})
  }
}

async function openPage(errors: string[]): Promise<{ send: Send; close: () => Promise<void> }> {
  const { id, webSocketDebuggerUrl } = await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`, { method: 'PUT' }).then((r) => r.json())
  const socket = new WebSocket(webSocketDebuggerUrl)
  await new Promise((resolve) => { socket.onopen = resolve })
  const waiting = new Map<number, (answer: any) => void>()
  let count = 0
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(String(data))
    if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  }
  const send: Send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++count, ({ result, error }) => (error ? reject(new Error(error.message)) : resolve(result)))
    socket.send(JSON.stringify({ id: count, method, params }))
  })
  return { send, close: async () => { socket.close(); await fetch(`http://127.0.0.1:${PORT}/json/close/${id}`) } }
}

async function measure(address: string) {
  const errors: string[] = []
  const { send, close } = await openPage(errors)
  const run = async (expression: string) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }
  try {
    await send('Runtime.enable')
    await send('Page.enable')
    // tsx wraps functions in this helper.
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `${SEEDED_RANDOM}; globalThis.__name = (f) => f` })
    await send('Page.navigate', { url: address + PAGE })
    const startedAt = Date.now()
    const isReady = `!!window.__game && document.getElementById('loading').style.display === 'none' && window.__game.garage.cars.length > 0`
    while (!(await run(isReady))) {
      if (Date.now() - startedAt > 180_000) throw new Error(`The game at ${address} did not load. ${errors.join('\n')}`)
      await new Promise((resolve) => setTimeout(resolve, 500))
    }
    const loadSeconds = (Date.now() - startedAt) / 1000
    await new Promise((resolve) => setTimeout(resolve, 2000))
    const { result, answers } = await run(`(${measureEngine})()`)
    const play = await run(`(${measurePlay})()`)
    return { address, loadSeconds, ...result, play, answers, errors }
  } finally {
    await close()
  }
}

const args = process.argv.slice(2)
const option = (name: string) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : undefined)
const rounds = Number(option('--rounds') ?? 1)
const file = option('--json')
if (!args.length) throw new Error('Give the address of a dev server.')
const closeBrowser = await openBrowser()
const all: any[] = []
try {
  for (let round = 0; round < rounds; round++) {
    for (const address of round % 2 ? [...args].reverse() : args) {
      const measured = await measure(address)
      all.push(measured)
      const { answers, walking, driving, ...numbers } = measured as any
      console.log(JSON.stringify({ ...numbers, drivingStepMs: driving?.stepMs }))
      if (file) await writeFile(file, JSON.stringify(all))
    }
  }
} finally {
  await closeBrowser()
}
