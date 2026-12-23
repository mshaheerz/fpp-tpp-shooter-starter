const listeners: Array<() => void> = []
let scheduled = false

/** Run `listener` whenever the editor's state has changed. */
export function onRefresh(listener: () => void) {
  listeners.push(listener)
}

/** Redraw everything that shows the state, once, in the next frame. */
export function refresh() {
  if (scheduled) return
  scheduled = true
  requestAnimationFrame(() => {
    scheduled = false
    for (const listener of listeners) listener()
  })
}
