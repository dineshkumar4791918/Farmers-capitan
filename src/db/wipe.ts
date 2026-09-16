import { db, TABLE_NAMES } from './db'

/** Empties every table in one transaction. The live snapshot then becomes null and the app shows Setup. */
export async function wipeAllTables(): Promise<void> {
  await db.transaction('rw', TABLE_NAMES.map((n) => db.table(n)), async () => {
    for (const name of TABLE_NAMES) await db.table(name).clear()
  })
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
  } catch { /* storage unavailable */ }
}
