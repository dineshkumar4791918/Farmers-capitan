// The sync engine: push local changes, pull remote ones, last writer wins per row.
// See docs/SYNC_DESIGN.md ("Client") and the contract in ./contract.ts.
//
// Clocks. The server stamps updated_at with its own clock and decides last-writer-wins
// between the phone's client_updated_at and that stamp. On the phone, "still to be pushed"
// is decided on the phone's clock alone: a row is pending when its updatedAt (stamped by the
// Dexie hooks) is after syncState.lastPushedAt (the phone's clock when the last push was
// collected). Rows applied from a pull get updatedAt = the run's start time, so they are never
// pending and phone/server clock skew cannot hide a local write.
//
// client_updated_at is the row's updatedAt shifted by syncState.clockOffsetMs (server clock
// minus phone clock, measured around every pull), so a phone whose clock lags the server does
// not get every edit refused as 'stale', and a phone running ahead does not beat newer edits
// made on correct clocks. A pull never overwrites a row written after the push was collected:
// that row is still unpushed and the server rules on it in the next run.
//
// Pushes go oldest first in chunks of PUSH_CHUNK_ROWS (one transaction and one request each).
// lastPushedAt moves to the newest stamp of every chunk that landed, so a run that dies on the
// wire resumes with the rest and never sends a row twice; rejections the server returned
// before the failure are kept in memory and reverted by the next run that completes.

import { markRemote, wipeLocal, type FarmDB } from '../db/db'
import { checkRow } from '../db/schema'
import type { Role, SkippedRow, SyncState } from '../db/types'
import {
  INSUFFICIENT_PRIVILEGE,
  PULL_OVERLAP_MS,
  PUSH_CHUNK_ROWS,
  PULL_PAGE_ROWS,
  RPC,
  SYNC_TABLES,
  type PullResult,
  type PushChanges,
  type PushRejection,
  type PushResult,
  type PushRow,
  type SyncTable,
} from './contract'
import { TABLES, toLocal, toRemote, type LocalRow } from './mapping'

/** The RPC surface: supabase.rpc() in the app, an in-memory or PGlite server in tests. */
export interface SyncApi {
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>
}

/**
 * Where photos live in the cloud (src/cloud/photos.ts over Supabase Storage; a Map in tests).
 * Paths are `<farm id>/<animal id>`. `get` answers null for a photo that is not there.
 */
export interface PhotoStore {
  put(path: string, blob: Blob): Promise<void>
  get(path: string): Promise<Blob | null>
  remove(path: string): Promise<void>
}

/** Fields of a local row the cloud never carries and a pulled row must not wipe. */
const LOCAL_ONLY_FIELDS = ['photo', 'photoSynced', 'photoPending'] as const

export type SyncStateName = 'idle' | 'syncing' | 'ok' | 'offline' | 'error' | 'privilege'

export interface SyncStatus {
  state: SyncStateName
  /** Error text for 'error' / 'privilege'. */
  message?: string
  /** ISO time of the last successful run. */
  at?: string
  /** Rows the server refused in the last run (reverted locally). */
  rejected?: PushRejection[]
  /** Local rows not yet pushed (updatedAt after lastPushedAt), refreshed after every local write and every run. */
  pendingCount?: number
}

export class SyncError extends Error {
  constructor(
    readonly kind: Exclude<SyncStateName, 'idle' | 'syncing' | 'ok'>,
    message: string,
  ) {
    super(message)
    this.name = 'SyncError'
  }
}

export interface SyncOutcome {
  pushed: number
  rejected: PushRejection[]
  pulled: number
  /** Pulled rows that failed the row schema and were not stored (the first few are in syncState.lastSkipped). */
  skipped: number
  serverTime: string
  /** Photos uploaded or fetched this run (Deferred: photos in the cloud). */
  photos: number
}

/** How many skipped rows syncState.lastSkipped keeps. */
const KEEP_SKIPPED = 5

