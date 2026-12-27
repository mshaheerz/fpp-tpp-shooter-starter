import { isTouch } from '../common/device'
import { settings, watchSettings } from '../settings'
import type { InputManager } from '../InputManager'

/** Slower than this (radians per second) is the sensor's own noise. */
const NOISE = 0.008
const DEGREE = Math.PI / 180

/** Whether the phone tells how it turns; 'waiting' until it first does. */
export type GyroState = 'off' | 'waiting' | 'works' | 'missing'

interface GyroscopeSensor extends EventTarget {
  x: number | null
  y: number | null
  z: number | null
  start(): void
  stop(): void
}
type GyroscopeClass = new (options: { frequency: number }) => GyroscopeSensor

let state: GyroState = 'off'
const listeners = new Set<(state: GyroState) => void>()
/** Gets the turning speeds around the phone's own axes, held upright: to the right, up, and out of the screen. */
let onTurn: ((x: number, y: number) => void) | null = null
let stop: (() => void) | null = null

function report(now: GyroState) {
  if (now === state) return
  state = now
  for (const listener of listeners) listener(state)
}

export function watchGyro(listener: (state: GyroState) => void) {
  listeners.add(listener)
  listener(state)
}

function read(x: number | null, y: number | null) {
  if (x === null || y === null) return
  report('works')
  onTurn?.(x, y)
}

function start() {
  report('waiting')
  const { Gyroscope } = window as unknown as { Gyroscope?: GyroscopeClass }
  if (!Gyroscope) {
    startWithEvents()
    return
  }
  try {
    const sensor = new Gyroscope({ frequency: 60 })
    sensor.addEventListener('reading', () => read(sensor.x, sensor.y))
    sensor.addEventListener('error', () => report('missing'))
    sensor.start()
    stop = () => sensor.stop()
  } catch {
    startWithEvents()
  }
}

/** For browsers without the sensor above, such as Safari and Firefox. */
function startWithEvents() {
  const listen = ({ rotationRate }: DeviceMotionEvent) => {
    if (rotationRate?.alpha == null || rotationRate.beta == null) return
    read(rotationRate.alpha * DEGREE, rotationRate.beta * DEGREE)
  }
  window.addEventListener('devicemotion', listen)
  // Without a sensor there are no events at all.
  const timer = setTimeout(() => { if (state === 'waiting') report('missing') }, 3000)
  stop = () => {
    window.removeEventListener('devicemotion', listen)
    clearTimeout(timer)
  }
}

/** An iPhone asks the player first, and only right after a tap. */
export async function askForGyro() {
  const { requestPermission } = (window.DeviceMotionEvent ?? {}) as unknown as { requestPermission?: () => Promise<string> }
  await requestPermission?.call(window.DeviceMotionEvent).catch(() => {})
}

/** Turn the view along with the phone, when the player has chosen that. */
export function setUpGyro(input: InputManager) {
  if (!isTouch) return
  let last = 0
  onTurn = (x, y) => {
    const now = performance.now()
    const dt = Math.min(0.05, (now - last) / 1000)
    last = now
    if (!input.locked || Math.hypot(x, y) < NOISE) return
    // From the phone's axes to those of the picture on it.
    const angle = (screen.orientation?.angle ?? 90) * DEGREE
    const right = x * Math.cos(angle) - y * Math.sin(angle)
    const up = x * Math.sin(angle) + y * Math.cos(angle)
    input.tilt(up * dt, right * dt)
  }
  watchSettings(() => {
    const isWanted = settings.gyro !== 'off'
    if (isWanted === (stop !== null)) return
    if (isWanted) start()
    else {
      stop?.()
      stop = null
      report('off')
    }
  })
}
