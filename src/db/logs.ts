// Saving, correcting and deleting log entries (backlog item 6).
//
// Every log type has one save function used by its form and by the edit sheet: a new row when
// `replaceId` is absent, an update of that row otherwise. The functions are single-flight per
// input, so two taps of the same Save button that land before the first write finishes create
// one row. Duplicate detection and the worker edit permission live here too, so they can be
// unit tested without a browser.

import type { FarmDB, TableName } from './db'
import { newId } from './db'
import type { BatchCountEvent, FeedLog, HealthLog, OutputLog, PenMove, Role, SyncState, WeightLog } from './types'
import type { Snapshot } from '../calc/snapshot'
import { addDays } from '../calc/dates'
import { omit } from '../lib/omit'

export type LogKind = 'feed' | 'weight' | 'output' | 'health' | 'batchEvent' | 'penMove'

export type LogEntry =
  | { kind: 'feed'; row: FeedLog }
  | { kind: 'weight'; row: WeightLog }
  | { kind: 'output'; row: OutputLog }
  | { kind: 'health'; row: HealthLog }
  | { kind: 'batchEvent'; row: BatchCountEvent }
  | { kind: 'penMove'; row: PenMove }

export const LOG_TABLE: Record<LogKind, TableName> = {
  feed: 'feedLogs',
  weight: 'weightLogs',
  output: 'outputLogs',
  health: 'healthLogs',
  batchEvent: 'batchEvents',
  penMove: 'penMoves',
}

type SyncMeta = { updatedAt?: string; createdBy?: string }

// --- permissions and sync marks ---------------------------------------------

/**
 * Whether this phone's user may edit the row. Owners edit anything. A worker edits only what
 * they created: `createdBy` is their user id, or undefined (created on this phone and not yet
 * echoed back by the server, or created before the farm was linked).
 */
export function canEditLog(row: SyncMeta, role: Role, userId: string | undefined): boolean {
  if (role === 'owner') return true
  return !row.createdBy || row.createdBy === userId
}

/**
 * Whether this phone's user may delete the row. The server refuses every delete from a worker
 * (docs/SYNC_DESIGN.md), so a worker can only delete a row the server has never seen
 * (no createdBy yet); anything else must be deleted by the owner.
 */
export function canDeleteLog(row: SyncMeta, role: Role, userId: string | undefined): boolean {
  if (role === 'owner') return true
  return canEditLog(row, role, userId) && !row.createdBy
}

/** A row is pending when it was written after the last push (phone clock, see engine.ts). */
export function isPending(row: SyncMeta, state: Pick<SyncState, 'lastPushedAt'> | null | undefined): boolean {
  if (!state) return false
  if (!row.updatedAt) return true
  return !state.lastPushedAt || row.updatedAt > state.lastPushedAt
}

// --- what was logged today ----------------------------------------------------

/** Every entry dated `date` (non-deleted rows of the snapshot), newest write first. */
export function entriesOn(s: Snapshot, date: string): LogEntry[] {
  const out: LogEntry[] = []
  for (const row of s.feedLogs) if (row.date === date) out.push({ kind: 'feed', row })
  for (const row of s.weightLogs) if (row.date === date) out.push({ kind: 'weight', row })
  for (const row of s.outputLogs) if (row.date === date) out.push({ kind: 'output', row })
  for (const row of s.healthLogs) if (row.date === date) out.push({ kind: 'health', row })
  for (const row of s.batchEvents) if (row.date === date) out.push({ kind: 'batchEvent', row })
  for (const row of s.penMoves) if (row.date === date) out.push({ kind: 'penMove', row })
  return out.sort(
    (a, b) => (b.row.updatedAt ?? '').localeCompare(a.row.updatedAt ?? '') || b.row.id.localeCompare(a.row.id),
  )
}

export type DayKind = 'today' | 'yesterday' | 'other'

/** Which chip of the Today tab's date row a day belongs to (backlog item 7). */
export function dayKind(date: string, today: string): DayKind {
  if (date === today) return 'today'
  if (date === addDays(today, -1)) return 'yesterday'
  return 'other'
}

