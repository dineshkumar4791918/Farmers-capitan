// Who logged a row (backlog item 6): the farm's member list, cached on the phone, and the
// label a timeline row shows for its `createdBy`.
//
// Only the owner may call list_members, so the store is filled when the owner opens
// More → Cloud (the Members card) or on demand from a timeline when online. Workers never
// call it: they see "you" for their own rows and "owner" for everything else.

import { useSyncExternalStore } from 'react'
import type { Role } from '../db/types'
import { RPC, type FarmMembers } from './contract'
import type { SyncApi } from './engine'

const KEY = 'fc:members'

let names: Record<string, string> = load()
let loadedFor: string | undefined
let fetching: Promise<void> | undefined
const listeners = new Set<() => void>()

function load(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, string>
  } catch {
    return {}
  }
}

/** Remembers the members' emails by user id (owner side). */
export function setMembers(farmId: string, members: FarmMembers['members']): void {
  const next: Record<string, string> = {}
  for (const m of members) if (m.email) next[m.user_id] = m.email
  names = next
  loadedFor = farmId
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* private mode */
  }
  for (const l of listeners) l()
}

export function getMembers(): Record<string, string> {
  return names
}

/** Fetches the member list once per farm when the owner is online; silent when it cannot. */
export function ensureMembers(
  api: SyncApi,
  farmId: string,
  role: Role,
  online = typeof navigator === 'undefined' ? true : navigator.onLine,
): Promise<void> {
  if (role !== 'owner' || loadedFor === farmId || !online) return Promise.resolve()
  if (!fetching) {
    fetching = api
      .rpc<FarmMembers>(RPC.listMembers, { p_farm_id: farmId })
      .then((r) => setMembers(farmId, r.members))
      .catch(() => {
        /* offline or not the owner: keep what we have */
      })
      .finally(() => {
        fetching = undefined
      })
  }
  return fetching
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function useMembers(): Record<string, string> {
  return useSyncExternalStore(subscribe, getMembers, getMembers)
}

export type Author = { kind: 'you' } | { kind: 'owner' } | { kind: 'name'; name: string }

/**
 * Who a row should be attributed to on this phone, or undefined when the farm is not linked
 * (nothing is shown). Own rows (createdBy = this user, or not yet known) are "you"; a worker
 * sees every other row as the owner's; the owner sees the local part of the member's email,
 * or a short id until the member list is known.
 */
export function authorOf(
  createdBy: string | undefined,
  ctx: { userId: string | undefined; role: Role; members: Record<string, string> },
): Author | undefined {
  if (!ctx.userId) return undefined
  if (!createdBy || createdBy === ctx.userId) return { kind: 'you' }
  if (ctx.role === 'worker') return { kind: 'owner' }
  const email = ctx.members[createdBy]
  return { kind: 'name', name: email ? email.split('@')[0] : createdBy.slice(0, 8) }
}

/** Test helper: forgets the cached list. */
export function resetMembers(): void {
  names = {}
  loadedFor = undefined
}
