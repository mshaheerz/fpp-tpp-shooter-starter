import { clamp, lerp, smooth } from '../common/math'
import { CAPSULE_HALF_HEIGHT, CAPSULE_RADIUS, CROUCH_HALF_HEIGHT_SCALE, VAULT_MAX_HEIGHT, VAULT_THIN } from './movementConstants'
import type { Obstacle } from './obstacle'

/**
 * How a player gets up onto something, over it or through it, made to measure
 * from its height and depth. Everything follows from a `Climb` and the time in
 * it, so other computers show the same movement without being told more.
 */

/**
 * - `step`: a foot on top, and up. `stride`: a foot on top, and down behind it.
 * - `vault`: a hand on top, and the legs swing past it.
 * - `climb`: both hands on the edge, pull and push up, then a foot on top.
 * - `through`: a foot on the sill and folded up through a window, or over a fence too high to vault.
 */
export type ClimbKind = 'step' | 'stride' | 'vault' | 'climb' | 'through'

export interface Climb {
  kind: ClimbKind
  /** Top of the front edge, in the world. */
  edge: [x: number, y: number, z: number]
  /** Horizontal direction across it, length 1. */
  ahead: [x: number, z: number]
  /** From the feet up to the top when it began. */
  height: number
  /** Where the middle of the body was then: below 0, in front of the edge. */
  from: number
  /** How fast (m/s) the player came. */
  speed: number
  depth: number
  /** Free height above the top. */
  room: number
  /** Where it ends: past the edge, and the ground there below the top. */
  to: number
  drop: number
  /** It ends crouched, for want of room. */
  crouched?: boolean
}

/** Middle of a standing and of a crouched body above its feet. */
const STAND = CAPSULE_HALF_HEIGHT + CAPSULE_RADIUS
const CROUCHED = CAPSULE_HALF_HEIGHT * CROUCH_HALF_HEIGHT_SCALE + CAPSULE_RADIUS
/** Up to this height (m) the legs manage without the hands. */
const LEGS_ONLY = 0.72
/** With less room than this above the top, the body has to fold up. */
const FREE_ROOM = 1.7
/** Faster than this (m/s) at something, the player wants to get past it, without stopping. */
export const RUNNING = 3.2
/** Share of a runner's speed they have during each movement, and the share they leave with. */
const RUN_SHARES: Record<ClimbKind, [during: number, after: number]> = { step: [0.9, 1], stride: [0.95, 1], vault: [0.88, 1], climb: [0.85, 0.85], through: [0.75, 0.85] }
/** How fast (m/s) a runner gets up something low and something as high as they can climb, and comes down. */
const RISE_SPEED = [3.3, 2.5]
const SINK_SPEED = 4.5
/** Seconds a runner's legs take from the last step of the movement into the run. */
const RUN_ON = 0.16
/** Share of the speed a walker leaves with behind it. */
const WALK_KEPT = 0.85
/** Running, something up to this deep is crossed instead of climbed onto. */
const RUN_ACROSS = 1
/** With the ground behind it this much (m) lower than in front, only someone running at it jumps over. */
const DEEP = 2
/** Further down than this behind it, the body is let go in the air. */
const LET_GO = 1.7
/** How fast (m/s) it falls then. */
const LET_GO_SPEED = 4
/** How far (m) a runner's next step goes, and how far the body bows on top of what it does in a run. */
const NEXT_STEP = 0.25
const RUN_LEAN = 0.05
/** Room (m) the view needs below a lintel. */
const EYE_ROOM = 0.22
/** Lowest middle of the body, from the top, at which the arms reach the edge. */
const HANG = -0.95

const short = (value: number) => Math.round(value * 1000) / 1000

/** Pick the movement, or null if there is none for it. */
export function planClimb(obstacle: Obstacle, from: number, speed: number): Climb | null {
  const running = speed > RUNNING
  const { edge, ahead, height, depth, perch, beyond } = obstacle
  const room = Math.min(obstacle.room, 9)
  // Short numbers make short messages to the other computers.
  const shared = {
    edge: edge.toArray().map(short) as Climb['edge'], ahead: [short(ahead.x), short(ahead.z)] as Climb['ahead'],
    height: short(height), from: short(from), speed: short(speed), depth: short(depth), room: short(room),
  }
  const isOpening = obstacle.isWindow || room < STAND * 2
  const canVault = room >= FREE_ROOM && height <= VAULT_MAX_HEIGHT
  const crosses = beyond && (!perch || isOpening || (depth < VAULT_THIN && canVault && (running || beyond.drop - height < DEEP)) || (running && canVault && depth < RUN_ACROSS))
  if (crosses) {
    const kind = !canVault || obstacle.isWindow ? 'through' : height < LEGS_ONLY ? 'stride' : 'vault'
    return { ...shared, kind, to: short(beyond.along), drop: short(beyond.drop) }
  }
  if (!perch) return null
  return { ...shared, kind: height < LEGS_ONLY && !perch.crouched ? 'step' : 'climb', to: short(perch.along), drop: 0, crouched: perch.crouched || undefined }
}

