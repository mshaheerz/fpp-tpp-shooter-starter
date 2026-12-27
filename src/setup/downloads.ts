import { DefaultLoadingManager } from 'three'

/** How far each file on its way is, 0..1. */
const active = new Map<string, number>()
let finished = 0

/** Keep count of the files that three.js loads. Call once, before the first of them. */
export function countDownloads() {
  const { itemStart, itemEnd } = DefaultLoadingManager
  DefaultLoadingManager.itemStart = (url) => {
    if (!active.has(url)) active.set(url, 0)
    itemStart(url)
  }
  DefaultLoadingManager.itemEnd = (url) => {
    if (active.delete(url)) finished++
    itemEnd(url)
  }
}

/** For a loader's `onProgress`: large files take long enough to show how much of them has arrived. */
export const noteDownload = (url: string) => ({ loaded, total, lengthComputable }: ProgressEvent) => {
  if (lengthComputable && total > 0 && active.has(url)) active.set(url, Math.min(1, loaded / total))
}

/** Tells how much of everything that loads from now on has arrived, 0..1, including what is already on its way. */
export function measureDownloads(): () => number {
  const before = finished
  return () => {
    const done = finished - before
    let arrived = done
    for (const part of active.values()) arrived += part
    return done + active.size === 0 ? 0 : arrived / (done + active.size)
  }
}