/** A day typed into the date input: a valid ISO date no later than today, else today. */
export function pickDay(input: string, today: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(input) && input <= today ? input : today
}

/** The entry for a row id of the given kind, from the snapshot. */
export function entryOf(s: Snapshot, kind: LogKind, id: string): LogEntry | undefined {
  switch (kind) {
    case 'feed': {
      const row = s.feedLogs.find((r) => r.id === id)
      return row && { kind, row }
    }
    case 'weight': {
      const row = s.weightLogs.find((r) => r.id === id)
      return row && { kind, row }
    }
    case 'output': {
      const row = s.outputLogs.find((r) => r.id === id)
      return row && { kind, row }
    }
    case 'health': {
      const row = s.healthLogs.find((r) => r.id === id)
      return row && { kind, row }
    }
    case 'batchEvent': {
      const row = s.batchEvents.find((r) => r.id === id)
      return row && { kind, row }
    }
    case 'penMove': {
      const row = s.penMoves.find((r) => r.id === id)
      return row && { kind, row }
    }
  }
}

// --- duplicate detection ------------------------------------------------------

const live = <T extends { deletedAt?: string }>(rows: T[]) => rows.filter((r) => !r.deletedAt)

/** An existing feed log for the same target, session and date (ignoring `excludeId`). */
export function findDuplicateFeed(
  logs: FeedLog[],
  input: Pick<FeedLog, 'targetType' | 'targetId' | 'date' | 'session'>,
  excludeId?: string,
): FeedLog | undefined {
  return live(logs).find(
    (l) =>
      l.id !== excludeId &&
      l.targetType === input.targetType &&
      l.targetId === input.targetId &&
      l.date === input.date &&
      l.session === input.session,
  )
}

/** An existing output log for the same target, type, session and date. */
export function findDuplicateOutput(
  logs: OutputLog[],
  input: Pick<OutputLog, 'targetType' | 'targetId' | 'date' | 'type' | 'session'>,
  excludeId?: string,
): OutputLog | undefined {
  return live(logs).find(
    (l) =>
      l.id !== excludeId &&
      l.targetType === input.targetType &&
      l.targetId === input.targetId &&
      l.date === input.date &&
      l.type === input.type &&
      (l.session ?? '') === (input.session ?? ''),
  )
}

/** An existing weight log for the same target and date. */
export function findDuplicateWeight(
  logs: WeightLog[],
  input: Pick<WeightLog, 'targetType' | 'targetId' | 'date'>,
  excludeId?: string,
): WeightLog | undefined {
  return live(logs).find(
    (l) =>
      l.id !== excludeId && l.targetType === input.targetType && l.targetId === input.targetId && l.date === input.date,
  )
}

// --- saving -------------------------------------------------------------------

export interface SaveOptions {
  /** Update this row instead of adding a new one (edit, or "Replace" on the duplicate prompt). */
  replaceId?: string
}

const inFlight = new Map<string, Promise<string>>()

/** Runs `fn` unless an identical save (same key) is still running, in which case that one's result is shared. */
function singleFlight(key: string, fn: () => Promise<string>): Promise<string> {
  const running = inFlight.get(key)
  if (running) return running
  const p = fn().finally(() => {
    inFlight.delete(key)
  })
  inFlight.set(key, p)
  return p
}

export type LogInput<T> = Omit<T, 'id' | 'updatedAt' | 'deletedAt' | 'createdBy'>
type Input<T> = LogInput<T>

async function upsert<T extends { id: string }>(
  table: { add(row: T): Promise<unknown>; update(id: string, changes: Partial<T>): Promise<unknown> },
  input: Input<T>,
  opts: SaveOptions,
): Promise<string> {
  if (opts.replaceId) {
    const changes = omit(input as Input<T> & { farmId: string }, 'farmId')
    await table.update(opts.replaceId, changes as unknown as Partial<T>)
    return opts.replaceId
  }
  const id = newId()
  await table.add({ id, ...input } as unknown as T)
  return id
}

const keyOf = (kind: LogKind, parts: unknown[], opts: SaveOptions) =>
  `${kind}|${parts.join('|')}|${opts.replaceId ?? 'new'}`

