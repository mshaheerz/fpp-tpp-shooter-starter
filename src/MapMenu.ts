import type AudioManager from './audio/AudioManager'
import { PLAYABLE_MAPS, type MapMeta } from './maps'
import { isTouch } from './common/device'
import { clamp } from './common/math'
import type { GameMode, SessionConfig } from './modes/session'
import { CONDITIONS, type ConditionsChoice } from './weather/conditions'
import { CharacterPreview } from './menu/CharacterPreview'
import { createAbout, MAKER } from './menu/about'
import { el, enableMenuKeys, focusEntry, menuItem, stepper } from './menu/dom'
import { createGunPicker, createGunsRow } from './menu/GunPicker'
import { OnlineLobby } from './menu/OnlineLobby'
import { HAS_ONLINE } from './net/hasOnline'
import type { RoomClient } from './net/RoomClient'
import { mapPicture, MODES } from './menu/modes'
import { createSettings } from './menu/panels'
import { fillScreen } from './ui/phoneScreen'
import { watchPickedGuns } from './weapon/loadout'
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

type Screen = 'home' | 'play' | 'online' | 'room' | 'loadout' | 'settings' | 'about'

/** The pages one can go to from anywhere in the menu, with what the home page says about them. */
const ALL_PAGES: Array<{ screen: Screen; name: string; summary: string }> = [
  { screen: 'play', name: 'Play', summary: 'On your own, against bots' },
  { screen: 'online', name: 'Play online', summary: 'With friends, in a room' },
  { screen: 'loadout', name: 'Loadout', summary: 'Your guns and soldiers' },
  { screen: 'settings', name: 'Settings', summary: 'Graphics, sound, game and controls' },
  { screen: 'about', name: 'About', summary: '' },
]
const PAGES = ALL_PAGES.filter(({ screen }) => HAS_ONLINE || screen !== 'online')
/** Pages with the soldier on them. */
const WITH_SOLDIER: Screen[] = ['home', 'loadout']

