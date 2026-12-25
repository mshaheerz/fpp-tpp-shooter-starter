import { randomInt } from 'node:crypto'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { WebSocketServer, type WebSocket } from 'ws'
import {
  DEFAULT_ROOM_SETTINGS, NAME_LENGTH, ROOM_SIZE, ROOMS_PATH,
  type FromServer, type RoomPlayer, type RoomSettings, type Side, type ToServer,
} from '../src/net/room'

/** Without letters and digits that look alike. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const CODE_LENGTH = 5
const MAX_ROOMS = 500
const MAX_MESSAGE_BYTES = 128 * 1024
/** Messages per second one player may send, averaged over a few seconds. */
const MAX_RATE = 250
const RATE_WINDOW = 4
/** With this much still waiting to be sent, positions are skipped: newer ones follow. */
const LAGGING_BYTES = 48 * 1024
/** With this much the connection is hopeless. */
const STUCK_BYTES = 8 * 1024 * 1024
const PING_INTERVAL = 10_000

const CONDITIONS = ['day', 'clouds', 'sunset', 'night', 'rain', 'fog', 'rainyNight', 'random']

interface Member extends RoomPlayer {
  socket: WebSocket
}

interface Room {
  code: string
  hostId: number
  playing: boolean
  members: Member[]
  settings: RoomSettings
  nextId: number
}

/**
 * The rooms people meet in. The server knows who is in which room and passes
 * messages on between them; the match itself runs on the host's computer.
 *
 * Attaches to an HTTP server and answers WebSockets at `ROOMS_PATH` only, so it
 * can share a port with the game's files.
 */
export function attachRooms(server: Pick<Server, 'on'>) {
  const rooms = new Map<string, Room>()
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES })

  server.on('upgrade', (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (new URL(request.url ?? '/', 'http://localhost').pathname !== ROOMS_PATH) return
    if (!isOwnPage(request)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, (connection) => serve(connection))
  })

  const alive = new WeakSet<WebSocket>()
  const heartbeat = setInterval(() => {
    for (const socket of sockets.clients) {
      if (!alive.has(socket)) {
        socket.terminate()
        continue
      }
      alive.delete(socket)
      socket.ping()
    }
  }, PING_INTERVAL)
  heartbeat.unref()

  function serve(socket: WebSocket) {
    let room: Room | null = null
    let me: Member | null = null
    let messages = 0
    let windowStart = Date.now()
    alive.add(socket)

    const enter = (into: Room, { name, soldier }: { name: unknown; soldier: unknown }) => {
      const count = (side: Side) => into.members.filter((member) => member.side === side).length
      me = {
        id: into.nextId++, socket,
        name: uniqueName(cleanName(name), into.members),
        soldier: cleanText(soldier, 40),
        side: count('blue') <= count('red') ? 'blue' : 'red',
      }
      room = into
      into.members.push(me)
      if (into.members.length === 1) into.hostId = me.id
      send(socket, { t: 'joined', you: me.id, room: describe(into) })
      announce(into)
    }

    const leave = () => {
      if (!room || !me) return
      const [left, gone] = [room, me]
      room = me = null
      left.members = left.members.filter((member) => member !== gone)
      if (left.members.length === 0) {
        rooms.delete(left.code)
        return
      }
      if (left.hostId === gone.id) {
        left.hostId = left.members[0].id
        // The match ran on their computer.
        if (left.playing) stop(left, 'host-left')
      }
      announce(left)
    }

    const handle = (message: ToServer) => {
      if (message.t === 'create' || message.t === 'join') {
        if (room) leave()
        if (message.t === 'create') {
          if (rooms.size >= MAX_ROOMS) return send(socket, { t: 'refused', reason: 'busy' })
          const code = newCode(rooms)
          const created: Room = { code, hostId: 0, playing: false, members: [], settings: { ...DEFAULT_ROOM_SETTINGS }, nextId: 1 }
          rooms.set(code, created)
          return enter(created, message)
        }
        const found = rooms.get(cleanText(message.code, 10).toUpperCase())
        if (!found) return send(socket, { t: 'refused', reason: 'no-room' })
        if (found.playing) return send(socket, { t: 'refused', reason: 'playing' })
        if (found.members.length >= ROOM_SIZE) return send(socket, { t: 'refused', reason: 'full' })
        return enter(found, message)
      }
      if (!room || !me) return
      const isHost = room.hostId === me.id
      switch (message.t) {
        case 'send': {
          if (!room.playing) return
          const text = JSON.stringify({ t: 'data', from: me.id, data: message.data } satisfies FromServer)
          for (const member of room.members) {
            if (member === me || (message.to !== undefined && member.id !== message.to)) continue
            const waiting = member.socket.bufferedAmount
            if (waiting > STUCK_BYTES) member.socket.terminate()
            else if (!message.lossy || waiting < LAGGING_BYTES) member.socket.send(text)
          }
          return
        }
        case 'me':
          if (room.playing) return
          if (message.name !== undefined) me.name = uniqueName(cleanName(message.name), room.members.filter((other) => other !== me))
          if (message.soldier !== undefined) me.soldier = cleanText(message.soldier, 40)
          if (message.side === 'blue' || message.side === 'red') me.side = message.side
          return announce(room)
        case 'settings':
          if (!isHost || room.playing) return
          room.settings = cleanSettings(message.settings, room.settings)
          return announce(room)
        case 'start':
          if (!isHost || room.playing) return
          room.playing = true
          for (const member of room.members) send(member.socket, { t: 'start', room: describe(room) })
          return
        case 'stop':
          if (!isHost || !room.playing) return
          stop(room, 'over')
          return announce(room)
        case 'leave':
          return leave()
      }
    }

    socket.on('message', (data, isBinary) => {
      const now = Date.now()
      if (now - windowStart > RATE_WINDOW * 1000) {
        windowStart = now
        messages = 0
      }
      if (++messages > MAX_RATE * RATE_WINDOW) return socket.close(1008, 'Too many messages')
      if (isBinary) return
      let message: unknown
      try {
        message = JSON.parse(String(data))
      } catch {
        return
      }
      if (message && typeof message === 'object') handle(message as ToServer)
    })
    socket.on('pong', () => alive.add(socket))
    socket.on('close', leave)
    socket.on('error', () => socket.terminate())
  }

  return {
    get size() {
      return rooms.size
    },
    close() {
      clearInterval(heartbeat)
      for (const socket of sockets.clients) socket.terminate()
      sockets.close()
    },
  }
}

