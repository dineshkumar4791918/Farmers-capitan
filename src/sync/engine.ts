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

import { markRemote, wipeLocal, type FarmDB } from '../db/db'
import type { Role, SyncState } from '../db/types'
import {
  INSUFFICIENT_PRIVILEGE, PULL_OVERLAP_MS, RPC, SYNC_TABLES,
  type PullResult, type PushChanges, type PushRejection, type PushResult, type PushRow, type SyncTable,
} from './contract'
import { TABLES, toLocal, toRemote, type LocalRow } from './mapping'

/** The RPC surface: supabase.rpc() in the app, an in-memory or PGlite server in tests. */
export interface SyncApi {
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>
}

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
  constructor(readonly kind: Exclude<SyncStateName, 'idle' | 'syncing' | 'ok'>, message: string) {
    super(message)
    this.name = 'SyncError'
  }
}

export interface SyncOutcome {
  pushed: number
  rejected: PushRejection[]
  pulled: number
  serverTime: string
}

interface Options {
  now?: () => Date
  isOnline?: () => boolean
  log?: (message: string, detail?: unknown) => void
}

const ms = (iso: string | null | undefined): number => (iso ? new Date(iso).getTime() : -Infinity)
const key = (table: string, id: string | null) => `${table}:${id ?? ''}`

/** Rejection reasons after which the local change is dropped in favour of the server's row. */
function isRevertReason(reason: string): boolean {
  return reason === 'stale' || reason === 'deleted' || reason === 'not created by caller' || reason === 'workers cannot delete' || reason === 'missing client_updated_at'
}

export class SyncEngine {
  status: SyncStatus = { state: 'idle' }
  private listeners = new Set<() => void>()
  private running: Promise<SyncOutcome> | undefined
  private readonly now: () => Date
  private readonly isOnline: () => boolean
  private readonly log: (message: string, detail?: unknown) => void

  constructor(readonly db: FarmDB, readonly api: SyncApi, opts: Options = {}) {
    this.now = opts.now ?? (() => new Date())
    this.isOnline = opts.isOnline ?? (() => (typeof navigator === 'undefined' ? true : navigator.onLine))
    this.log = opts.log ?? ((m, d) => console.warn('[sync]', m, d ?? ''))
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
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
    this.running = this.run(farmId).finally(() => { this.running = undefined })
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

      // Push. Everything stamped up to `collectedAt` is in this push; later writes stay pending.
      this.db.dirty = false
      const changes = await this.collectChanges(farmId, state)
      const collectedAt = this.now().toISOString()
      let result: PushResult = { applied: 0, rejected: [] }
      if (Object.keys(changes).length > 0) {
        result = await this.api.rpc<PushResult>(RPC.pushChanges, { p_farm_id: farmId, p_changes: changes })
        if (result.rejected.length) this.log(`${result.rejected.length} row(s) rejected by the server`, result.rejected)
      }
      await this.db.syncState.update(farmId, { lastPushedAt: collectedAt })

      // Pull, with the overlap window; re-applying an unchanged row is harmless. The server's
      // clock is read against the phone's on the way, for the next push's client_updated_at.
      const since = state.lastPulledAt ? new Date(ms(state.lastPulledAt) - PULL_OVERLAP_MS).toISOString() : null
      const before = this.now().getTime()
      const pull = await this.api.rpc<PullResult>(RPC.pullChanges, { p_farm_id: farmId, p_since: since })
      const clockOffsetMs = ms(pull.server_time) - Math.round((before + this.now().getTime()) / 2)
      const revert = new Set(result.rejected.filter((r) => r.id && isRevertReason(r.reason)).map((r) => key(r.table, r.id)))
      const { applied, seen } = await this.apply(farmId, pull, runStart, collectedAt, revert)

      // Rejected rows the incremental pull did not carry: fetch the server's version in full.
      const missing = [...revert].filter((k) => !seen.has(k))
      if (missing.length > 0) {
        const full = await this.api.rpc<PullResult>(RPC.pullChanges, { p_farm_id: farmId, p_since: null })
        const only = new Set(missing)
        const filtered: PullResult = { server_time: full.server_time, tables: {} }
        for (const t of SYNC_TABLES) filtered.tables[t] = (full.tables[t] ?? []).filter((r) => only.has(key(t, r.id)))
        const again = await this.apply(farmId, filtered, runStart, collectedAt, revert)
        for (const k of missing) if (!again.seen.has(k)) await this.unpend(k, runStart)
      }

      await this.db.syncState.update(farmId, { lastPulledAt: pull.server_time, dirty: this.db.dirty, clockOffsetMs })
      const outcome = { pushed: result.applied, rejected: result.rejected, pulled: applied, serverTime: pull.server_time }
      const pendingCount = await this.countPending(farmId)
      this.setStatus({ state: 'ok', at: this.now().toISOString(), rejected: result.rejected.length ? result.rejected : undefined, pendingCount })
      return outcome
    } catch (e) {
      const err = this.classify(e)
      this.setStatus({ ...this.status, state: err.kind, message: err.message })
      throw err
    }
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
   * Rows changed since the last push, table by table in contract order, as push_changes input.
   * client_updated_at is the row's updatedAt moved onto the server's clock by the offset of the
   * last pull (0 before the first pull, when every row is new to the server anyway).
   */
  private async collectChanges(farmId: string, state: SyncState): Promise<PushChanges> {
    const since = ms(state.lastPushedAt)
    const role = state.role
    const offset = state.clockOffsetMs ?? 0
    const changes: PushChanges = {}
    for (const t of SYNC_TABLES) {
      const rows = (await this.db.table(TABLES[t].local).toArray()) as LocalRow[]
      const pending = rows.filter((r) => (t !== 'farms' || r.id === farmId) && (!r.updatedAt || ms(r.updatedAt) > since))
      const out: PushRow[] = []
      for (const r of pending) {
        const remote = toRemote(t, r, role)
        if (!remote) continue
        if (r.updatedAt && offset) remote.client_updated_at = new Date(ms(r.updatedAt) + offset).toISOString()
        out.push(remote)
      }
      if (out.length) changes[t] = out
    }
    return changes
  }

