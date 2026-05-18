// lib/workspacesCache.ts
// Tiny in-memory cache for GET /workspaces.
//
// Every authenticated page renders the sidebar, which needs the full
// workspace list. Without caching, navigating between pages refires the
// same request — and the response is one of the slowest because it joins
// member + project counts. We dedupe inflight calls and cache the result
// for `TTL_MS`. Mutations (create/update/delete) call `invalidateWorkspaces`
// or `setWorkspaces` to keep the cache fresh.
//
// `readWorkspacesSync` returns the cache synchronously (or null) — the
// Sidebar uses it for instant first-render. `subscribeWorkspaces` lets the
// Sidebar update when other pages mutate the workspace list.

import api from './api'
import type { Workspace } from '@/types'

const TTL_MS = 30_000

type Listener = (ws: Workspace[]) => void

let cache: { data: Workspace[]; expires: number } | null = null
let inflight: Promise<Workspace[]> | null = null
const listeners = new Set<Listener>()

function notify(ws: Workspace[]) {
  listeners.forEach((l) => l(ws))
}

export function readWorkspacesSync(): Workspace[] | null {
  return cache && cache.expires > Date.now() ? cache.data : null
}

export async function fetchWorkspaces(force = false): Promise<Workspace[]> {
  if (!force && cache && cache.expires > Date.now()) return cache.data
  if (inflight) return inflight

  inflight = api.get('/workspaces')
    .then((r) => {
      cache = { data: r.data.workspaces, expires: Date.now() + TTL_MS }
      notify(cache.data)
      return cache.data
    })
    .finally(() => { inflight = null })

  return inflight
}

export function setWorkspaces(workspaces: Workspace[]) {
  cache = { data: workspaces, expires: Date.now() + TTL_MS }
  notify(workspaces)
}

export function invalidateWorkspaces() {
  cache = null
  // Fire a background refetch so subscribed UI (Sidebar) updates promptly.
  if (listeners.size > 0) fetchWorkspaces().catch(() => {})
}

export function subscribeWorkspaces(listener: Listener): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