/** Numbers at moments (s): past the edge, above the top, and to the right of the middle (m). */
type Path = Array<[time: number, along: number, up: number, side?: number, tilt?: number]>
/** A share or an angle at moments (s). */
type Curve = Array<[time: number, value: number]>

export interface ClimbMotion {
  duration: number
  /** Middle of the body. */
  body: Path
  /** Soles, left and right, with how far (radians) the toes point up. */
  feet: [Path, Path]
  /** Where the hands hold on; null for a hand that carries the gun. */
  hands: [HandHold | null, HandHold | null]
  /** How far (radians) the body leans forward, and over to the right. */
  lean: Curve
  roll: Curve
  /** Speed (m/s) across it at the start and the end, and upward at the end. */
  flow?: { start: number; end: number; rise: number }
}
interface HandHold { along: number; side: number; share: Curve }

const cached = new WeakMap<Climb, ClimbMotion>()

export function motionOf(climb: Climb): ClimbMotion {
  let motion = cached.get(climb)
  if (!motion) cached.set(climb, motion = flowing(climb, { step: stepUp, stride, vault, climb: climbUp, through: goThrough }[climb.kind](climb)))
  return motion
}

const isRun = ({ speed }: Climb) => speed > RUNNING

/** Goes into the movement and out of it at the player's speed. A runner also gets through it about as fast as they came. */
function flowing(climb: Climb, motion: ClimbMotion): ClimbMotion {
  const { kind, speed } = climb
  const staysOnTop = kind === 'climb' || kind === 'step'
  const falls = endsInAir(climb)
  const [during, after] = RUN_SHARES[kind]
  const kept = isRun(climb) ? speed * after : staysOnTop ? 0 : Math.max(falls ? 1.2 : 0, speed * WALK_KEPT)
  const flow = { start: speed, end: kept, rise: falls ? -LET_GO_SPEED : 0 }
  if (!isRun(climb)) return { ...motion, flow }

  // The time each part takes follows from how far the body goes in it. Hands and feet keep up.
  const { body } = motion
  const rise = lerp(RISE_SPEED[0], RISE_SPEED[1], clamp(climb.height - 1, 0, 1.4) / 1.4)
  const times = [0]
  for (let i = 1; i < body.length; i++) {
    const [, along, up] = body[i]
    const [, before, below] = body[i - 1]
    times.push(times[i - 1] + Math.max(0.03, Math.abs(along - before) / (speed * during), up > below ? (up - below) / rise : (below - up) / SINK_SPEED))
  }
  const last = body.length - 1
  const retime = (time: number) => {
    if (time >= body[last][0]) return times[last] + time - body[last][0]
    let i = 0
    while (i < last - 1 && time >= body[i + 1][0]) i++
    return lerp(times[i], times[i + 1], (time - body[i][0]) / (body[i + 1][0] - body[i][0]))
  }
  const path = (points: Path) => points.map(([time, ...place]) => [retime(time), ...place]) as Path
  const curve = (points: Curve) => points.map(([time, value]): Curve[number] => [retime(time), value])
  const hand = (hold: HandHold | null) => hold && { ...hold, share: curve(hold.share) }
  return {
    duration: retime(motion.duration), body: path(body), feet: [path(motion.feet[0]), path(motion.feet[1])],
    hands: [hand(motion.hands[0]), hand(motion.hands[1])], lean: curve(motion.lean), roll: curve(motion.roll), flow,
  }
}

/** Whether the gun stays in the right hand; otherwise it goes on the back. */
export const keepsGun = (climb: Climb) => motionOf(climb).hands[1] === null

/** Half the distance between the feet. */
const STANCE = 0.12
const HAND_SIDE = 0.25