interface Options {
  now?: () => Date
  isOnline?: () => boolean
  log?: (message: string, detail?: unknown) => void
  /** Rows per push_changes call (PUSH_CHUNK_ROWS). */
  pushChunkRows?: number
  /** Rows per table per pull_changes page (PULL_PAGE_ROWS). */
  pullPageRows?: number
  /** The cloud's photo store; without one, photos stay on the phone. */
  photos?: PhotoStore
}

const ms = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : -Infinity)
const key = (table: string, id: string | null) => `${table}:${id ?? ''}`

/** A pending local row, ready for push_changes. */
interface Pending {
  table: SyncTable
  row: PushRow
  updatedAt?: string
}

/**
 * Splits stamp-ordered pending rows into chunks of about `size`. Rows that share a stamp are
 * never split across chunks, so the cursor after a chunk (its newest stamp) covers all of them.
 */
function chunksOf(rows: Pending[], size: number): Pending[][] {
  const out: Pending[][] = []
  for (let i = 0; i < rows.length;) {
    let end = Math.min(i + Math.max(1, size), rows.length)
    while (end < rows.length && rows[end].updatedAt !== undefined && rows[end].updatedAt === rows[end - 1].updatedAt)
      end++
    out.push(rows.slice(i, end))
    i = end
  }
  return out
}

const TARGET_TABLES: Readonly<Record<string, SyncTable>> = { animal: 'animals', batch: 'batches', pen: 'pens' }

/** The rows a log names, which the server wants to have before a new log (the SQL reference_missing), as keys. */
function parentsOf({ table, row }: Pending): string[] {
  const id = (column: string) => row[column] as string | null
  if (table === 'product_logs') return [key('products', id('product_id'))]
  if (table === 'batch_events') return [key('batches', id('batch_id'))]
  if (!['feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves'].includes(table)) return []
  const out: string[] = []
  const target = TARGET_TABLES[row.target_type as string]
  if (target) out.push(key(target, id('target_id')))
  if (table === 'feed_logs') out.push(key('feed_items', id('feed_item_id')))
  if (table === 'pen_moves') out.push(key('pens', id('pen_id')))
  return out
}

/** Rejection reasons after which the local change is dropped in favour of the server's row. */
function isRevertReason(reason: string): boolean {
  return (
    reason === 'stale' ||
    reason === 'deleted' ||
    reason === 'not created by caller' ||
    reason === 'workers cannot delete' ||
    reason === 'missing client_updated_at' ||
    isMissingReference(reason)
  )
}

/** A new log against something the farm no longer has (migration 0016): the server never took it, and this phone lets it go. */
function isMissingReference(reason: string): boolean {
  return reason.startsWith('missing reference')
}

export class SyncEngine {
  status: SyncStatus = { state: 'idle' }
  private listeners = new Set<() => void>()
  private running: Promise<SyncOutcome> | undefined
  private readonly now: () => Date
  private readonly isOnline: () => boolean
  private readonly log: (message: string, detail?: unknown) => void
  private readonly chunkRows: number
  private readonly pageRows: number
  private readonly photos: PhotoStore | undefined
  /**
   * Rejections returned by chunks of a run that then failed; reverted and reported by the next
   * run that completes. Mirrored in syncState.carried, so a restart in between forgets nothing.
   */
  private carried = new Map<string, PushRejection>()
  /**
   * Rows sent ahead of the logs that name them, with the stamp they were sent at, until a run
   * completes: the cursor has not passed them, so a run that died would send them again and
   * hear 'stale'. In memory only; after a restart that harmless refusal is what happens.
   */
  private sentAhead = new Map<string, string | undefined>()

