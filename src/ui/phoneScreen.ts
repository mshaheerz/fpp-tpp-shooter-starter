import { isTouch } from '../common/device'

/** The player went back out of full screen, so taps in the menu shouldn't bring it back. */
let wasLeft = false

/**
 * Fill the phone's screen and turn the picture sideways, also if the phone's own rotation is locked.
 * Must follow a tap. Phones that can't do this keep the page as it is.
 */
export async function fillScreen() {
  if (!isTouch) return
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' })
    // Only some browsers have it, which the types don't say.
    await (screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> }).lock?.('landscape')
  } catch {
    // The page asks to turn the phone by hand.
  }
}

/** On a phone, the first tap fills the screen, and a page over everything asks to hold it sideways. */
export function setUpPhoneScreen() {
  if (!isTouch) return
  document.documentElement.classList.add('is-touch')
  document.querySelector('#start-prompt p')!.textContent = 'Tap to start'
  document.addEventListener('fullscreenchange', () => { wasLeft = !document.fullscreenElement })
  document.addEventListener('click', ({ target }) => {
    // The keyboard is about to open.
    if (target instanceof HTMLInputElement || document.fullscreenElement || wasLeft) return
    void fillScreen()
  })
  document.getElementById('turn-phone')!.addEventListener('click', () => void fillScreen())
}
