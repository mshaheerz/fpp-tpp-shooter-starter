import type AudioManager from '../audio/AudioManager'
import { el, enableMenuKeys, menuItem } from './dom'
import { createControlsList, createSettingsPanel } from './panels'

export interface PauseMenuActions {
  resume: () => void
  restart: () => void
  quit: () => void
}

/** Shown over the frozen game when the mouse is released with Escape. */
export class PauseMenu {
  private readonly root: HTMLElement

  constructor(audio: AudioManager, actions: PauseMenuActions) {
    this.root = document.getElementById('pause-menu')!
    this.root.append(
      el('h2', 'screen-title', 'Paused'),
      el(
        'div',
        'pause-columns',
        el(
          'nav',
          'menu-list',
          menuItem('Resume', actions.resume),
          menuItem('Restart', actions.restart),
          menuItem('Quit to menu', actions.quit),
        ),
        el('div', 'pause-side', createSettingsPanel(), createControlsList()),
      ),
    )
    enableMenuKeys(this.root, audio)
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open() {
    this.root.classList.remove('hidden')
    this.root.querySelector<HTMLElement>('.menu-item')?.focus()
  }

  close() {
    this.root.classList.add('hidden')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
}
