import { buffersOf, gather, trace, type BakeJob, type Traced } from './bakeBounce'

/**
 * The first worker gets the job and hands it on to the others through `others`,
 * because copying a big map's triangles that often would hold up the game.
 */
export type BounceQuestion =
  /** Trace the rays of the points from `first` to `end`. */
  | { job: BakeJob; first: number; end: number; others?: { port: MessagePort; first: number; end: number }[] }
  /** The job comes through here. */
  | { port: MessagePort }
  /** Put together what all of them traced. */
  | { parts: Traced[] }

/** A worker's own `postMessage` takes what to hand over instead of an address. */
const answer = postMessage as (message: unknown, transfer: Transferable[]) => void

let job: BakeJob

function reply({ data }: MessageEvent<BounceQuestion>) {
  if ('port' in data) data.port.onmessage = reply
  else if ('parts' in data) {
    const light = gather(job, data.parts)
    answer(light, light.map(({ buffer }) => buffer as ArrayBuffer))
  } else {
    job = data.job
    for (const { port, first, end } of data.others ?? []) port.postMessage({ job, first, end })
    const traced = trace(data.job, data.first, data.end)
    answer(traced, buffersOf(traced))
  }
}
addEventListener('message', reply)
