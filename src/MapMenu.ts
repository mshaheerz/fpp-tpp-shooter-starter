import type AudioManager from './audio/AudioManager'
import { PLAYABLE_MAPS, type MapMeta } from './maps'
import { clamp } from './common/math'
import type { GameMode, SessionConfig } from './modes/session'
import { CONDITIONS, type ConditionsChoice } from './weather/conditions'
import { CharacterPreview } from './menu/CharacterPreview'
import { el, enableMenuKeys, menuItem, stepper } from './menu/dom'
import { createGunPicker, createGunsRow } from './menu/GunPicker'
import { OnlineLobby } from './menu/OnlineLobby'
import type { RoomClient } from './net/RoomClient'
import { createControlsList, createGraphicsPanel, createSettingsPanel } from './menu/panels'
import {
  getCharacterOptions,
  loadStoredCharacterSelection,
  normalizeCharacterSelection,
  saveStoredCharacterSelection,
  type CharacterRole,
  type CharacterSelection,
} from './character/characterRegistry'

/** What the menu resolves with when the user starts a game. */
export interface MenuSelection {
  mapId: string
  characters: CharacterSelection
  session: SessionConfig
}

type Screen = 'home' | 'play' | 'online' | 'room' | 'guns' | 'soldiers' | 'settings'

const MODES: Array<{ id: GameMode; name: string; summary: string }> = [
  { id: 'roam', name: 'Free roam', summary: 'Fight the map\'s guards. You come back after dying.' },
  { id: 'tdm', name: 'Team deathmatch', summary: 'You against a squad of bots. One life per round.' },
  { id: 'battleground', name: 'Battleground', summary: 'Find weapons and be the last one alive.' },
  { id: 'training', name: 'Training', summary: 'Try every gun on targets. Nobody shoots back.' },
]
/** Leaves out modes whose maps are all drafts. */
const OFFERED_MODES = MODES.filter(({ id }) => PLAYABLE_MAPS.some(({ modes }) => modes.includes(id)))
const MAX_BOTS = 12
const CONDITIONS_CHOICES: Array<{ id: ConditionsChoice; name: string }> = [...CONDITIONS, { id: 'random', name: 'Random' }]
const OPPONENTS = { min: 5, max: 40, step: 5 }
const MAX_ROUNDS = 9

const mapPicture = (id: string) => `./assets/maps/previews/${id}.webp`

/**
 * The main menu. The selected map fills the background, with the player's
 * soldier in front of it. `show()` resolves once the user starts a game.
 */
export class MapMenu {
  private readonly root: HTMLElement
  private readonly backdrop = el('div', 'menu-backdrop')
  private readonly screens: Record<Screen, HTMLElement>
  private readonly preview = new CharacterPreview()
  private resolver: ((selection: MenuSelection) => void) | null = null

  private screen: Screen = 'home'
  /** Where the guns page was opened, to go back there. */
  private gunsFrom: Screen = 'home'
  private characters = loadStoredCharacterSelection()
  private mode: GameMode = 'roam'
  private map: MapMeta = PLAYABLE_MAPS[0]
  private bots = 4
  private opponents = 20
  private conditions: ConditionsChoice = 'day'
  private rounds = 2

  readonly lobby: OnlineLobby
  /** The menu shows this map: it was selected, or picked for the room. */
  onShowMap?: (id: string) => void
  shownMap = ''

  constructor(audio: AudioManager, connection: RoomClient) {
    this.root = document.getElementById('map-menu')!
    const canvas = el('canvas', 'menu-soldier')
    this.root.append(this.backdrop, canvas)
    this.preview.mount(canvas)
    window.addEventListener('resize', () => this.preview.resize())

    this.lobby = new OnlineLobby(connection, {
      conditions: CONDITIONS_CHOICES,
      getSoldier: () => this.characters.playerId,
      open: (screen) => {
        // News from the room must not close the guns page.
        const isPicking = screen === 'room' && this.screen === 'guns' && this.gunsFrom === 'room'
        if (this.isOpen() && !isPicking) this.goTo(screen)
      },
      gunsRow: createGunsRow(() => this.goTo('guns')),
      back: () => this.goTo('home'),
      showMap: (id) => { if (this.isOpen()) this.showBackdrop(id) },
      onStart: ({ settings }) => this.close({ mapId: settings.mapId, characters: this.characters, session: { mode: 'online' } }),
    })
    this.screens = {
      home: this.buildHome(),
      play: this.buildPlay(),
      online: this.lobby.joinScreen,
      room: this.lobby.roomScreen,
      guns: this.subScreen('Your guns', createGunPicker()),
      soldiers: this.buildSoldiers(),
      settings: this.buildSettings(),
    }
    this.root.append(...Object.values(this.screens))
    this.root.append(
      el(
        'footer',
        'menu-hints',
        el('span', '', el('kbd', '', '↑'), el('kbd', '', '↓'), ' Move'),
        el('span', '', el('kbd', '', 'Enter'), ' Select'),
        el('span', 'hint-back', el('kbd', '', 'Esc'), ' Back'),
      ),
    )
    // A room is only left on purpose.
    enableMenuKeys(this.root, audio, () => { if (this.screen !== 'room') this.goBack() })
    this.selectMap(this.map)
  }

