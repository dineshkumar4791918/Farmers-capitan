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

/** Removes every localStorage key this app writes (all are prefixed `fc:`). */
export function clearLocalPrefs(prefix = 'fc:'): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(prefix)) keys.push(k)
    }
    for (const k of keys) localStorage.removeItem(k)
  } catch {
    /* storage unavailable */
  }
}
