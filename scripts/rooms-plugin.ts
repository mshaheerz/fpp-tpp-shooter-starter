import type { Server } from 'node:http'
import type { Plugin } from 'vite'
import { attachRooms } from '../server/rooms'

/** Lets `npm run dev` host online rooms too, on the same address as the game. */
export function roomsPlugin(): Plugin {
  const attach = (server: unknown) => {
    if (!server) return
    const http = server as Server
    const rooms = attachRooms(http)
    http.on('close', () => rooms.close())
  }
  return {
    name: 'rooms',
    configureServer: ({ httpServer }) => attach(httpServer),
    configurePreviewServer: ({ httpServer }) => attach(httpServer),
  }
}