  /** Show the menu and resolve with the selection. Exits pointer lock. */
  show(screen: 'home' | 'online' | 'room' = 'home'): Promise<MenuSelection> {
    if (document.pointerLockElement) document.exitPointerLock()
    this.root.classList.remove('hidden')
    this.goTo(screen)
    this.preview.setCharacter(this.characters.playerId)
    this.preview.resize()
    this.preview.start()
    return new Promise((resolve) => {
      this.resolver = resolve
    })
  }

  isOpen(): boolean {
    return !this.root.classList.contains('hidden')
  }

  // ── Screens ───────────────────────────────────────────────────────────────

  private goTo(screen: Screen) {
    const previous = this.screen
    if (screen === 'guns') this.gunsFrom = previous
    this.screen = screen
    this.root.dataset.screen = screen
    if (screen !== 'room' && screen !== 'guns') this.showBackdrop(this.map.id)
    for (const [name, element] of Object.entries(this.screens)) {
      element.classList.toggle('hidden', name !== screen)
    }
    // Going back returns to the entry that was opened.
    const opened = this.screens[screen].querySelector<HTMLElement>(`[data-opens="${previous}"]`)
    const target = opened ?? this.screens[screen].querySelector<HTMLElement>('[data-nav]')
    target?.focus({ preventScroll: true })
  }

  private goBack() {
    this.goTo(this.screen === 'guns' ? this.gunsFrom : 'home')
  }

  private buildHome(): HTMLElement {
    const open = (label: string, screen: Screen) => {
      const item = menuItem(label, () => this.goTo(screen))
      item.dataset.opens = screen
      return item
    }
    return el(
      'section',
      'menu-screen',
      el('h1', 'game-title', 'FPP TPP'),
      el('nav', 'menu-list', open('Play', 'play'), open('Play online', 'online'), open('Guns', 'guns'), open('Soldiers', 'soldiers'), open('Settings', 'settings')),
    )
  }

  private buildPlay(): HTMLElement {
    const guns = createGunsRow(() => this.goTo('guns'))
    const options: Record<GameMode, HTMLElement[]> = {
      roam: [guns],
      training: [],
      tdm: [
        this.countStepper('Enemies', MAX_BOTS, () => this.bots, (count) => { this.bots = count }),
        this.countStepper('Rounds to win', MAX_ROUNDS, () => this.rounds, (count) => { this.rounds = count }),
        guns,
      ],
      battleground: [
        stepper('Opponents', {
          get: () => String(this.opponents),
          step: (direction) => {
            this.opponents = clamp(this.opponents + direction * OPPONENTS.step, OPPONENTS.min, OPPONENTS.max)
          },
        }),
      ],
    }
    const conditions = stepper('Weather', {
      get: () => CONDITIONS_CHOICES.find(({ id }) => id === this.conditions)!.name,
      step: (direction) => {
        const index = CONDITIONS_CHOICES.findIndex(({ id }) => id === this.conditions)
        this.conditions = CONDITIONS_CHOICES[(index + direction + CONDITIONS_CHOICES.length) % CONDITIONS_CHOICES.length].id
      },
    })
    const optionList = el('div', 'options match-options')
    const maps = el('div', 'map-strip')
    const modes = OFFERED_MODES.map(({ id, name, summary }) => {
      const button = el('button', 'mode-button', el('strong', '', name), el('span', '', summary))
      button.type = 'button'
      button.dataset.nav = ''
      button.addEventListener('click', () => selectMode(id))
      return { id, button }
    })
    const selectMode = (mode: GameMode) => {
      this.mode = mode
      for (const { id, button } of modes) button.setAttribute('aria-pressed', String(id === mode))
      optionList.replaceChildren(conditions, ...options[mode])
      this.showMapsFor(mode, maps)
    }

    const start = menuItem('Start', () => this.start())
    start.classList.add('start-button')

    for (const map of PLAYABLE_MAPS) {
      const picture = el('img')
      picture.src = mapPicture(map.id)
      picture.alt = ''
      // Maps made in the Studio have no picture.
      picture.addEventListener('error', () => picture.remove())
      const tile = el('button', 'map-tile', picture, el('span', '', map.name))
      tile.type = 'button'
      tile.dataset.nav = ''
      tile.dataset.map = map.id
      tile.addEventListener('click', () => this.selectMap(map))
      maps.append(tile)
    }
    selectMode(this.mode)

    return el(
      'section',
      'menu-screen play-screen',
      el(
        'div',
        'play-setup',
        el('h3', 'step-title', 'Choose a mode'),
        el('div', 'mode-list', ...modes.map(({ button }) => button)),
        optionList,
        start,
      ),
      el('div', 'map-title', el('h2', 'screen-title'), el('p')),
      el('div', 'map-picker', el('h3', 'step-title', 'Choose a map'), maps),
    )
  }

