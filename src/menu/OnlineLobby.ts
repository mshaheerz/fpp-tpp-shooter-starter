import { clamp } from '../common/math'
import { MAPS, PLAYABLE_MAPS } from '../maps'
import {
  DEFAULT_ROOM_SETTINGS, NAME_LENGTH, ROOM_SIZE,
  type OnlineMode, type Refusal, type RoomPlayer, type RoomSettings, type RoomState, type Side,
} from '../net/room'
import type { RoomClient } from '../net/RoomClient'
import type { ConditionsChoice } from '../weather/conditions'
import { el, focusEntry, stepper } from './dom'

const NAME_KEY = 'fppandtpp:name'
const CODE_LENGTH = 5
const LIMITS = { teamSize: [1, 8], rounds: [1, 9], opponents: [0, 40] } as const
const OPPONENTS_STEP = 5
const MODE_NAMES: Record<OnlineMode, string> = { tdm: 'Team deathmatch', battleground: 'Battleground' }
const REFUSALS: Record<Refusal, string> = {
  'no-room': 'There is no room with that code.',
  full: 'That room is full.',
  playing: 'They are in the middle of a match. Try again when it is over.',
  busy: 'There are too many rooms right now. Try again later.',
}

export interface OnlineLobbyOptions {
  conditions: Array<{ id: ConditionsChoice; name: string }>
  getSoldier: () => string
  /** Show the place to join from, or the room. */
  open: (screen: 'online' | 'room') => void
  showMap: (mapId: string) => void
  onStart: (room: RoomState) => void
  /** Shows the player's guns and opens the page to change them. */
  gunsRow: HTMLElement
}

const loadName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}

/** The menu's screens for playing online: making or joining a room, and the room itself. */
export class OnlineLobby {
  readonly joinScreen: HTMLElement
  readonly roomScreen: HTMLElement
  private readonly name = textField('Your name', NAME_LENGTH)
  private readonly code = textField('Room code', CODE_LENGTH)
  private readonly joinNotice = el('p', 'online-notice')
  private readonly roomNotice = el('p', 'online-notice')
  private readonly roomCode = el('strong', 'room-code')
  private readonly players = el('div', 'room-players')
  private readonly settings: Array<{ row: HTMLElement; mode?: OnlineMode }>
  private readonly start: HTMLButtonElement
  private readonly waiting = el('p', 'room-waiting')
  private readonly link = el('input', 'room-link')

  constructor(private connection: RoomClient, private options: OnlineLobbyOptions) {
    this.name.input.value = loadName()
    this.name.input.autocomplete = 'off'
    this.code.input.autocomplete = 'off'
    this.code.input.spellcheck = false
    this.code.input.classList.add('is-code')
    this.code.input.addEventListener('keydown', ({ code }) => { if (code === 'Enter') this.join() })
    for (const notice of [this.joinNotice, this.roomNotice]) notice.setAttribute('role', 'status')

    const action = (label: string, onClick: () => void) => {
      const button = el('button', 'action-button', label)
      button.type = 'button'
      button.dataset.nav = ''
      button.addEventListener('click', onClick)
      return button
    }
    this.joinScreen = el(
      'section', 'menu-screen join-screen',
      el('div', 'options', this.name.row),
      el(
        'div', 'join-ways',
        el('section', 'card', el('h2', 'card-title', 'Make a room'), el('p', '', 'You choose the map and the mode, and get a link to send to your friends.'), action('Make a room', () => this.create())),
        el('section', 'card', el('h2', 'card-title', 'Join a friend'), el('p', '', 'Type the code of their room.'), this.code.row, action('Join room', () => this.join())),
      ),
      this.joinNotice,
    )

    this.link.readOnly = true
    this.link.tabIndex = -1
    this.link.setAttribute('aria-label', 'Link to this room')
    this.link.addEventListener('focus', () => this.link.select())
    const copy = el('button', 'room-button', 'Copy link')
    copy.type = 'button'
    copy.dataset.nav = ''
    copy.addEventListener('click', () => void this.copyLink(copy))

    this.settings = this.buildSettings()
    const leave = action('Leave room', () => this.leave())
    leave.classList.add('is-quiet')
    this.start = action('Start', () => this.connection.send({ t: 'start' }))
    this.start.classList.add('start-button')
    this.roomScreen = el(
      'section', 'menu-screen room-screen',
      el('div', 'room-head', el('h2', 'screen-title', 'Room ', this.roomCode), el('div', 'room-invite', this.link, copy)),
      el(
        'div', 'room-columns',
        this.players,
        el('div', 'options', ...this.settings.map(({ row }) => row), options.gunsRow),
      ),
      this.roomNotice,
      el('nav', 'room-actions', this.start, this.waiting, leave),
    )

    connection.onRoom = (room) => this.showRoom(room)
    connection.onStart = (room) => {
      this.say('')
      options.onStart(room)
    }
    connection.onRefused = (reason) => {
      options.open('online')
      this.say(REFUSALS[reason])
    }
  }

