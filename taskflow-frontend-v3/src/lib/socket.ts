// lib/socket.ts — Socket.IO client factories.

import { io, type Socket } from 'socket.io-client'

// Backend listens on the same host as the REST API but at the server root —
// strip the trailing `/api` segment that `NEXT_PUBLIC_API_URL` carries.
const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api'
const SERVER_URL = API_URL.replace(/\/api\/?$/, '')

const COMMON_OPTS = {
  transports: ['websocket', 'polling'] as ('websocket' | 'polling')[],
  reconnectionAttempts: 5,
  reconnectionDelay: 500,
}

export function connectWhiteboard(token: string): Socket {
  return io(`${SERVER_URL}/whiteboard`, { auth: { token }, ...COMMON_OPTS })
}

// Realtime kanban: receives task:created / task:updated / task:deleted events
// for the joined project. Pair with the `X-Socket-Id` axios header so the
// sender is excluded from their own broadcast.
export function connectProject(token: string): Socket {
  return io(`${SERVER_URL}/project`, { auth: { token }, ...COMMON_OPTS })
}
