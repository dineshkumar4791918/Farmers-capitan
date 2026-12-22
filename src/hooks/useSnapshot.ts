// What the screens read, and how much of it.
//
// Two stores over the same database (see src/db/loaders.ts for why the tables split the way
// they do, and for the reads themselves):
//
//   useSnapshot()      the core tables whole, plus the last WINDOW_DAYS of logs. This is what
//                      the morning screen, the day's log list, the feed screen and every form
//                      run on, and it is what a cold open waits for. Its cost is the herd and
//                      the recent weeks, not the farm's whole history.
//
//   useFullSnapshot()  everything, subscribed only while a screen that needs a lifetime figure
//                      is on screen (an animal's profit is every log that animal ever had, so
//                      there is no honest way to window it). Undefined until it has loaded, so
//                      those screens show that they are working rather than a wrong number.
//
// The types make the difference impossible to ignore: computeFarm takes a FullSnapshot and a
// WindowedSnapshot is not assignable to one.
//
// One Dexie live query per table, composed here in one external store rather than with one
// useLiveQuery each, so a cold open renders once when every read has finished instead of once
// per table. A write re-runs only the query of the table it touched.

import { liveQuery } from 'dexie'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { db } from '../db/db'
import { CORE_TABLES, HISTORY_TABLES, live, readFeedTotals, windowStart, type FeedTotals } from '../db/loaders'
import { fodderInto } from '../calc/fodder'
import type { FullSnapshot, Snapshot, WindowedSnapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { computeFarm, type FarmSummary } from '../calc/summary'
import { chargeFeedLog } from '../calc/ration'
import type { Farm } from '../db/types'
import { roleFromState, setRole } from '../sync/role'

type Rows = Omit<Snapshot, 'farm' | 'today'>
type TableKey = keyof Rows
/** What has been read so far: a key is absent until its first read completes; farm is null when no farm exists. */
type Loaded = Partial<Rows> & { farm?: Farm | null }

const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)
const SORTED: Partial<Record<TableKey, true>> = { pens: true, feedItems: true }

/**
 * A store over a set of tables. `historyFrom` is the first date the log tables are read from;
 * undefined reads them whole. The subscriptions start with the first subscriber and stop with
 * the last, so the full store costs nothing while no screen is asking for it.
 */