  constructor(
    readonly db: FarmDB,
    readonly api: SyncApi,
    opts: Options = {},
  ) {
    this.now = opts.now ?? (() => new Date())
    this.isOnline = opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
    this.log = opts.log ?? ((m, d) => console.warn('[sync]', m, d ?? ''))
    this.chunkRows = opts.pushChunkRows ?? PUSH_CHUNK_ROWS
    this.pageRows = opts.pullPageRows ?? PULL_PAGE_ROWS
    this.photos = opts.photos
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => {
      this.listeners.delete(fn)
    }
  }

  private setStatus(s: SyncStatus): void {
    this.status = s
    for (const l of this.listeners) l()
  }

  /** The linked farm's sync row, if any. */
  async linked(): Promise<SyncState | undefined> {
    return (await this.db.syncState.toArray())[0]
  }

  /** Runs one push + pull for the farm. Concurrent calls share the run in progress. */
  sync(farmId: string): Promise<SyncOutcome> {
    if (this.running) return this.running
    this.running = this.run(farmId).finally(() => {
      this.running = undefined
    })
    return this.running
  }

  private async run(farmId: string): Promise<SyncOutcome> {
    if (!this.isOnline()) {
      this.setStatus({ ...this.status, state: 'offline' })
      throw new SyncError('offline', 'offline')
    }
    this.setStatus({ ...this.status, state: 'syncing' })
    try {
      const state = await this.db.syncState.get(farmId)
      if (!state) throw new SyncError('error', 'farm not linked')
      const runStart = this.now().toISOString()
      // What an earlier run on this phone was refused and never got to revert, restart or not.
      for (const rej of state.carried ?? []) this.carried.set(key(rej.table, rej.id), rej as PushRejection)

      // Push, oldest first in chunks. After each chunk the cursor moves to its newest stamp, so
      // a run that dies on the wire resumes with the rest. Everything stamped up to `pushedUpTo`
      // is in this push; later writes stay pending.
      this.db.dirty = false
      const pending = await this.collectPending(farmId, state)
      let cursor = state.lastPushedAt
      const result: PushResult = { applied: 0, rejected: [] }
      const send = async (sending: Pending[]): Promise<boolean> => {
        if (sending.length === 0) return false
        const changes: PushChanges = {}
        for (const t of SYNC_TABLES) {
          const rows = sending.filter((p) => p.table === t).map((p) => p.row)
          if (rows.length) changes[t] = rows
        }
        const r = await this.api.rpc<PushResult>(RPC.pushChanges, { p_farm_id: farmId, p_changes: changes })
        result.applied += r.applied
        result.rejected.push(...r.rejected)
        let carriedMore = false
        for (const rej of r.rejected)
          if (rej.id && isRevertReason(rej.reason)) {
            this.carried.set(key(rej.table, rej.id), rej)
            carriedMore = true
          }
        return carriedMore
      }
      // The server refuses a new log whose product, pen, animal, batch or feed item it does not
      // have, and the phone then drops the log. An edit gives such a parent a newer stamp than
      // its logs, and inside one push the server goes table by table in an order of its own, so
      // the pending parents of a chunk go in a push before it. The cursor does not move for
      // them. A deleted parent is not sent ahead: that would refuse logs of an earlier chunk.
      const byKey = new Map(pending.map((p) => [key(p.table, p.row.id), p]))
      const isAhead = (p: Pending) => {
        const k = key(p.table, p.row.id)
        return this.sentAhead.has(k) && this.sentAhead.get(k) === p.updatedAt
      }
      for (const chunk of chunksOf(pending, this.chunkRows)) {
        const parents = [...new Set(chunk.flatMap(parentsOf))]
          .map((k) => byKey.get(k))
          .filter((p): p is Pending => !!p && !p.row.deleted_at && !isAhead(p))
        const aheadCarried = await send(parents)
        for (const p of parents) this.sentAhead.set(key(p.table, p.row.id), p.updatedAt)
        if (aheadCarried) await this.db.syncState.update(farmId, { carried: [...this.carried.values()] })
        const carriedMore = await send(chunk.filter((p) => !isAhead(p)))
        // Every pending row stamped up to the chunk's newest stamp has now landed (rows sharing
        // a stamp are never split), so the cursor can move there even if the run dies next. The
        // rejections go with it, so a restart before the run completes still reverts them.
        const newest = chunk[chunk.length - 1].updatedAt
        if (newest) cursor = newest
        if (newest || carriedMore)
          await this.db.syncState.update(farmId, {
            ...(newest ? { lastPushedAt: cursor } : {}),
            ...(carriedMore ? { carried: [...this.carried.values()] } : {}),
          })
      }
      // Nothing stamped before the run started is left to push; rows pulled below get runStart.
      const pushedUpTo = cursor && ms(cursor) > ms(runStart) ? cursor : runStart
      await this.db.syncState.update(farmId, { lastPushedAt: pushedUpTo })
      // Rejections of a run that died mid-push are reverted now and reported once.
      for (const [k, rej] of this.carried)
        if (!result.rejected.some((r) => key(r.table, r.id) === k)) result.rejected.push(rej)
      if (result.rejected.length) this.log(`${result.rejected.length} row(s) rejected by the server`, result.rejected)

      // Pull, with the overlap window; re-applying an unchanged row is harmless. The server's
      // clock is read against the phone's on the way, for the next push's client_updated_at.
      const since = state.lastPulledAt ? new Date(ms(state.lastPulledAt) - PULL_OVERLAP_MS).toISOString() : null
      const before = this.now().getTime()
      const pull = await this.pullAll(farmId, since)
      const clockOffsetMs = ms(pull.server_time) - Math.round((before + this.now().getTime()) / 2)
      const revert = new Set(
        result.rejected.filter((r) => r.id && isRevertReason(r.reason)).map((r) => key(r.table, r.id)),
      )
      const { applied, seen, skipped } = await this.apply(farmId, pull, runStart, pushedUpTo, revert)

      // Rejected rows the incremental pull did not carry: fetch the server's version in full.
      const missing = [...revert].filter((k) => !seen.has(k))
      if (missing.length > 0) {
        const full = await this.pullAll(farmId, null)
        const only = new Set(missing)
        const filtered: PullResult = { server_time: full.server_time, tables: {} }
        for (const t of SYNC_TABLES) filtered.tables[t] = (full.tables[t] ?? []).filter((r) => only.has(key(t, r.id)))
        const again = await this.apply(farmId, filtered, runStart, pushedUpTo, revert)
        const dropped = new Set(
          result.rejected.filter((r) => r.id && isMissingReference(r.reason)).map((r) => key(r.table, r.id)),
        )
        for (const k of missing) if (!again.seen.has(k)) await this.unpend(k, runStart, dropped.has(k))
        skipped.push(...again.skipped)
      }
      this.carried.clear()
      this.sentAhead.clear()
      if (skipped.length) this.log(`${skipped.length} pulled row(s) failed the row schema and were skipped`, skipped)

      await this.db.syncState.update(farmId, {
        lastPulledAt: pull.server_time,
        dirty: this.db.dirty,
        clockOffsetMs,
        lastSkipped: skipped.length ? skipped.slice(0, KEEP_SKIPPED) : undefined,
        carried: undefined,
      })
      // Photos travel outside the rows (Deferred: photos in the cloud): the rows say when each
      // was last changed, and the store holds the bytes. A failure here is logged and never
      // fails the run: the rows are what must land.
      let photos = 0
      try {
        photos = await this.syncPhotos(farmId, state.role)
      } catch (e) {
        this.log('photo sync failed; the rows are in, the photos will follow', e)
      }
      const outcome = {
        pushed: result.applied,
        rejected: result.rejected,
        pulled: applied,
        skipped: skipped.length,
        photos,
        serverTime: pull.server_time,
      }
      const pendingCount = await this.countPending(farmId)
      this.setStatus({
        state: 'ok',
        at: this.now().toISOString(),
        rejected: result.rejected.length ? result.rejected : undefined,
        pendingCount,
      })
      return outcome
    } catch (e) {
      const err = this.classify(e)
      this.setStatus({ ...this.status, state: err.kind, message: err.message })
      throw err
    }
  }