  /** Fill in the code from a link. */
  invite(code: string) {
    this.code.input.value = code.toUpperCase().slice(0, CODE_LENGTH)
    this.options.open('online')
    if (!this.name.input.value) focusEntry(this.name.input)
  }

  /** Explain what just happened, on both screens. */
  say(text: string) {
    this.joinNotice.textContent = this.roomNotice.textContent = text
  }

  private get playerName(): string {
    const name = this.name.input.value.trim()
    try {
      localStorage.setItem(NAME_KEY, name)
    } catch {
      // Private windows may refuse; the name then lasts until the page is closed.
    }
    return name
  }

  private create() {
    this.say('Making a room')
    void this.connection.create(this.playerName, this.options.getSoldier())
  }

  private join() {
    const code = this.code.input.value.trim().toUpperCase()
    if (code.length !== CODE_LENGTH) {
      this.say(`Type the ${CODE_LENGTH} letters of the room code.`)
      this.code.input.focus()
      return
    }
    this.say('Joining')
    void this.connection.join(code, this.playerName, this.options.getSoldier())
  }

  private leave() {
    this.connection.leave()
    this.say('')
    this.options.open('online')
  }

  private async copyLink(button: HTMLElement) {
    try {
      await navigator.clipboard.writeText(this.link.value)
    } catch {
      // Only secure pages may use the clipboard directly.
      this.link.select()
      document.execCommand('copy')
    }
    button.textContent = 'Copied'
    setTimeout(() => { button.textContent = 'Copy link' }, 1500)
  }

  // ── The room ──────────────────────────────────────────────────────────────

  private showRoom(room: RoomState) {
    const { connection, options } = this
    const isNew = this.roomCode.textContent !== room.code || !this.roomScreen.isConnected || this.roomScreen.classList.contains('hidden')
    this.roomCode.textContent = room.code
    this.link.value = `${location.origin}${location.pathname}?join=${room.code}`
    this.showPlayers(room)
    const { isHost } = connection
    for (const { row, mode } of this.settings) {
      row.classList.toggle('hidden', mode !== undefined && mode !== room.settings.mode)
      row.inert = !isHost
      row.dispatchEvent(new Event('refresh'))
    }
    // In a battleground they are found.
    options.gunsRow.classList.toggle('hidden', room.settings.mode !== 'tdm')
    this.start.classList.toggle('hidden', !isHost)
    this.waiting.classList.toggle('hidden', isHost)
    this.waiting.textContent = `Waiting for ${room.players.find(({ id }) => id === room.hostId)?.name ?? 'the host'} to start`
    options.showMap(room.settings.mapId)
    if (isNew && !room.playing) {
      const isLocal = /^(localhost|127\.|\[::1\])/.test(location.hostname)
      this.say(isLocal ? 'This link only works on this computer.' : '')
      options.open('room')
    }
  }