function createStore(historyFrom: (() => string) | undefined) {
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
    pending = new Set<string>(['farm', ...CORE_TABLES, ...HISTORY_TABLES])
    subs.push(
      liveQuery(async () => {
        const farm = live(await db.farms.toArray())[0] ?? null
        // The role store is fed here, before any page sees the snapshot, so a worker never renders money.
        setRole(roleFromState(await db.syncState.toArray(), farm?.id))
        return farm
      }).subscribe({ next: (farm) => set('farm', farm), error: fail }),
    )
    for (const key of CORE_TABLES) {
      if (key === 'farms') {
        pending.delete('farms')
        continue
      }
      subs.push(
        liveQuery(async () => {
          const rows = live(await db.table(key).toArray())
          return SORTED[key as TableKey] ? rows.sort(byName) : rows
        }).subscribe({ next: (rows) => set(key as keyof Loaded, rows as never), error: fail }),
      )
    }
    for (const key of HISTORY_TABLES) {
      subs.push(
        liveQuery(async () => {
          const from = historyFrom?.()
          const table = db.table(key)
          // `date` is indexed on every history table (db.ts), so a window reads the window.
          return live(from ? await table.where('date').aboveOrEqual(from).toArray() : await table.toArray())
        }).subscribe({ next: (rows) => set(key as keyof Loaded, rows as never), error: fail }),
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

/** `farms` is read by the store's own first query, so it is not in this list. */
const REST: readonly TableKey[] = [...CORE_TABLES.filter((t) => t !== 'farms'), ...HISTORY_TABLES] as TableKey[]

/** Composes the loaded rows into a snapshot, or undefined while any table is still to arrive. */
function assemble(cur: Loaded, today: string, windowFrom?: string): Snapshot | WindowedSnapshot | null | undefined {
  const { farm } = cur
  if (farm === undefined) return undefined
  if (farm === null) return null
  for (const key of REST) if (!cur[key]) return undefined
  return windowFrom === undefined
    ? { ...(cur as Required<Rows>), farm, today }
    : { ...(cur as Required<Rows>), farm, today, windowFrom }
}

const windowedStore = createStore(() => windowStart(todayISO()))
const fullStore = createStore(undefined)

/**
 * The last WINDOW_DAYS of logs, with the herd whole. undefined while loading; null when no farm
 * has been set up yet.
 */
export function useSnapshot(): WindowedSnapshot | null | undefined {
  const today = todayISO()
  const cur = useSyncExternalStore(windowedStore.subscribe, windowedStore.get, windowedStore.get)
  return useMemo(() => {
    const s = assemble(cur, today, windowStart(today))
    return s as WindowedSnapshot | null | undefined
  }, [cur, today])
}

/**
 * Subscribes to nothing, for a caller that does not want the history read at all.
 *
 * Both members are module constants and `get` hands back the same frozen object every time:
 * useSyncExternalStore compares what getSnapshot returns with what it returned last, so a fresh
 * object literal each call is an infinite render loop (React error #185).
 */
const NOTHING: Loaded = Object.freeze({})
const NO_UNSUBSCRIBE = () => {}
const NO_STORE = { subscribe: () => NO_UNSUBSCRIBE, get: () => NOTHING }

/**
 * Everything, for the screens that show a lifetime figure. Subscribes on mount and unsubscribes
 * on unmount, so the whole history is in memory only while such a screen is open.
 *
 * `enabled` false subscribes to nothing and answers undefined, which is how Home's money tile
 * avoids reading three years of logs to draw the dashes it shows when money is hidden. It is
 * still a hook on every render, so the rules of hooks hold.
 */
export function useFullSnapshot(enabled = true): FullSnapshot | null | undefined {
  const today = todayISO()
  const store = enabled ? fullStore : NO_STORE
  const cur = useSyncExternalStore(store.subscribe, store.get, store.get)
  return useMemo(
    () => (enabled ? (assemble(cur, today) as FullSnapshot | null | undefined) : undefined),
    [cur, today, enabled],
  )
}

/** computeFarm over the whole history. undefined while the history is still loading. */
export function useFullSummary(enabled = true): FarmSummary | undefined {
  const s = useFullSnapshot(enabled)
  return useMemo(() => (s ? computeFarm(s) : undefined), [s])
}

/** Kept for the calculation tests and for callers that already hold a full snapshot. */
export function useSummary(s: FullSnapshot | null | undefined): FarmSummary | undefined {
  return useMemo(() => (s ? computeFarm(s) : undefined), [s])
}

/**
 * Lifetime feed quantities, added up by streaming the indexes rather than by holding the logs
 * (src/db/loaders.ts). This is what lets the feed screen and the morning's "days of feed left"
 * be right without the morning screen loading three years of feed logs to get there.
 *
 * Recomputed when a write touches the feed tables or the product logs, debounced by Dexie's own live query.
 */
export function useFeedTotals(s: Snapshot | null | undefined): FeedTotals | undefined {
  const [totals, setTotals] = useState<FeedTotals | undefined>(undefined)
  const today = s?.today
  const items = s?.feedItems
  const cropTypes = s?.cropTypes
  useEffect(() => {
    if (!today || !items || !cropTypes) return
    let alive = true
    // A cutting fed back off the farm's own fodder is stock like a sack from the shop (item 17).
    const into = fodderInto({ cropTypes })
    const sub = liveQuery(() => readFeedTotals(db, today, items, chargeFeedLog, into)).subscribe({
      next: (t) => {
        if (alive) setTotals(t)
      },
      error: () => {
        if (alive) setTotals(undefined)
      },
    })
    return () => {
      alive = false
      sub.unsubscribe()
    }
  }, [today, items, cropTypes])
  return totals
}