  /**
   * Applies pulled rows with last-writer-wins. A remote row replaces the local one unless the
   * local row was written after this run's push was collected: that write is still unpushed and
   * is kept as it is (a phone stamp is never compared with the server clock); the server rules
   * on it in the next run. Rows in `force` (rejected pushes) always take the server's version.
   */
  private async apply(farmId: string, pull: PullResult, runStart: string, collectedAt: string, force: Set<string>): Promise<{ applied: number; seen: Set<string> }> {
    const seen = new Set<string>()
    let applied = 0
    const tables = SYNC_TABLES.map((t) => this.db.table(TABLES[t].local))
    await this.db.transaction('rw', tables, async (tx) => {
      markRemote(tx)
      const pushedUpTo = ms(collectedAt)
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
          puts.push(toLocal(t, r, farmId, runStart))
        })
        if (puts.length) { await table.bulkPut(puts); applied += puts.length }
      }
    })
    return { applied, seen }
  }

  /** A rejected row the server does not have: stop pushing it (the local change is dropped). */
  private async unpend(k: string, runStart: string): Promise<void> {
    const [t, id] = k.split(':') as [SyncTable, string]
    const table = this.db.table(TABLES[t].local)
    await this.db.transaction('rw', table, async (tx) => {
      markRemote(tx)
      await table.update(id, { updatedAt: runStart })
    })
  }

  private classify(e: unknown): SyncError {
    if (e instanceof SyncError) return e
    const err = e as { message?: string; code?: string; name?: string } | undefined
    const message = String(err?.message ?? e)
    if (err?.code === '42501' || message.includes(INSUFFICIENT_PRIVILEGE)) return new SyncError('privilege', message)
    if (!this.isOnline() || err?.name === 'TypeError' || /fetch|network|Failed to/i.test(message)) return new SyncError('offline', message)
    return new SyncError('error', message)
  }

  // --- linking -------------------------------------------------------------

  /** Records the farm this phone follows. The first sync then pushes everything (lastPushedAt null) and pulls everything (lastPulledAt null). */
  async link(farmId: string, role: Role, userId: string): Promise<void> {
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
}
