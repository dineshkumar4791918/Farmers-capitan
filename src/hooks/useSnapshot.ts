import { liveQuery, type EntityTable } from 'dexie'
import { useMemo, useSyncExternalStore } from 'react'
import { db } from '../db/db'
import type { Snapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { computeFarm, type FarmSummary } from '../calc/summary'
import type { Farm } from '../db/types'
import { roleFromState, setRole } from '../sync/role'

/** Rows that are not soft-deleted. Deleted rows stay in the tables so the deletion syncs. */
const live = <T extends { deletedAt?: string }>(rows: T[]): T[] => rows.filter((r) => !r.deletedAt)

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)

type Rows = Omit<Snapshot, 'farm' | 'today'>
type TableKey = keyof Rows
type Row<K extends TableKey> = Rows[K][number]
/** What has been read so far: a key is absent until its first read completes; farm is null when no farm exists. */
type Loaded = Partial<Rows> & { farm?: Farm | null }

const TABLES: { [K in TableKey]: { table: EntityTable<Row<K>, 'id'>; sort?: (a: Row<K>, b: Row<K>) => number } } = {
  pens: { table: db.pens, sort: byName },
  animals: { table: db.animals },
  batches: { table: db.batches },
  batchEvents: { table: db.batchEvents },
  feedItems: { table: db.feedItems, sort: byName },
  feedPurchases: { table: db.feedPurchases },
  feedLogs: { table: db.feedLogs },
  weightLogs: { table: db.weightLogs },
  outputLogs: { table: db.outputLogs },
  healthLogs: { table: db.healthLogs },
  expenses: { table: db.expenses },
  breedings: { table: db.breedings },
  penMoves: { table: db.penMoves },
}
const KEYS = Object.keys(TABLES) as TableKey[]

/**
 * One Dexie live query per table, plus one for the farm and this phone's role, so a write
 * re-reads only the table it touched: a feed-log save re-reads feedLogs, not all fourteen.
 * The results are composed here, in one external store, rather than with one useLiveQuery
 * per table, so that a cold open renders once when every table has been read instead of once
 * per table (measured: 16 renders → 5 before the first paint on the load-test farm). After
 * that first load every change reaches React as it arrives. The subscriptions start with the
 * first subscriber and stop with the last.
 */
function createStore() {
  let current: Loaded = {}
  let pending = new Set<string>()
  let error: unknown = null
  let subs: { unsubscribe(): void }[] = []
  const listeners = new Set<() => void>()
  const notify = () => {
    for (const l of listeners) l()
  }
  const set = <K extends keyof Loaded>(key: K, value: Loaded[K]) => {
    current = { ...current, [key]: value }
    pending.delete(key)
    if (pending.size === 0) notify()
  }
  const fail = (e: unknown) => {
    error = e
    notify()
  }
  const start = () => {
    current = {}
    error = null
    pending = new Set<string>(['farm', ...KEYS])
    subs.push(
      liveQuery(async () => {
        const farm = live(await db.farms.toArray())[0] ?? null
        // The role store is fed here, before any page sees the snapshot, so a worker never renders money.
        setRole(roleFromState(await db.syncState.toArray(), farm?.id))
        return farm
      }).subscribe({ next: (farm) => set('farm', farm), error: fail }),
    )
    for (const key of KEYS) {
      const { table, sort } = TABLES[key] as {
        table: EntityTable<Row<TableKey>, 'id'>
        sort?: (a: Row<TableKey>, b: Row<TableKey>) => number
      }
      subs.push(
        liveQuery(async () => {
          const rows = live(await table.toArray())
          return sort ? rows.sort(sort) : rows
        }).subscribe({ next: (rows) => set(key, rows as Rows[typeof key]), error: fail }),
      )
    }
  }
  const stop = () => {
    for (const s of subs) s.unsubscribe()
    subs = []
    current = {}
    pending = new Set()
  }
  return {
    subscribe(fn: () => void): () => void {
      listeners.add(fn)
      if (listeners.size === 1) start()
      return () => {
        listeners.delete(fn)
        if (listeners.size === 0) stop()
      }
    },
    /** Throws a failed query's error into the render, where the ErrorBoundary catches it (as useLiveQuery does). */
    get(): Loaded {
      if (error) throw error
      return current
    },
  }
}

const store = createStore()

/** undefined while loading; null when no farm has been set up yet. */
export function useSnapshot(): Snapshot | null | undefined {
  const today = todayISO()
  const cur = useSyncExternalStore(store.subscribe, store.get, store.get)
  // A new object only when some table (or the day) changed, so useSummary's memo holds between writes.
  return useMemo((): Snapshot | null | undefined => {
    const {
      farm,
      pens,
      animals,
      batches,
      batchEvents,
      feedItems,
      feedPurchases,
      feedLogs,
      weightLogs,
      outputLogs,
      healthLogs,
      expenses,
      breedings,
      penMoves,
    } = cur
    if (farm === undefined) return undefined
    if (farm === null) return null
    if (
      !pens ||
      !animals ||
      !batches ||
      !batchEvents ||
      !feedItems ||
      !feedPurchases ||
      !feedLogs ||
      !weightLogs ||
      !outputLogs ||
      !healthLogs ||
      !expenses ||
      !breedings ||
      !penMoves
    )
      return undefined
    return {
      farm,
      pens,
      animals,
      batches,
      batchEvents,
      feedItems,
      feedPurchases,
      feedLogs,
      weightLogs,
      outputLogs,
      healthLogs,
      expenses,
      breedings,
      penMoves,
      today,
    }
  }, [cur, today])
}

export function useSummary(s: Snapshot | null | undefined): FarmSummary | undefined {
  return useMemo(() => (s ? computeFarm(s) : undefined), [s])
}
