import { db, TABLE_NAMES } from './db'
import { setRole } from '../sync/role'
import { BackupFileSchema, check, type Check } from './schema'

export interface BackupFile {
  app: 'farmers-captain'
  version: 1
  exportedAt: string
  /** App version that wrote the file (item 10). Restore ignores it. */
  appVersion?: string
  tables: Record<string, unknown[]>
}

/** A file refused by importBackup: `path` names the offending value (`tables.animals[3].entryDate`), `reason` says what is wrong with it. */
export class BackupError extends Error {
  constructor(
    readonly reason: string,
    readonly path: string,
  ) {
    super(`bad-backup: ${path ? path + ': ' : ''}${reason}`)
    this.name = 'BackupError'
  }
}

/** The rows of a backup file that passed the check: unknown keys stripped, every table present (missing ones empty). */
export type CheckedBackup = Record<(typeof TABLE_NAMES)[number], object[]>

/**
 * Checks a parsed file against the backup schema (src/db/schema.ts) before anything is written:
 * the envelope, then every row of every table. Unknown keys (a field this app version does not
 * know) are stripped; a wrong type, a bad date, an empty id or a missing table object is refused
 * with the path of the first bad value.
 */
export function checkBackup(file: unknown): Check<CheckedBackup> {
  const r = check(BackupFileSchema, file)
  if (!r.ok) return r
  const tables = {} as CheckedBackup
  for (const name of TABLE_NAMES) tables[name] = r.value.tables[name] ?? []
  return { ok: true, value: tables }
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
  return {
    app: 'farmers-captain',
    version: 1,
    exportedAt: new Date().toISOString(),
    appVersion: __APP_VERSION__,
    tables,
  }
}

/**
 * Replaces everything on this phone with the file. The phone is unlinked from the cloud
 * (syncState cleared) and is its own owner again, so the file's rows are stored as they are
 * (the worker hooks would otherwise drop the prices in the file); the restored rows are
 * re-stamped as local changes, so linking the farm again uploads them in full.
 */
export async function importBackup(file: BackupFile | unknown): Promise<void> {
  // The whole file is checked first; a bad file throws BackupError and nothing is written.
  const checked = checkBackup(file)
  if (!checked.ok) throw new BackupError(checked.reason, checked.path)
  setRole('owner')
  await db.transaction('rw', [...TABLE_NAMES.map((n) => db.table(n)), db.syncState], async () => {
    await db.syncState.clear()
    for (const name of TABLE_NAMES) {
      await db.table(name).clear()
      const rows = checked.value[name]
      if (rows.length) await db.table(name).bulkAdd(rows as never[])
    }
  })
}

export function markBackedUp(): void {
  try {
    localStorage.setItem(LAST_BACKUP_KEY, new Date().toISOString())
  } catch {
    /* ignore */
  }
}

export function lastBackupAt(): Date | null {
  try {
    const v = localStorage.getItem(LAST_BACKUP_KEY)
    return v ? new Date(v) : null
  } catch {
    return null
  }
}

export function backupOverdue(days = 7): boolean {
  const last = lastBackupAt()
  if (!last) return true
  return Date.now() - last.getTime() > days * 86400_000
}
