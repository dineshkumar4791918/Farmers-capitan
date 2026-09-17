import { db, wipeLocal } from './db'
import { setRole } from '../sync/role'

/**
 * Empties every table, the cloud link (syncState) and the cached role in one go. The live
 * snapshot then becomes null and the app shows Setup. Forgetting the link matters: a stale
 * syncState row would make the next farm set up on this phone sync into the old cloud farm,
 * and a stale worker role would make the write hooks drop that farm's prices.
 */
export async function wipeAllTables(): Promise<void> {
  await wipeLocal(db)
  setRole('owner')
}

/**
 * Removes every localStorage key this app writes. Almost all are prefixed `fc:`; the error
 * buffer of src/lib/errorLog.ts is `fc.errors`, and a single `fc:` prefix walked straight past
 * it, so "Delete all data on this phone" used to leave the redacted crash text behind.
 */
export const PREF_PREFIXES = ['fc:', 'fc.'] as const

export function clearLocalPrefs(prefixes: readonly string[] = PREF_PREFIXES): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && prefixes.some((p) => k.startsWith(p))) keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch {
    /* storage unavailable */
  }
}