  private buildSoldiers(): HTMLElement {
    const picker = (label: string, role: CharacterRole, key: 'playerId' | 'enemyId') => {
      const options = getCharacterOptions(role)
      return stepper(label, {
        get: () => options.find(({ id }) => id === this.characters[key])?.label ?? '',
        step: (direction) => {
          const index = options.findIndex(({ id }) => id === this.characters[key])
          const { id } = options[(index + direction + options.length) % options.length]
          this.characters = normalizeCharacterSelection({ ...this.characters, [key]: id })
          saveStoredCharacterSelection(this.characters)
          // Show whichever soldier was just changed.
          this.preview.setCharacter(id)
        },
      })
    }
    return this.subScreen(
      'Soldiers',
      el('div', 'options', picker('You', 'player', 'playerId'), picker('Enemies', 'enemy', 'enemyId')),
    )
  }

  private buildSettings(): HTMLElement {
    return this.subScreen('Settings', createSettingsPanel(), createGraphicsPanel(), createControlsList())
  }

  private subScreen(title: string, ...content: HTMLElement[]): HTMLElement {
    const back = menuItem('Back', () => {
      this.preview.setCharacter(this.characters.playerId)
      this.goBack()
    })
    back.classList.add('is-small')
    return el('section', 'menu-screen', el('h2', 'screen-title', title), ...content, back)
  }

  private countStepper(label: string, max: number, get: () => number, set: (count: number) => void): HTMLElement {
    return stepper(label, {
      get: () => String(get()),
      step: (direction) => set(clamp(get() + direction, 1, max)),
    })
  }

  // ── Selection ─────────────────────────────────────────────────────────────

  /** Offer only the maps that suit a mode. */
  private showMapsFor(mode: GameMode, maps: HTMLElement) {
    const fitting = PLAYABLE_MAPS.filter(({ modes }) => modes.includes(mode))
    for (const tile of maps.querySelectorAll<HTMLElement>('.map-tile')) {
      tile.classList.toggle('hidden', !fitting.some(({ id }) => id === tile.dataset.map))
    }
    if (!fitting.includes(this.map) && fitting.length > 0) this.selectMap(fitting[0])
  }

  private get session(): SessionConfig {
    const { conditions } = this
    if (this.mode === 'tdm') return { conditions, mode: 'tdm', bots: this.bots, roundsToWin: this.rounds }
    if (this.mode === 'battleground') return { conditions, mode: 'battleground', bots: this.opponents }
    return { conditions, mode: this.mode }
  }

  private showBackdrop(mapId: string) {
    this.shownMap = mapId
    this.onShowMap?.(mapId)
    this.backdrop.style.backgroundImage = `url("${mapPicture(mapId)}")`
  }

  private selectMap(map: MapMeta) {
    this.map = map
    this.showBackdrop(map.id)
    // The play screen picks its first map while it is being built.
    const play = this.screens?.play
    if (!play) return
    for (const tile of play.querySelectorAll<HTMLElement>('.map-tile')) {
      tile.setAttribute('aria-pressed', String(tile.dataset.map === map.id))
    }
    play.querySelector('.map-title h2')!.textContent = map.name
    play.querySelector('.map-title p')!.textContent = map.description
  }

  private start() {
    this.close({ mapId: this.map.id, characters: this.characters, session: this.session })
  }

  private close(selection: MenuSelection) {
    this.root.classList.add('hidden')
    this.preview.stop()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    const resolve = this.resolver
    this.resolver = null
    resolve?.(selection)
  }
}