/** Feed log: `costAtLog` is what the caller computed (owner) or undefined (worker; the hook drops it anyway). */
export function saveFeedLog(db: FarmDB, input: Input<FeedLog>, opts: SaveOptions = {}): Promise<string> {
  return singleFlight(
    keyOf('feed', [input.targetType, input.targetId, input.date, input.session, input.feedItemId, input.qty], opts),
    () => upsert<FeedLog>(db.feedLogs, input, opts),
  )
}

export function saveWeightLog(db: FarmDB, input: Input<WeightLog>, opts: SaveOptions = {}): Promise<string> {
  return singleFlight(keyOf('weight', [input.targetType, input.targetId, input.date, input.weightKg], opts), () =>
    upsert<WeightLog>(db.weightLogs, input, opts),
  )
}

export function saveOutputLog(db: FarmDB, input: Input<OutputLog>, opts: SaveOptions = {}): Promise<string> {
  return singleFlight(
    keyOf('output', [input.targetType, input.targetId, input.date, input.type, input.session, input.qty], opts),
    () => upsert<OutputLog>(db.outputLogs, input, opts),
  )
}

export function saveHealthLog(db: FarmDB, input: Input<HealthLog>, opts: SaveOptions = {}): Promise<string> {
  return singleFlight(
    keyOf('health', [input.targetType, input.targetId, input.date, input.type, input.name], opts),
    () => upsert<HealthLog>(db.healthLogs, input, opts),
  )
}

export function saveBatchEvent(db: FarmDB, input: Input<BatchCountEvent>, opts: SaveOptions = {}): Promise<string> {
  return singleFlight(keyOf('batchEvent', [input.batchId, input.date, input.type, input.count], opts), () =>
    upsert<BatchCountEvent>(db.batchEvents, input, opts),
  )
}

/**
 * Pen move. Also sets the target's current pen when the move is (or becomes) its latest one,
 * so the animal list and pen occupancy follow the correction. `moves` are the target's live
 * pen moves as known to the caller (the snapshot).
 */
export function savePenMove(
  db: FarmDB,
  input: Input<PenMove>,
  moves: PenMove[],
  opts: SaveOptions = {},
): Promise<string> {
  return singleFlight(keyOf('penMove', [input.targetType, input.targetId, input.date, input.penId], opts), () =>
    db.transaction('rw', db.animals, db.batches, db.penMoves, async () => {
      const id = await upsert<PenMove>(db.penMoves, input, opts)
      const others = moves.filter(
        (m) => m.id !== id && !m.deletedAt && m.targetType === input.targetType && m.targetId === input.targetId,
      )
      const isLatest = others.every((m) => m.date <= input.date)
      if (isLatest) await setTargetPen(db, input.targetType, input.targetId, input.penId)
      return id
    }),
  )
}

async function setTargetPen(
  db: FarmDB,
  targetType: 'animal' | 'batch',
  targetId: string,
  penId: string | undefined,
): Promise<void> {
  if (targetType === 'animal') await db.animals.update(targetId, { penId })
  else await db.batches.update(targetId, { penId })
}

/** Soft-deletes the entry. Deleting the latest pen move puts the target back in the previous pen. */
export async function deleteLog(db: FarmDB, entry: LogEntry, s?: Snapshot): Promise<void> {
  if (entry.kind === 'penMove' && s) {
    const m = entry.row
    const others = s.penMoves.filter((x) => x.id !== m.id && x.targetType === m.targetType && x.targetId === m.targetId)
    const isLatest = others.every((x) => x.date <= m.date)
    await db.transaction('rw', db.animals, db.batches, db.penMoves, async () => {
      await db.penMoves.update(m.id, { deletedAt: new Date().toISOString() })
      if (isLatest) {
        const prev = others.sort((a, b) => b.date.localeCompare(a.date))[0]
        await setTargetPen(db, m.targetType, m.targetId, prev ? prev.penId : m.fromPenId)
      }
    })
    return
  }
  // Same as db.ts softDelete, on the given database.
  await db.table(LOG_TABLE[entry.kind]).update(entry.row.id, { deletedAt: new Date().toISOString() })
}
