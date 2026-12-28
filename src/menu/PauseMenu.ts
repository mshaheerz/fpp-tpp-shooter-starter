import type AudioManager from '../audio/AudioManager'
import { MAKER } from './about'
import { el, enableMenuKeys, focusEntry, menuItem } from './dom'
import { createSettings } from './panels'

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
  private readonly settings = el('section', 'pause-settings hidden', createSettings())
  private readonly settingsItem = menuItem('Settings', () => this.showSettings(this.settings.classList.contains('hidden')))

  constructor(audio: AudioManager, actions: PauseMenuActions) {
    this.root = document.getElementById('pause-menu')!
    this.restart = menuItem('Restart', actions.restart)
    this.quit = menuItem('Quit to menu', actions.quit)
    this.root.append(
      el('div', 'pause-main', this.title, el('nav', 'menu-list', menuItem('Resume', actions.resume), this.settingsItem, this.restart, this.quit), el('p', 'maker-line', `Ravok, made by ${MAKER}`)),
      this.settings,
    )
    enableMenuKeys(this.root, audio)
    document.addEventListener('keydown', ({ code }) => {
      if (code !== 'Escape' || !this.isOpen() || this.settings.classList.contains('hidden')) return
      audio.play('uiBack')
      this.showSettings(false)
    })
  }

  private showSettings(shown: boolean) {
    this.settings.classList.toggle('hidden', !shown)
    this.settingsItem.setAttribute('aria-expanded', String(shown))
    focusEntry(shown ? this.settings.querySelector<HTMLElement>('[aria-pressed="true"]') : this.settingsItem)
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  open(isOnline = false) {
    this.title.textContent = isOnline ? 'The match goes on' : 'Paused'
    this.restart.classList.toggle('hidden', isOnline)
    this.quit.firstElementChild!.textContent = isOnline ? 'Leave match' : 'Quit to menu'
    this.root.classList.remove('hidden')
    this.showSettings(false)
    focusEntry(this.root.querySelector<HTMLElement>('.menu-item'))
  }

  close() {
    this.root.classList.add('hidden')
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
}
