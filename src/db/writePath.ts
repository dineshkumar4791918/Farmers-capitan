// Shared pieces of the per-table write modules (backlog item 11, "one write path per table").
//
// Every database write from a screen goes through a function in src/db/: animals.ts,
// batches.ts, breedings.ts, expenses.ts, farm.ts, feedItems.ts, pens.ts, purchases.ts and
// logs.ts. Each module owns the validation and the duplicate / in-use rules of its table and
// returns a typed result instead of throwing, so the screens can map a refusal to the message
// they already show. writePath.test.ts enforces the rule by scanning src/pages and
// src/components for direct table writes.

import type { FarmDB, TableName } from './db'

/** A save that went through, with the id of the row written. */
export type Saved = { ok: true; id: string }
/** A save or delete the module refused, with a reason the screen maps to its own message. */
export type Refused<R extends string> = { ok: false; reason: R }
export type SaveResult<R extends string> = Saved | Refused<R>
export type DeleteResult<R extends string> = { ok: true } | Refused<R | 'missing'>

export interface SaveOptions {
  /** Update this row instead of adding a new one. */
  replaceId?: string
}

/** Strip the fields the hooks and the sync engine own, so callers cannot pass them in. */
export type Input<T> = Omit<T, 'id' | 'updatedAt' | 'deletedAt' | 'createdBy'>

const inFlight = new Map<string, Promise<unknown>>()

/**
 * Runs `fn` unless an identical write (same key) is still running, in which case that one's
 * promise is returned. Two taps of the same Save button that land before the first write
 * finishes therefore create one row. Keys are prefixed per module, so modules never collide.
 */
export function singleFlight<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const running = inFlight.get(key) as Promise<T> | undefined
  if (running) return running
  const p = fn().finally(() => {
    inFlight.delete(key)
  })
  inFlight.set(key, p)
  return p
}

/** A single-flight key from a module name, the row being replaced (or 'new') and the identifying values. */
export function keyOf(module: string, replaceId: string | undefined, parts: unknown[]): string {
  return `${module}|${replaceId ?? 'new'}|${parts.map((p) => (p === undefined ? '' : String(p))).join('|')}`
}

/** Soft delete on the given database: the row stays, marked deleted, so the deletion syncs (same as db.ts softDelete). */
export async function markDeleted(db: FarmDB, table: TableName, id: string): Promise<void> {
  await db.table(table).update(id, { deletedAt: new Date().toISOString() })
}

/** Live (not soft-deleted) rows. */
export const live = <T extends { deletedAt?: string }>(rows: T[]): T[] => rows.filter((r) => !r.deletedAt)

/** Case-insensitive, whitespace-trimmed name comparison for the uniqueness rules. */
export const sameName = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase()
