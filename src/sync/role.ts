// The role of this phone in its farm, for the UI and for the Dexie write hooks.
//
// Source of truth is the syncState row of the linked farm (written by the engine when a farm
// is uploaded or opened). With no linked farm the phone is its own owner, so a single-phone
// farm behaves exactly as before. useSnapshot() feeds this store from its live query, so the
// role is known before any page renders a snapshot.

import { useSyncExternalStore } from 'react'
import { db } from '../db/db'
import type { Role, SyncState } from '../db/types'

let current: Role = 'owner'
const listeners = new Set<() => void>()

export function roleFromState(rows: SyncState[], farmId: string | undefined): Role {
  const row = rows.find((r) => r.farmId === farmId) ?? rows[0]
  return row?.role ?? 'owner'
}

export function setRole(role: Role): void {
  db.role = role
  if (role === current) return
  current = role
  for (const l of listeners) l()
}

export function getRole(): Role {
  return current
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

/** 'owner' or 'worker'; 'owner' when no cloud farm is linked. */
export function useRole(): Role {
  return useSyncExternalStore(subscribe, getRole, getRole)
}

export function useIsOwner(): boolean {
  return useRole() === 'owner'
}