  /**
   * Every animal whose photo this phone owes or is owed. An owner's own change (photoPending)
   * goes up, or the object is removed when the photo was cleared; any phone whose copy is not
   * the row's version (photoSynced ≠ photoAt) fetches it, and a fetch that finds nothing clears
   * the local copy, because the owner cleared it. Returns how many photos moved.
   */
  private async syncPhotos(farmId: string, role: Role): Promise<number> {
    if (!this.photos) return 0
    let moved = 0
    const animals = await this.db.animals.where('farmId').equals(farmId).toArray()
    for (const a of animals) {
      if (a.deletedAt || !a.photoAt) continue
      const path = `${farmId}/${a.id}`
      if (a.photoPending && role === 'owner') {
        if (a.photo) await this.photos.put(path, a.photo)
        else await this.photos.remove(path)
        await this.notePhoto(a.id, { photoSynced: a.photoAt, photoPending: false })
        moved++
      } else if (!a.photoPending && a.photoSynced !== a.photoAt) {
        const blob = await this.photos.get(path)
        await this.notePhoto(a.id, { photo: blob ?? undefined, photoSynced: a.photoAt, photoPending: false })
        moved++
      }
    }
    return moved
  }

  /** Records a photo's arrival or departure without it counting as a local change to push. */
  private async notePhoto(
    id: string,
    mods: { photo?: Blob; photoSynced: string; photoPending: boolean },
  ): Promise<void> {
    await this.db.transaction('rw', this.db.animals, async (tx) => {
      markRemote(tx)
      await this.db.animals.update(id, mods)
    })
  }