  private showPlayers(room: RoomState) {
    const { you } = this.connection
    const line = ({ id, name }: RoomPlayer) =>
      el('li', id === you ? 'is-you' : '', name, ...(id === room.hostId ? [el('small', '', 'Host')] : []))
    const list = (title: string, players: RoomPlayer[], className = '') =>
      el('div', `room-team ${className}`, el('h3', 'step-title', title), el('ul', '', ...players.map(line)))
    const hadFocus = this.players.contains(document.activeElement)
    if (room.settings.mode === 'battleground') {
      this.players.replaceChildren(list(`Players ${room.players.length}/${ROOM_SIZE}`, room.players))
      return
    }
    const mine = room.players.find(({ id }) => id === you)?.side
    const side = (which: Side) => room.players.filter((player) => player.side === which)
    const change = el('button', 'room-button', 'Change team')
    change.type = 'button'
    change.dataset.nav = ''
    change.addEventListener('click', () => this.connection.send({ t: 'me', side: mine === 'blue' ? 'red' : 'blue' }))
    this.players.replaceChildren(list('Blue team', side('blue'), 'is-blue'), list('Red team', side('red'), 'is-red'), change)
    if (hadFocus) change.focus()
  }

  private get now(): RoomSettings {
    return this.connection.room?.settings ?? DEFAULT_ROOM_SETTINGS
  }

  private buildSettings(): Array<{ row: HTMLElement; mode?: OnlineMode }> {
    const change = (settings: Partial<RoomSettings>) => this.connection.change(settings)
    const cycle = <T>(values: T[], now: T, direction: number) => values[(values.indexOf(now) + direction + values.length) % values.length]
    const count = (label: string, key: keyof typeof LIMITS, step = 1) => stepper(label, {
      get: () => String(this.now[key]),
      step: (direction) => change({ [key]: clamp(this.now[key] + direction * step, LIMITS[key][0], LIMITS[key][1]) }),
    })
    const mapsFor = (mode: OnlineMode) => PLAYABLE_MAPS.filter(({ modes }) => modes.includes(mode)).map(({ id }) => id)
    const { conditions } = this.options
    return [
      {
        row: stepper('Mode', {
          get: () => MODE_NAMES[this.now.mode],
          step: (direction) => {
            const mode = cycle(Object.keys(MODE_NAMES) as OnlineMode[], this.now.mode, direction)
            const maps = mapsFor(mode)
            change({ mode, mapId: maps.includes(this.now.mapId) ? this.now.mapId : maps[0] })
          },
        }),
      },
      {
        row: stepper('Map', {
          get: () => MAPS.find(({ id }) => id === this.now.mapId)?.name ?? this.now.mapId,
          step: (direction) => change({ mapId: cycle(mapsFor(this.now.mode), this.now.mapId, direction) }),
        }),
      },
      {
        row: stepper('Weather', {
          get: () => conditions.find(({ id }) => id === this.now.conditions)?.name ?? '',
          step: (direction) => change({ conditions: cycle(conditions.map(({ id }) => id), this.now.conditions, direction) }),
        }),
      },
      { mode: 'tdm', row: count('Soldiers per team', 'teamSize') },
      { mode: 'tdm', row: count('Rounds to win', 'rounds') },
      {
        mode: 'battleground',
        row: stepper('Players', {
          get: () => (this.now.squad ? 'One squad' : 'Each alone'),
          step: () => change({ squad: !this.now.squad }),
        }),
      },
      { mode: 'battleground', row: count('Bots', 'opponents', OPPONENTS_STEP) },
    ]
  }
}

function textField(label: string, maxLength: number) {
  const input = el('input', 'text-field')
  input.type = 'text'
  input.maxLength = maxLength
  input.dataset.nav = ''
  return { input, row: el('label', 'option-row', el('span', 'option-label', label), input) }
}