/** Leaves out modes whose maps are all drafts. */
const OFFERED_MODES = MODES.filter(({ id }) => PLAYABLE_MAPS.some(({ modes }) => modes.includes(id)))
const MAX_BOTS = 12
const CONDITIONS_CHOICES: Array<{ id: ConditionsChoice; name: string }> = [...CONDITIONS, { id: 'random', name: 'Random' }]
const OPPONENTS = { min: 5, max: 40, step: 5 }
const MAX_ROUNDS = 9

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
  /** Where the loadout was opened, to go back there. */
  private loadoutFrom: Screen = 'home'
  private readonly tabs = el('nav', 'menu-tabs')
  private characters = loadStoredCharacterSelection()
  private mode: GameMode = 'roam'
  private map: MapMeta = PLAYABLE_MAPS[0]
  private bots = 4
  /** Fewer on a phone, which is slower. */
  private opponents = isTouch ? 10 : 20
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
        // News from the room must not close the loadout.
        const isPicking = screen === 'room' && this.screen === 'loadout' && this.loadoutFrom === 'room'
        if (this.isOpen() && !isPicking) this.goTo(screen)
      },
      gunsRow: createGunsRow(() => this.goTo('loadout')),
      showMap: (id) => { if (this.isOpen()) this.showBackdrop(id) },
      onStart: ({ settings }) => this.close({ mapId: settings.mapId, characters: this.characters, session: { mode: 'online' } }),
    })
    this.screens = {
      home: this.buildHome(),
      play: this.buildPlay(),
      online: this.lobby.joinScreen,
      room: this.lobby.roomScreen,
      loadout: this.buildLoadout(),
      settings: el('section', 'menu-screen settings-screen', createSettings()),
      about: createAbout(),
    }
    this.buildTabs()
    this.root.append(this.tabs, ...Object.values(this.screens))
    const back = el('button', 'hint-back', el('kbd', '', 'Esc'), ' Back')
    back.type = 'button'
    back.addEventListener('click', () => this.goBack())
    this.root.append(
      el(
        'footer',
        'menu-hints',
        el('span', '', el('kbd', '', '↑'), el('kbd', '', '↓'), ' Move'),
        el('span', '', el('kbd', '', 'Enter'), ' Select'),
        el('span', 'hint-tabs', el('kbd', '', 'Q'), el('kbd', '', 'E'), ' Change page'),
        back,
      ),
    )
    // A room is only left on purpose.
    enableMenuKeys(this.root, audio, () => { if (this.screen !== 'room') this.goBack() })
    document.addEventListener('keydown', (event) => {
      if (event.code !== 'KeyQ' && event.code !== 'KeyE') return
      if (!this.isOpen() || !this.hasTabs || event.target instanceof HTMLInputElement && event.target.type === 'text') return
      const index = PAGES.findIndex(({ screen }) => screen === this.screen)
      this.goTo(PAGES[(index + (event.code === 'KeyE' ? 1 : -1) + PAGES.length) % PAGES.length].screen)
    })
    watchPickedGuns(([first]) => this.preview.setGun(first))
    this.selectMap(this.map)
  }

  /** Show the menu and resolve with the selection. Exits pointer lock. */
  show(screen: 'home' | 'online' | 'room' = 'home'): Promise<MenuSelection> {
    if (document.pointerLockElement) document.exitPointerLock()
    this.root.classList.remove('hidden')
    this.preview.setCharacter(this.characters.playerId)
    this.goTo(screen)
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
    if (screen === 'loadout' && previous !== 'loadout') this.loadoutFrom = previous
    this.screen = screen
    this.root.dataset.screen = screen
    const isInRoom = screen === 'room' || (screen === 'loadout' && this.loadoutFrom === 'room')
    if (!isInRoom) this.showBackdrop(this.map.id)
    for (const [name, element] of Object.entries(this.screens)) {
      element.classList.toggle('hidden', name !== screen)
    }
    this.root.classList.toggle('has-tabs', this.hasTabs)
    for (const tab of this.tabs.children as Iterable<HTMLElement>) {
      if (tab.dataset.page === screen) tab.setAttribute('aria-current', 'page')
      else tab.removeAttribute('aria-current')
    }
    if (WITH_SOLDIER.includes(screen)) this.preview.start()
    else this.preview.stop()
    // Going back returns to the entry that was opened.
    const entries = this.screens[screen]
    const target = entries.querySelector<HTMLElement>(`[data-opens="${previous}"]`)
      ?? entries.querySelector<HTMLElement>('[data-first]') ?? entries.querySelector<HTMLElement>('[data-nav]')
    focusEntry(target)
  }

  /** Not at home, which lists the pages itself, nor in a room, which is only left on purpose. */
  private get hasTabs(): boolean {
    return this.screen !== 'home' && this.screen !== 'room' && !(this.screen === 'loadout' && this.loadoutFrom === 'room')
  }

  private goBack() {
    // Changing pages leads home, but whoever came for other guns goes on where they were.
    const returns = this.screen === 'loadout' && (this.loadoutFrom === 'room' || this.loadoutFrom === 'play')
    this.goTo(returns ? this.loadoutFrom : 'home')
  }

  private buildTabs() {
    const home = el('button', 'menu-brand', 'Ravok')
    home.addEventListener('click', () => this.goTo('home'))
    const tabs = PAGES.map(({ screen, name }) => {
      const tab = el('button', 'menu-tab', name)
      tab.dataset.page = screen
      tab.addEventListener('click', () => this.goTo(screen))
      return tab
    })
    for (const button of [home, ...tabs]) {
      button.type = 'button'
      button.dataset.nav = ''
    }
    this.tabs.append(home, ...tabs)
  }

  private buildHome(): HTMLElement {
    const maker = el('button', 'maker-line', `Made by ${MAKER}`, el('span', '', 'About'))
    maker.type = 'button'
    maker.dataset.nav = ''
    maker.dataset.opens = 'about'
    maker.addEventListener('click', () => this.goTo('about'))
    return el(
      'section',
      'menu-screen home-screen',
      el('h1', 'game-title', 'Ravok'),
      el('nav', 'menu-list', ...PAGES.filter(({ screen }) => screen !== 'about').map(({ screen, name, summary }) => {
        const item = menuItem(name, () => this.goTo(screen), summary)
        item.dataset.opens = screen
        return item
      })),
      maker,
    )
  }

  private buildPlay(): HTMLElement {
    const guns = createGunsRow(() => this.goTo('loadout'))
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

    const start = el('button', 'action-button start-button', 'Start')
    start.type = 'button'
    start.dataset.nav = ''
    start.dataset.first = ''
    start.addEventListener('click', () => this.start())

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
      el('section', 'mode-picker', el('h2', 'step-title', 'Mode'), el('div', 'mode-list', ...modes.map(({ button }) => button))),
      el('section', 'map-picker', el('h2', 'step-title', 'Map'), maps),
      el('section', 'card match-card', el('h2', 'card-title map-name'), el('p', 'map-about'), optionList, start),
    )
  }

  private buildLoadout(): HTMLElement {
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
    const own = picker('Your soldier', 'player', 'playerId')
    own.addEventListener('focus', () => this.preview.setCharacter(this.characters.playerId))
    const enemies = picker('Enemy soldiers', 'enemy', 'enemyId')
    enemies.addEventListener('focus', () => this.preview.setCharacter(this.characters.enemyId))
    enemies.addEventListener('blur', () => this.preview.setCharacter(this.characters.playerId))
    return el('section', 'menu-screen loadout-screen', createGunPicker(), el('div', 'options soldier-options', own, enemies))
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
    play.querySelector('.map-name')!.textContent = map.name
    play.querySelector('.map-about')!.textContent = map.description
  }

  private start() {
    void fillScreen()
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
