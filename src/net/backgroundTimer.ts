const INTERVAL = 33

/**
 * Calls `tick` while the page is hidden. Browsers stop drawing hidden pages and
 * slow down their timers, but not those of a worker.
 */
export function createBackgroundTimer(tick: (now: number) => void) {
  const source = `let timer; onmessage = ({ data }) => { clearInterval(timer); if (data) timer = setInterval(() => postMessage(0), ${INTERVAL}) }`
  const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
  worker.onmessage = () => { if (document.hidden) tick(performance.now()) }
  const update = () => worker.postMessage(document.hidden)
  document.addEventListener('visibilitychange', update)
  update()
}
