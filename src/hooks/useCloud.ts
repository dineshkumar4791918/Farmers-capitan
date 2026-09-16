import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { Snapshot } from '../calc/snapshot'
import { autoBackupEnabled, isCloudConfigured } from '../cloud/config'
import { rememberSeen, seenUpdatedAt, uploadFarm } from '../cloud/sync'
import { exportBackup, markBackedUp } from '../db/backup'

const LAST_KEY = 'fc:cloudLastUpload'
const CONFLICT_KEY = 'fc:cloudConflict'

export function lastCloudUpload(): string | null { try { return localStorage.getItem(LAST_KEY) } catch { return null } }
export function cloudConflict(): boolean { try { return localStorage.getItem(CONFLICT_KEY) === '1' } catch { return false } }
function setConflict(on: boolean) { try { on ? localStorage.setItem(CONFLICT_KEY, '1') : localStorage.removeItem(CONFLICT_KEY) } catch { /* ignore */ } }

export type CloudState = { configured: false } | { configured: true; session: Session | null; ready: boolean }

/** Tracks the sign-in session for the cloud backup feature. */
export function useCloudSession(): CloudState {
  const configured = isCloudConfigured()
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!configured) return
    let alive = true
    let unsub: (() => void) | undefined
    void import('../cloud/supabase').then(async (m) => {
      const s = await m.currentSession()
      if (!alive) return
      setSession(s); setReady(true)
      const { data } = m.supabase().auth.onAuthStateChange((_e, s2) => { if (alive) setSession(s2) })
      unsub = () => data.subscription.unsubscribe()
    })
    return () => { alive = false; unsub?.() }
  }, [configured])
  if (!configured) return { configured: false }
  return { configured: true, session, ready }
}

export type UploadOutcome = 'uploaded' | 'conflict' | 'offline' | 'error'

/** One upload of the whole farm. Returns the outcome; conflict is remembered until resolved. */
export async function uploadNow(s: Snapshot, force = false): Promise<UploadOutcome> {
  if (!navigator.onLine) return 'offline'
  try {
    const { supabaseCloudApi } = await import('../cloud/supabase')
    const data = await exportBackup()
    const r = await uploadFarm(supabaseCloudApi, s.farm.id, s.farm.name, data, { force, seen: seenUpdatedAt(s.farm.id) })
    if (r.status === 'conflict') { setConflict(true); return 'conflict' }
    rememberSeen(s.farm.id, r.updatedAt)
    setConflict(false)
    markBackedUp()
    try { localStorage.setItem(LAST_KEY, new Date().toISOString()) } catch { /* ignore */ }
    return 'uploaded'
  } catch {
    return 'error'
  }
}

/** Debounced automatic upload after data changes, when signed in, online and enabled. */
export function useAutoCloudBackup(s: Snapshot | null | undefined, cloud: CloudState): void {
  const timer = useRef<number | undefined>(undefined)
  const first = useRef(true)
  const signedIn = cloud.configured && !!cloud.session
  const run = useCallback(() => { if (s) void uploadNow(s) }, [s])
  useEffect(() => {
    if (!s || !signedIn || !autoBackupEnabled() || cloudConflict()) return
    if (first.current) { first.current = false; return } // skip the initial load
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(run, 20_000)
    return () => window.clearTimeout(timer.current)
  }, [s, signedIn, run])
  useEffect(() => {
    const onOnline = () => { if (s && signedIn && autoBackupEnabled() && !cloudConflict()) run() }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [s, signedIn, run])
}
