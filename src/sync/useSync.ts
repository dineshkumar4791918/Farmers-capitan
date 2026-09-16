import { useEffect, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import type { CloudState } from '../hooks/useCloud'
import { getEngine } from './index'
import type { SyncStatus } from './engine'

const EVERY_MS = 5 * 60_000
const QUIET_MS = 20_000

/** The engine's status for the UI (idle / syncing / ok / offline / error / privilege). */
export function useSyncStatus(): SyncStatus {
  const engine = getEngine()
  return useSyncExternalStore((fn) => engine.subscribe(fn), () => engine.status, () => engine.status)
}

/** The farm this phone is linked to, when the signed-in account is the one it was linked with. */
export function useLinkedFarm(userId: string | undefined) {
  const rows = useLiveQuery(() => db.syncState.toArray(), [])
  return rows?.find((r) => !!r.userId && r.userId === userId)
}

/**
 * Runs the sync in the background: at start when online and signed in with a linked farm,
 * every 5 minutes while the app is open, 20 s after the last local write, and when the phone
 * comes back online. One line in App.tsx.
 */
export function useSyncScheduler(cloud: CloudState): void {
  const userId = cloud.configured ? cloud.session?.user.id : undefined
  const linked = useLinkedFarm(userId)
  const farmId = linked?.farmId
  useEffect(() => {
    if (!farmId) return
    const engine = getEngine()
    const run = () => { if (navigator.onLine) engine.sync(farmId).catch(() => { /* status carries the error */ }) }
    run()
    const every = window.setInterval(run, EVERY_MS)
    let quiet: number | undefined
    const unsubscribe = db.onWrite(() => { window.clearTimeout(quiet); quiet = window.setTimeout(run, QUIET_MS) })
    window.addEventListener('online', run)
    return () => { window.clearInterval(every); window.clearTimeout(quiet); unsubscribe(); window.removeEventListener('online', run) }
  }, [farmId])
}
