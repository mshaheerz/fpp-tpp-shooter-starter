import type { GameMessage } from './messages'
import { ROOMS_PATH, type FromServer, type Refusal, type RoomPlayer, type RoomSettings, type RoomState, type ToServer } from './room'

type Listener = (from: number, message: GameMessage) => void

const CONNECT_TIME = 8000

/** The connection to the room server, and what is known about the room. */
export class RoomClient {
  room: RoomState | null = null
  /** This player's id in the room. */
  you = 0

  onRoom?: (room: RoomState) => void
  onStart?: (room: RoomState) => void
  onStop?: (reason: 'over' | 'host-left') => void
  onRefused?: (reason: Refusal) => void
  /** The connection could not be made or was lost. */
  onLost?: () => void

  private socket: WebSocket | null = null
  private listener: Listener | null = null
  /** Messages that came while this computer was still loading the map. */
  private early: Array<[number, GameMessage]> = []

  constructor() {
    // Browsers may keep a page that was left, and its connection, for a while.
    window.addEventListener('pagehide', () => this.leave())
  }

  get isHost(): boolean {
    return this.room !== null && this.room.hostId === this.you
  }

  get me(): RoomPlayer | undefined {
    return this.room?.players.find(({ id }) => id === this.you)
  }

  async create(name: string, soldier: string) {
    if (await this.connect()) this.send({ t: 'create', name, soldier })
  }

  async join(code: string, name: string, soldier: string) {
    if (await this.connect()) this.send({ t: 'join', code, name, soldier })
  }

  leave() {
    this.send({ t: 'leave' })
    this.close()
  }

  change(settings: Partial<RoomSettings>) {
    this.send({ t: 'settings', settings })
  }

  send(message: ToServer) {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message))
  }

  /** Get the messages of the match, starting with those that came already. */
  listen(listener: Listener | null) {
    this.listener = listener
    const { early } = this
    this.early = []
    if (listener) for (const [from, message] of early) listener(from, message)
  }

  private close() {
    const { socket } = this
    this.socket = null
    this.room = null
    this.early = []
    socket?.close()
  }

  private connect(): Promise<boolean> {
    this.close()
    const socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}${ROOMS_PATH}`)
    this.socket = socket
    socket.addEventListener('message', ({ data }) => {
      if (socket === this.socket) this.receive(JSON.parse(data) as FromServer)
    })
    return new Promise((resolve) => {
      const timer = setTimeout(() => socket.close(), CONNECT_TIME)
      socket.addEventListener('open', () => {
        clearTimeout(timer)
        resolve(socket === this.socket)
      })
      socket.addEventListener('close', () => {
        clearTimeout(timer)
        resolve(false)
        // Unless it was closed from here.
        if (socket !== this.socket) return
        this.close()
        this.onLost?.()
      })
    })
  }

  private receive(message: FromServer) {
    switch (message.t) {
      case 'joined':
        this.you = message.you
        this.room = message.room
        this.onRoom?.(message.room)
        return
      case 'room':
        this.room = message.room
        this.onRoom?.(message.room)
        return
      case 'start':
        this.room = message.room
        this.early = []
        this.onStart?.(message.room)
        return
      case 'stop':
        if (this.room) this.room = { ...this.room, playing: false }
        this.onStop?.(message.reason)
        return
      case 'refused':
        this.close()
        this.onRefused?.(message.reason)
        return
      case 'data': {
        const data = message.data as GameMessage | GameMessage[]
        for (const each of Array.isArray(data) ? data : [data]) {
          if (this.listener) this.listener(message.from, each)
          else this.early.push([message.from, each])
        }
      }
    }
  }
}
