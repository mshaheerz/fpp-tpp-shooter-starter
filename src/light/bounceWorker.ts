import { buffersOf, gather, trace, type BakeJob, type Traced } from './bakeBounce'

/** Trace the rays of some points, or put together what others traced. */
export type BounceQuestion = { job: BakeJob; first: number; end: number } | { job: BakeJob; parts: Traced[] }

/** A worker's own `postMessage` takes what to hand over instead of an address. */
const answer = postMessage as (message: unknown, transfer: Transferable[]) => void

addEventListener('message', ({ data }: MessageEvent<BounceQuestion>) => {
  if ('parts' in data) {
    const light = gather(data.job, data.parts)
    answer(light, light.map(({ buffer }) => buffer as ArrayBuffer))
  } else {
    const traced = trace(data.job, data.first, data.end)
    answer(traced, buffersOf(traced))
  }
})
