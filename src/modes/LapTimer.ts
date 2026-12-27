import type { RaceTrack } from '../maps/layoutTypes'
import { findOnTrack, trackPath, type TrackPath } from '../maps/raceTrack'

export interface LapState {
  /** Seconds in this lap; null until the start line was crossed. */
  time: number | null
  last: number | null
  best: number | null
  /** A part of the track was left out, so this lap won't count. */
  isCut: boolean
}

/** The lap is watched in this many parts, which have to be driven in order. */
const PARTS = 16
/** Farther than this (m) from the middle of the track, a car isn't on it. */
const REACH = 14

/** Times the laps of the car the player drives. */
export class LapTimer {
  readonly state: LapState = { time: null, last: null, best: null, isCut: false }
  private readonly path: TrackPath
  /** The part the car was in last; null if it wasn't on the track. */
  private part: number | null = null
  /** How many parts of this lap were driven in order. */
  private done = 0

  constructor(track: RaceTrack) {
    this.path = trackPath(track)
  }

  update(dt: number, { x, z }: { x: number; z: number }) {
    const { state, path } = this
    if (state.time !== null) state.time += dt
    const { along, off } = findOnTrack(path, x, z)
    if (off > REACH) return
    const part = Math.floor((along / path.length) * PARTS) % PARTS
    const before = this.part
    this.part = part
    if (before === part || before === null) return
    if (part === 0 && before === PARTS - 1) this.crossStart()
    else if (state.time !== null && part === this.done + 1) this.done = part
    // Going back a little, as after a spin, is fine.
    else if (state.time !== null && part > this.done) state.isCut = true
  }

  /** The player got out: this lap is over, the times stay. */
  stop() {
    this.part = null
    this.state.time = null
    this.state.isCut = false
  }

  private crossStart() {
    const { state } = this
    if (state.time !== null && !state.isCut && this.done === PARTS - 1) {
      state.last = state.time
      state.best = Math.min(state.best ?? Infinity, state.time)
    }
    state.time = 0
    state.isCut = false
    this.done = 0
  }
}
