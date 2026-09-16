import { db, TABLE_NAMES } from './db'
import { setRole } from '../sync/role'

export interface BackupFile {
  app: 'farmers-captain'
  version: 1
  exportedAt: string
  /** App version that wrote the file (item 10). Restore ignores it. */
  appVersion?: string
  tables: Record<string, unknown[]>
}

const LAST_BACKUP_KEY = 'fc:lastBackupAt'

export async function exportBackup(): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {}
  for (const name of TABLE_NAMES) {
    const rows = await db.table(name).toArray()
    // Photos are Blobs; JSON cannot carry them, so they are dropped from backups in phase 1.
    // Soft-deleted rows and the sync fields (updatedAt, deletedAt, createdBy) are kept as they are.
    tables[name] = rows.map((r) => {
      const { photo: _photo, ...rest } = r as { photo?: Blob }
      return rest
    })
  }
  return { app: 'farmers-captain', version: 1, exportedAt: new Date().toISOString(), appVersion: __APP_VERSION__, tables }
}

/**
 * Replaces everything on this phone with the file. The phone is unlinked from the cloud
 * (syncState cleared) and is its own owner again, so the file's rows are stored as they are
 * (the worker hooks would otherwise drop the prices in the file); the restored rows are
 * re-stamped as local changes, so linking the farm again uploads them in full.
 */
export async function importBackup(file: BackupFile): Promise<void> {
  if (file.app !== 'farmers-captain' || !file.tables) throw new Error('bad-backup')
  setRole('owner')
  await db.transaction('rw', [...TABLE_NAMES.map((n) => db.table(n)), db.syncState], async () => {
    await db.syncState.clear()
    for (const name of TABLE_NAMES) {
      await db.table(name).clear()
      const rows = file.tables[name]
      if (Array.isArray(rows) && rows.length) await db.table(name).bulkAdd(rows as never[])
    }
  })
}

export function markBackedUp(): void {
  try { localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString()) } catch { /* ignore */ }
}

export function lastBackupAt(): Date | null {
  try {
    const v = localStorage.getItem(LAST_BACKUP_KEY)
    return v ? new Date(v) : null
  } catch { return null }
}

export function backupOverdue(days = 7): boolean {
  const last = lastBackupAt()
  if (!last) return true
  return Date.now() - last.getTime() > days * 86400_000
}