  /**
   * The whole pull, page by page (migration 0015): the first page names the tables it cut short
   * and where each continues; every later page asks for those tables only, from there, and
   * only their rows are added. server_time is the first page's, which is safe: a row that
   * changes between pages gets an updated_at after it and is pulled next time.
   */
  private async pullAll(farmId: string, since: string | null): Promise<PullResult> {
    const first = await this.api.rpc<PullResult>(RPC.pullChanges, {
      p_farm_id: farmId,
      p_since: since,
      p_limit: this.pageRows,
      p_cursor: null,
    })
    let next = first.next
    while (next && Object.keys(next).length > 0) {
      const page = await this.api.rpc<PullResult>(RPC.pullChanges, {
        p_farm_id: farmId,
        p_since: since,
        p_limit: this.pageRows,
        p_cursor: next,
      })
      for (const t of Object.keys(next) as SyncTable[]) {
        const rows = page.tables[t]
        if (rows?.length) (first.tables[t] ??= []).push(...rows)
      }
      // Only the tables asked for can continue; the rest of the page is a repeat.
      next = page.next ? Object.fromEntries(Object.entries(page.next).filter(([t]) => t in next!)) : undefined
    }
    delete first.next
    return first
  }

  /** Number of local rows still to be pushed (what the next push would send). 0 when the farm is not linked. */
  async countPending(farmId?: string): Promise<number> {
    const state = farmId ? await this.db.syncState.get(farmId) : await this.linked()
    if (!state) return 0
    const changes = await this.collectChanges(state.farmId, state)
    return Object.values(changes).reduce((n, rows) => n + (rows?.length ?? 0), 0)
  }

  /** Recounts the pending rows and publishes the count in the status (after a local write or a failed run). */
  async refreshPendingCount(): Promise<number> {
    const pendingCount = await this.countPending()
    if (pendingCount !== this.status.pendingCount) this.setStatus({ ...this.status, pendingCount })
    return pendingCount
  }