function stepUp(climb: Climb): ClimbMotion {
  const { height: h, from, to } = climb
  const next = isRun(climb) ? NEXT_STEP : 0
  const start = STAND - h
  const up = 0.2 + h * 0.06
  const end = up + 0.34
  return {
    duration: end,
    body: [[0, from, start], [up * 0.6, from * 0.6, start + 0.05], [up + 0.08, lerp(-0.1, to, 0.4), 0.7], [end, to, STAND]],
    feet: [
      [[0, from, -h, -STANCE], [up, from, -h + 0.02, -STANCE], [up + 0.13, -0.16, 0.1, -STANCE, -0.3], [end - 0.06, to + next * 0.7, next * 0.2, -STANCE], [end, to + next, 0, -STANCE]],
      [[0, from, -h, STANCE], [0.03, from, -h, STANCE], [up * 0.65, -0.2, 0.1, STANCE, 0.15], [up, Math.min(to, 0.2), 0, STANCE], [end, Math.min(to, 0.2), 0, STANCE]],
    ],
    hands: [null, null],
    lean: [[0, 0], [up, 0.3], [end, next && RUN_LEAN]],
    roll: [[0, 0]],
  }
}

function stride(climb: Climb): ClimbMotion {
  const { height: h, from, depth } = climb
  const start = STAND - h
  const up = 0.2 + h * 0.05
  const over = up + 0.16 + depth * 0.1
  const landing = land(climb, over, 0.72)
  const on = depth / 2
  return {
    duration: landing.end,
    body: [[0, from, start], [up, -0.12, 0.66], [over, depth + 0.12, 0.72], ...landing.body],
    feet: [
      [[0, from, -h, -STANCE], [up - 0.02, from, -h + 0.02, -STANCE], [up + 0.12, on, 0.16, -STANCE - 0.06], [over, depth + 0.3, 0.05, -STANCE, 0.2], ...landing.foot(0, -STANCE)],
      [[0, from, -h, STANCE], [0.03, from, -h, STANCE], [up * 0.65, -0.2, 0.12, STANCE, 0.15], [up, on, 0, STANCE], [over, on, 0.01, STANCE, -0.4], [over + 0.1, depth + 0.12, 0.08, STANCE, -0.2], ...landing.foot(0.06, STANCE)],
    ],
    hands: [null, null],
    lean: [[0, 0], [up, 0.3], [over, 0.15], ...landing.upright(0.25)],
    roll: [[0, 0]],
  }
}

function vault(climb: Climb): ClimbMotion {
  const { height: h, from, to, depth } = climb
  const start = STAND - h
  const hold = 0.14
  const top = hold + 0.17 + 0.14 * Math.max(0, h - 0.8) + depth * 0.1
  const over = top + 0.14
  const landing = land(climb, over, 0.3)
  return {
    duration: landing.end,
    body: [[0, from, start], [hold, Math.max(from, -0.34), Math.max(start + 0.03, -0.1)], [top, depth * 0.5, 0.44], [over, depth + 0.3, 0.3], ...landing.body],
    feet: [
      [[0, from, -h, -STANCE], [hold + 0.02, from + 0.04, -h + 0.03, -STANCE, -0.5], [top - 0.02, -0.18, 0.06, 0.22, -0.4], [top + 0.08, depth + 0.05, 0.15, 0.3, 0.1], [over + 0.05, lerp(depth, to, 0.6), -0.2, 0, 0.2], ...landing.foot(0.05, -STANCE)],
      [[0, from, -h, STANCE], [hold * 0.5, from, -h + 0.02, STANCE, -0.3], [top - 0.07, -0.06, 0.14, 0.46, 0], [top + 0.04, depth + 0.15, 0.16, 0.42, 0.2], [over + 0.03, lerp(depth, to, 0.8) + 0.15, -0.3, 0.24, 0.3], ...landing.foot(0, STANCE)],
    ],
    hands: [{ along: clamp(depth * 0.4, 0.05, 0.3), side: -HAND_SIDE, share: [[0, 0], [hold, 1], [top + 0.06, 1], [over + 0.1, 0]] }, null],
    lean: [[0, 0], [hold, 0.4], [top, 0.75], [over, 0.35], ...landing.upright(0.3)],
    roll: [[0, 0], [hold, -0.1], [top, -0.4], [over, -0.15], [landing.touch, 0]],
  }
}

