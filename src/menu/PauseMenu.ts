import type AudioManager from '../audio/AudioManager'
import { el, enableMenuKeys, menuItem } from './dom'
import { createControlsList, createGraphicsPanel, createSettingsPanel } from './panels'

export interface PauseMenuActions {
  resume: () => void
  restart: () => void
  quit: () => void
}

/** Shown over the game when the mouse is released with Escape. Online, the game goes on behind it. */
export class PauseMenu {
  private readonly root: HTMLElement
  private readonly title = el('h2', 'screen-title', 'Paused')
  private readonly restart: HTMLElement
  private readonly quit: HTMLElement

  constructor(audio: AudioManager, actions: PauseMenuActions) {
    this.root = document.getElementById('pause-menu')!
    this.restart = menuItem('Restart', actions.restart)
    this.quit = menuItem('Quit to menu', actions.quit)
    this.root.append(
      this.title,
      el(
        'div',
        'pause-columns',
        el(
          'nav',
          'menu-list',
          menuItem('Resume', actions.resume),
          this.restart,
          this.quit,
        ),
        el('div', 'pause-side', createSettingsPanel(), createGraphicsPanel(), createControlsList()),
      ),
    )
    enableMenuKeys(this.root, audio)
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open(isOnline = false) {
    this.title.textContent = isOnline ? 'The match goes on' : 'Paused'
    this.restart.classList.toggle('hidden', isOnline)
    this.quit.firstElementChild!.textContent = isOnline ? 'Leave match' : 'Quit to menu'
    this.root.classList.remove('hidden')
    this.root.querySelector<HTMLElement>('.menu-item')?.focus()
  }

  close() {
    this.root.classList.add('hidden')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
}
