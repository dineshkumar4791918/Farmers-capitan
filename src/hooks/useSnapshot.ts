import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../db/db'
import type { Snapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { computeFarm, type FarmSummary } from '../calc/summary'
import { roleFromState, setRole } from '../sync/role'

/** Rows that are not soft-deleted. Deleted rows stay in the tables so the deletion syncs. */
const live = <T extends { deletedAt?: string }>(rows: T[]): T[] => rows.filter((r) => !r.deletedAt)

/** undefined while loading; null when no farm has been set up yet. */
export function useSnapshot(): Snapshot | null | undefined {
  const today = todayISO()
  return useLiveQuery(async () => {
    const farm = live(await db.farms.toArray())[0] ?? null
    // The role store is fed here, before any page sees the snapshot, so a worker never renders money.
    setRole(roleFromState(await db.syncState.toArray(), farm?.id))
    if (!farm) return null
    const [pens, animals, batches, batchEvents, feedItems, feedPurchases, feedLogs, weightLogs, outputLogs, healthLogs, expenses, breedings, penMoves] =
      await Promise.all([
        db.pens.toArray().then(live), db.animals.toArray().then(live), db.batches.toArray().then(live), db.batchEvents.toArray().then(live),
        db.feedItems.toArray().then(live), db.feedPurchases.toArray().then(live), db.feedLogs.toArray().then(live), db.weightLogs.toArray().then(live),
        db.outputLogs.toArray().then(live), db.healthLogs.toArray().then(live), db.expenses.toArray().then(live), db.breedings.toArray().then(live),
        db.penMoves.toArray().then(live),
      ])
    const byName = <T extends { name: string }>(a: T, b: T) => a.name.localeCompare(b.name)
    pens.sort(byName); feedItems.sort(byName)
    const snap: Snapshot = { farm, pens, animals, batches, batchEvents, feedItems, feedPurchases, feedLogs, weightLogs, outputLogs, healthLogs, expenses, breedings, penMoves, today }
    return snap
  }, [today])
}

export function useSummary(s: Snapshot | null | undefined): FarmSummary | undefined {
  return useMemo(() => (s ? computeFarm(s) : undefined), [s])
}