/** Hands on the edge and up, until the weight is over them; the first part of `climbUp` and `goThrough`. */
function pullUp(climb: Climb) {
  const { height: h, from } = climb
  const start = STAND - h
  const hang = Math.max(start, HANG)
  const hold = 0.16 + 0.12 * Math.max(0, hang - start)
  const above = hold + 0.2 + 0.26 * Math.max(0, 0.05 - hang)
  const isHigh = h > 1.35
  // Feet that leave the ground walk up the front.
  const wall = Math.max(-h, hang - 0.72)
  const body: Path = [[0, from, start]]
  if (isHigh) body.push([hold * 0.45, lerp(from, -0.34, 0.5), start - 0.09])
  // At a run the body keeps going forward over the hands.
  const flies = isRun(climb) && !isHigh
  body.push([hold, Math.max(from, flies ? -0.5 : -0.36), hang], [above, flies ? -0.18 : -0.25, 0.08])
  const feet = [-1, 1].map((side): Path => {
    const path: Path = [[0, from, -h, side * STANCE]]
    if (!isHigh) return [...path, [above - (side > 0 ? 0.16 : 0.02), from, -h + 0.03, side * STANCE, -0.5]]
    const late = side > 0 ? 0 : 0.1
    path.push([hold * 0.7, from, -h + 0.02, side * STANCE, -0.6], [hold + 0.08 + late, -0.13, wall + 0.12, side * 0.14, 0.9])
    path.push([above - 0.14 + late, -0.13, Math.max(wall + 0.14, -0.72 + late), side * 0.14, 0.8])
    return path
  })
  return { hold, above, body, feet, flies }
}

function climbUp(climb: Climb): ClimbMotion {
  const { to, crouched } = climb
  const { hold, above, body, feet: [left, right], flies } = pullUp(climb)
  const over = flies ? 0.08 : -0.06
  const on = above + 0.19
  const rise = on + 0.27
  const end = rise + 0.15
  const tall = crouched ? CROUCHED : STAND
  // Folded up below a ceiling.
  const low = crouched ? 0.8 : 0.3
  const step = Math.min(to, 0.2)
  const next = isRun(climb) && !crouched ? NEXT_STEP : 0
  return {
    duration: end,
    body: [...body, [on, over, 0.38], [rise, lerp(over, to, 0.75), lerp(0.38, tall, 0.72)], [end, to, tall]],
    feet: [
      [...left, [on + 0.02, -0.22, -0.3, -0.14, 0], [on + 0.15, -0.14, 0.12, -0.14, -0.3], [rise + 0.02, to + next * 0.6, next * 0.3, -STANCE], [end, to + next, 0, -STANCE]],
      [...right, [on - 0.1, -0.2, 0.1, 0.17, 0.1], [on, step, 0, 0.16], [end, step, 0, STANCE]],
    ],
    hands: [-1, 1].map((side) => ({ along: 0.06, side: side * HAND_SIDE, share: [[0, 0], [hold, 1], [on + (side < 0 ? 0.1 : 0.03), 1], [rise + 0.02, 0]] as Curve })) as ClimbMotion['hands'],
    lean: [[0, 0], [hold, 0.12], [above, 0.45], [on, 0.85], [rise, Math.max(low, 0.4)], [end, crouched ? 0.5 : next && RUN_LEAN]],
    roll: [[0, 0]],
  }
}

function goThrough(climb: Climb): ClimbMotion {
  const { depth, room } = climb
  const { hold, above, body, feet: [left, right], flies } = pullUp(climb)
  const on = above + 0.17
  const over = on + 0.24 + depth * 0.15
  // As low as the lintel makes it, as high as is comfortable.
  const low = clamp(room - 0.72, 0.26, 0.5)
  const bow = lerp(1.3, 0.8, clamp((room - 0.95) / 0.7, 0, 1))
  const landing = land(climb, over, low * 0.75)
  const sill = clamp(depth / 2, 0.04, 0.6)
  // Out of a deep one, no further than the leg on it reaches.
  const out = Math.min(depth + 0.2, sill + 0.6)
  return {
    duration: landing.end,
    body: [...body, [on, flies ? 0.1 : -0.02, low], [over, out, low * 0.75], ...landing.body],
    feet: [
      [...left, [on, -0.24, -0.2, -0.1, -0.2], [on + 0.13, lerp(-0.1, depth, 0.5), 0.13, -0.08, 0], [over + 0.02, depth + 0.3, 0, -STANCE, 0.3], ...landing.foot(0, -STANCE)],
      [...right, [on - 0.1, -0.2, 0.1, 0.17, 0.1], [on, sill, 0, 0.14], [over, sill, 0.01, 0.14, -0.5], [over + 0.12, depth + 0.12, 0.07, 0.14, -0.3], ...landing.foot(0.07, STANCE)],
    ],
    hands: [
      { along: 0.06, side: -HAND_SIDE - 0.04, share: [[0, 0], [hold, 1], [on + 0.14, 1], [over + 0.08, 0]] },
      // Low sills need only one hand; the other one keeps the gun.
      climb.height > 1.35 ? { along: 0.06, side: HAND_SIDE + 0.04, share: [[0, 0], [hold, 1], [on + 0.05, 1], [over, 0]] } : null,
    ],
    lean: [[0, 0], [hold, 0.2], [above, 0.6], [on, bow], [over - 0.04, bow], ...landing.upright(0.4)],
    roll: [[0, 0]],
  }
}