const send = (socket: WebSocket, message: FromServer) => socket.send(JSON.stringify(message))

function announce(room: Room) {
  for (const { socket } of room.members) send(socket, { t: 'room', room: describe(room) })
}

function stop(room: Room, reason: 'over' | 'host-left') {
  room.playing = false
  for (const { socket } of room.members) send(socket, { t: 'stop', reason })
}

const describe = ({ code, hostId, playing, members, settings }: Room) => ({
  code, hostId, playing, settings,
  players: members.map(({ id, name, soldier, side }) => ({ id, name, soldier, side })),
})

/** Browsers say which page opens a socket; other sites have no business here. */
function isOwnPage({ headers }: IncomingMessage): boolean {
  if (!headers.origin) return true
  try {
    return new URL(headers.origin).host === headers.host
  } catch {
    return false
  }
}

function newCode(rooms: Map<string, Room>): string {
  for (;;) {
    const code = Array.from({ length: CODE_LENGTH }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('')
    if (!rooms.has(code)) return code
  }
}

const cleanText = (value: unknown, length: number) =>
  typeof value === 'string' ? value.replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, length) : ''

const cleanName = (value: unknown) => cleanText(value, NAME_LENGTH) || 'Player'

/** Two people called the same couldn't be told apart in the kill feed. */
function uniqueName(name: string, others: Member[]): string {
  const taken = (candidate: string) => others.some((other) => other.name.toLowerCase() === candidate.toLowerCase())
  let result = name
  for (let n = 2; taken(result); n++) result = `${name.slice(0, NAME_LENGTH - 3)} ${n}`
  return result
}

function cleanSettings(wanted: unknown, now: RoomSettings): RoomSettings {
  const next = (wanted && typeof wanted === 'object' ? wanted : {}) as Partial<Record<keyof RoomSettings, unknown>>
  const count = (value: unknown, min: number, max: number, otherwise: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : otherwise
  return {
    mode: next.mode === 'tdm' || next.mode === 'battleground' ? next.mode : now.mode,
    mapId: typeof next.mapId === 'string' && /^[\w-]{1,60}$/.test(next.mapId) ? next.mapId : now.mapId,
    conditions: CONDITIONS.includes(next.conditions as string) ? (next.conditions as RoomSettings['conditions']) : now.conditions,
    teamSize: count(next.teamSize, 1, 8, now.teamSize),
    rounds: count(next.rounds, 1, 9, now.rounds),
    opponents: count(next.opponents, 0, 40, now.opponents),
    squad: typeof next.squad === 'boolean' ? next.squad : now.squad,
  }
}
