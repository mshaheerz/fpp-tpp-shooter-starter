let timer = 0

/** Show a short message at the bottom of the view. */
export function toast(message: string, isError = false) {
  const element = document.getElementById('toast')!
  element.textContent = message
  element.classList.toggle('is-error', isError)
  element.classList.add('visible')
  clearTimeout(timer)
  timer = window.setTimeout(() => element.classList.remove('visible'), isError ? 7000 : 3000)
}

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))