/** How high (m) the eyes are above the middle of the body, given how high they are in someone standing: lower under a lintel. */
export function eyesAt(climb: Climb, time: number, standing: number): number {
  const { depth, room, crouched } = climb
  const motion = motionOf(climb)
  if (crouched) return standing * lerp(1, CROUCHED / STAND, smooth(time, motion.duration * 0.4, motion.duration))
  if (room >= FREE_ROOM) return standing
  const [along, middle] = bodyAt(motion, time, [])
  const share = smooth(along, -0.6, -0.3) * (1 - smooth(along, depth + 0.3, depth + 0.6))
  return lerp(standing, Math.min(standing, room - EYE_ROOM - middle), share)
}

/** Come down behind it at `to`, from `height` above the top at the time `over`. */
function land(climb: Climb, over: number, height: number) {
  const { to, drop } = climb
  const falls = drop > LET_GO
  const floor = falls ? -LET_GO + 0.35 : -drop
  const middle = floor + (falls ? STAND : 0.7)
  const touch = over + clamp(Math.sqrt((2 * Math.max(0.05, height - middle)) / 17), 0.1, 0.5)
  if (isRun(climb) && !falls) {
    // Onto the front foot and on, while the other one comes past it.
    return {
      touch,
      end: touch,
      upright: (_bow: number): Curve => [[touch, RUN_LEAN]],
      body: [[touch, to, -drop + STAND]] as Path,
      foot: (late: number, side: number): Path => late
        ? [[touch, to - 0.3, floor + 0.3, side, -0.6], [touch + RUN_ON, to + 0.7, floor + 0.2, side]]
        : [[touch, to + NEXT_STEP, floor, side, 0.1], [touch + RUN_ON, to + NEXT_STEP, floor, side, -0.5]],
    }
  }
  const end = falls ? touch : touch + 0.2
  return {
    touch,
    end,
    upright: (bow: number): Curve => [[touch, bow], [end, 0]],
    body: (falls ? [[touch, to, middle]] : [[touch, to - 0.1, middle], [end, to, -drop + STAND]]) as Path,
    foot: (late: number, side: number): Path => [[touch + (falls ? 0 : late), to + (late ? 0 : 0.06), floor, side], [end + 0.01, to + (late ? 0 : 0.06), floor, side]],
  }
}

/** Whether the body is let go in the air behind it. */
export const endsInAir = ({ drop }: Climb) => drop > LET_GO

/** Where a path is at `time`, easing through its points without overshooting them: a value that stays the same stands still. */
export function bodyAt({ body, flow }: ClimbMotion, time: number, out: number[]): number[] {
  out[0] = eased(body, time, 1, flow?.start, flow?.end)
  out[1] = eased(body, time, 2, 0, flow?.rise)
  return out
}
export function pathAt(path: Path, time: number, out: number[]): number[] {
  for (let part = 1; part < 5; part++) out[part - 1] = eased(path, time, part)
  return out
}
export const curveAt = (curve: Curve, time: number) => eased(curve, time, 1)

function eased(points: ReadonlyArray<ReadonlyArray<number | undefined>>, time: number, part: number, start = 0, end = 0): number {
  const value = (i: number) => points[i][part] ?? 0
  const at = (i: number) => points[i][0]!
  const last = points.length - 1
  if (time <= at(0)) return value(0)
  if (time >= at(last)) return value(last)
  let i = 0
  while (time >= at(i + 1)) i++
  const slope = (j: number) => (value(j + 1) - value(j)) / Math.max(1e-4, at(j + 1) - at(j))
  const tangent = (j: number) => {
    if (j === 0 || j === last) {
      // More than three times as steep as the way there, it would overshoot.
      const wanted = j ? end : start
      const steepest = slope(j ? j - 1 : 0) * 3
      return wanted * steepest <= 0 ? 0 : Math.sign(wanted) * Math.min(Math.abs(wanted), Math.abs(steepest))
    }
    const [before, after] = [slope(j - 1), slope(j)]
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after)
  }
  const span = Math.max(1e-4, at(i + 1) - at(i))
  const t = (time - at(i)) / span
  const [t2, t3] = [t * t, t * t * t]
  return (2 * t3 - 3 * t2 + 1) * value(i) + (t3 - 2 * t2 + t) * span * tangent(i) + (3 * t2 - 2 * t3) * value(i + 1) + (t3 - t2) * span * tangent(i + 1)
}