  /**
   * Rows changed since the last push, oldest stamp first (rows without a stamp come first).
   * client_updated_at is the row's updatedAt moved onto the server's clock by the offset of the
   * last pull (0 before the first pull, when every row is new to the server anyway).
   */
  private async collectPending(farmId: string, state: SyncState): Promise<Pending[]> {
    const since = ms(state.lastPushedAt)
    const role = state.role
    const offset = state.clockOffsetMs ?? 0
    const out: Pending[] = []
    for (const t of SYNC_TABLES) {
      const rows = (await this.db.table(TABLES[t].local).toArray()) as LocalRow[]
      for (const r of rows) {
        if ((t === 'farms' && r.id !== farmId) || (r.updatedAt && ms(r.updatedAt) <= since)) continue
        const remote = toRemote(t, r, role)
        if (!remote) continue
        if (r.updatedAt && offset) remote.client_updated_at = new Date(ms(r.updatedAt) + offset).toISOString()
        out.push({ table: t, row: remote, updatedAt: r.updatedAt })
      }
    }
    const stamp = (p: Pending) => (p.updatedAt ? ms(p.updatedAt) : 0)
    return out.sort((a, b) => stamp(a) - stamp(b))
  }

  /** The pending rows as one push_changes input, table by table in contract order (for the pending count). */
  private async collectChanges(farmId: string, state: SyncState): Promise<PushChanges> {
    const changes: PushChanges = {}
    for (const p of await this.collectPending(farmId, state)) (changes[p.table] ??= []).push(p.row)
    return changes
  }

  /**
   * Applies pulled rows with last-writer-wins. A remote row replaces the local one unless the
   * local row was stamped after `pushedUpTo` (this run's push cursor): that write is still
   * unpushed and is kept as it is (a phone stamp is never compared with the server clock); the
   * server rules on it in the next run. Rows in `force` (rejected pushes) always take the
   * server's version. A row that fails its table's schema (src/db/schema.ts) after mapping is
   * skipped and reported, never stored; one bad row never aborts the run.
   */
  private async apply(
    farmId: string,
    pull: PullResult,
    runStart: string,
    pushedUpToIso: string,
    force: Set<string>,
  ): Promise<{ applied: number; seen: Set<string>; skipped: SkippedRow[] }> {
    const seen = new Set<string>()
    const skipped: SkippedRow[] = []
    let applied = 0
    const tables = SYNC_TABLES.map((t) => this.db.table(TABLES[t].local))
    await this.db.transaction('rw', tables, async (tx) => {
      markRemote(tx)
      const pushedUpTo = ms(pushedUpToIso)
      for (const t of SYNC_TABLES) {
        const rows = pull.tables[t]
        if (!rows || rows.length === 0) continue
        const table = this.db.table(TABLES[t].local)
        const existing = (await table.bulkGet(rows.map((r) => r.id))) as (LocalRow | undefined)[]
        const puts: LocalRow[] = []
        rows.forEach((r, i) => {
          const k = key(t, r.id)
          seen.add(k)
          const local = existing[i]
          if (local && !force.has(k) && !!local.updatedAt && ms(local.updatedAt) > pushedUpTo) return
          const checked = checkRow(TABLES[t].local, toLocal(t, r, farmId, runStart))
          if (!checked.ok) {
            skipped.push({ table: t, id: String(r.id), path: checked.path, reason: checked.reason })
            return
          }
          const value = checked.value as LocalRow
          // The photo and its bookkeeping are this phone's: a pulled row replaces everything else.
          if (local) for (const f of LOCAL_ONLY_FIELDS) if (f in local && !(f in value)) value[f] = local[f]
          puts.push(value)
        })
        if (puts.length) {
          await table.bulkPut(puts)
          applied += puts.length
        }
      }
    })
    return { applied, seen, skipped }
  }

