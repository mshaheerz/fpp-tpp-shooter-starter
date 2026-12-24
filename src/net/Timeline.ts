import { clamp } from '../common/math'

const LENGTH = 40

/** Seconds, for `at` in messages. */
export const clock = () => performance.now() / 1000

export interface Sample<T> {
  from: T
  to: T
  /** 0..1 from one to the other. */
  t: number
  /** Seconds since the newest value should have been replaced. */
  overdue: number
}

/**
 * Values from another computer, shown a little late, so there is nearly always a
 * newer one to move towards however unevenly they arrive.
 */
export class Timeline<T> {
  private values: Array<{ at: number; value: T }> = []
  /** This computer's clock minus the other's, plus the shortest time a message took. */
  private offset: number | null = null

  constructor(private readonly delay: number) {}

  add(at: number, value: T, now = clock()) {
    const last = this.values[this.values.length - 1]
    if (last && at <= last.at) return
    const offset = now - at
    // Follows a connection that got slower, but slowly.
    this.offset = this.offset === null || offset < this.offset ? offset : this.offset + (offset - this.offset) * 0.01
    this.values.push({ at, value })
    if (this.values.length > LENGTH) this.values.shift()
  }

  clear() {
    this.values = []
  }

  sample(now = clock()): Sample<T> | null {
    const { values } = this
    if (values.length === 0 || this.offset === null) return null
    const time = now - this.offset - this.delay
    while (values.length > 1 && values[1].at <= time) values.shift()
    const [a, b = a] = values
    const t = b === a ? 0 : clamp((time - a.at) / (b.at - a.at), 0, 1)
    return { from: a.value, to: b.value, t, overdue: Math.max(0, time - values[values.length - 1].at) }
  }
}
