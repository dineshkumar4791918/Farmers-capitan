import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { isCloudConfigured } from '../cloud/config'

export type CloudState = { configured: false } | { configured: true; session: Session | null; ready: boolean }

/** Tracks the sign-in session for cloud sync. The sync itself is scheduled by src/sync/useSync.ts. */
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
      setSession(s)
      setReady(true)
      const { data } = m.supabase().auth.onAuthStateChange((_e, s2) => {
        if (alive) setSession(s2)
      })
      unsub = () => data.subscription.unsubscribe()
    })
    return () => {
      alive = false
      unsub?.()
    }
  }, [configured])
  if (!configured) return { configured: false }
  return { configured: true, session, ready }
}
