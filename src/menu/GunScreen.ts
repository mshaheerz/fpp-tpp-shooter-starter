import type AudioManager from '../audio/AudioManager'
import { isTouch } from '../common/device'
import { closeButton, el, enableMenuKeys, focusEntry } from './dom'
import { createGunPicker } from './GunPicker'

export interface GunScreenDeps {
  audio: AudioManager
  /** A gun was picked. */
  onPick: () => void
  /** Close it and go on playing. */
  onClose: () => void
}

/** Picking other guns during a match, over the game, which goes on behind it. */
export class GunScreen {
  private readonly root = document.getElementById('gun-screen')!
  private readonly when = el('p')

  constructor({ audio, onPick, onClose }: GunScreenDeps) {
    this.root.append(
      el('h2', 'screen-title', 'Your guns'),
      this.when,
      createGunPicker(onPick),
      el('p', 'bag-hint', el('kbd', '', 'B'), ' closes this.'),
    )
    if (isTouch) this.root.append(closeButton(onClose))
    enableMenuKeys(this.root, audio, onClose)
    // Before the game hears of it, which would open it again.
    window.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyB' || !this.isOpen()) return
      event.preventDefault()
      event.stopPropagation()
      if (!event.repeat) onClose()
    }, true)
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open() {
    this.root.classList.remove('hidden')
    focusEntry(this.root.querySelector<HTMLElement>('[aria-pressed="true"]'))
  }

  close() {
    this.root.classList.add('hidden')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }

  /** Say when the player gets the guns. */
  explain(when: string) {
    if (this.when.textContent !== when) this.when.textContent = when
  }
}
