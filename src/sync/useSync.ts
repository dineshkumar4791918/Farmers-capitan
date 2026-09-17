import { useEffect, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { SyncState } from '../db/types'
import type { CloudState } from '../hooks/useCloud'
import { getEngine } from './index'
import type { SyncStatus } from './engine'
import { browserHost, SyncScheduler } from './scheduler'
import { uploadCrashReports } from '../lib/crashReports'

/** The engine's status for the UI (idle / syncing / ok / offline / error / privilege, pendingCount). */
export function useSyncStatus(): SyncStatus {
  const engine = getEngine()
  return useSyncExternalStore(
    (fn) => engine.subscribe(fn),
    () => engine.status,
    () => engine.status,
  )
}

/** The farm this phone is linked to, when the signed-in account is the one it was linked with. */
export function useLinkedFarm(userId: string | undefined) {
  const rows = useLiveQuery(() => db.syncState.toArray(), [])
  return rows?.find((r) => !!r.userId && r.userId === userId)
}

/** The phone's sync row (linked farm, role, user id, cursors), whoever is signed in; null when not linked, undefined while loading. */
export function useSyncState(): SyncState | null | undefined {
  const rows = useLiveQuery(() => db.syncState.toArray(), [])
  if (!rows) return undefined
  return rows.find((r) => !!r.userId) ?? null
}

/**
 * Runs the sync in the background (see scheduler.ts for the triggers and the backoff) while
 * signed in with a linked farm. One line in App.tsx.
 *
 * It also carries the crash reports up, when the farmer turned that on (src/lib/crashReports.ts),
 * after each run that reached the server: whatever a report is worth, it is not worth its own
 * timer, its own retry or a request on a phone that has just been told it is offline.
 */
export function useSyncScheduler(cloud: CloudState): void {
  const userId = cloud.configured ? cloud.session?.user.id : undefined
  const linked = useLinkedFarm(userId)
  const farmId = linked?.farmId
  const lastOkAt = useSyncStatus().at
  useEffect(() => {
    if (!farmId) return
    return new SyncScheduler(getEngine(), farmId, browserHost(db)).start()
  }, [farmId])
  useEffect(() => {
    if (!farmId || !lastOkAt) return
    void uploadCrashReports(getEngine().api, farmId)
  }, [farmId, lastOkAt])
}