  /**
   * A rejected row the server does not have: stop pushing it (the local change is dropped).
   * With `tombstone`, the row is soft-deleted here too: a log against something the farm no
   * longer has is not worth showing against "?" on this one phone for ever.
   */
  private async unpend(k: string, runStart: string, tombstone = false): Promise<void> {
    const [t, id] = k.split(':') as [SyncTable, string]
    const table = this.db.table(TABLES[t].local)
    await this.db.transaction('rw', table, async (tx) => {
      markRemote(tx)
      await table.update(id, { updatedAt: runStart, ...(tombstone ? { deletedAt: runStart } : {}) })
    })
  }

  private classify(e: unknown): SyncError {
    if (e instanceof SyncError) return e
    const err = e as { message?: string; code?: string; name?: string } | undefined
    const message = String(err?.message ?? e)
    if (err?.code === '42501' || message.includes(INSUFFICIENT_PRIVILEGE)) return new SyncError('privilege', message)
    if (!this.isOnline() || err?.name === 'TypeError' || /fetch|network|Failed to/i.test(message))
      return new SyncError('offline', message)
    return new SyncError('error', message)
  }

  // --- linking -------------------------------------------------------------

  /** Records the farm this phone follows. The first sync then pushes everything (lastPushedAt null) and pulls everything (lastPulledAt null). */
  async link(farmId: string, role: Role, userId: string): Promise<void> {
    this.sentAhead.clear()
    await this.db.syncState.clear()
    await this.db.syncState.put({ farmId, role, userId, lastPulledAt: null, lastPushedAt: null, dirty: true })
    this.db.role = role
  }

  /** The local farm becomes a cloud farm owned by `userId`: create_farm from the local row, then a full push and pull. */
  async uploadFarm(userId: string): Promise<SyncOutcome> {
    const farm = (await this.db.farms.toArray()).find((f) => !f.deletedAt)
    if (!farm) throw new SyncError('error', 'no local farm')
    const row = toRemote('farms', farm as unknown as LocalRow, 'owner') as Record<string, unknown>
    delete row.client_updated_at
    delete row.deleted_at
    await this.api.rpc<string>(RPC.createFarm, { p_farm: row })
    await this.link(farm.id, 'owner', userId)
    return this.sync(farm.id)
  }

  /** Replaces everything on this phone with the cloud farm (one farm per phone). */
  async openFarm(farmId: string, role: Role, userId: string): Promise<SyncOutcome> {
    await wipeLocal(this.db)
    await this.link(farmId, role, userId)
    return this.sync(farmId)
  }

  /** Owner only: deletes the farm and every row, member and invite on the server, then wipes this phone. */
  async deleteFarm(farmId: string): Promise<void> {
    await this.api.rpc(RPC.deleteFarm, { p_farm_id: farmId })
    await wipeLocal(this.db)
    this.db.role = 'owner'
    this.setStatus({ state: 'idle' })
  }

  /**
   * Unlinks this phone from the cloud farm and removes the farm's rows from it. The farm and
   * everyone else's copy of it are untouched: this is the phone leaving, not the farm ending.
   *
   * It is what signing out of a linked farm does (otherwise the next account to sign in on a
   * shared phone opens the farm, money included) and what a worker whose access was withdrawn
   * does, since their phone would otherwise keep the herd and retry forever.
   *
   * Unpushed rows die with it, so the caller warns first: status.pendingCount is that number.
   */
  async leaveFarm(): Promise<void> {
    // A worker leaving gives up the membership on the server too (migration 0015), so a
    // removed or departing worker is no longer a member anywhere. Best effort: offline, or
    // already removed by the owner, the phone is still cleared. An owner keeps the farm — they
    // are signing out of this phone, not giving the farm up; deleting it is its own action.
    const state = await this.linked()
    if (state && state.role === 'worker') {
      try {
        await this.api.rpc(RPC.leaveFarm, { p_farm_id: state.farmId })
      } catch (e) {
        this.log('leave_farm refused or unreachable; clearing the phone anyway', e)
      }
    }
    await wipeLocal(this.db)
    this.db.role = 'owner'
    this.setStatus({ state: 'idle' })
  }
}
