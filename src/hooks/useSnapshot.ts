import { useLiveQuery } from 'dexie-react-hooks'
import { useMemo } from 'react'
import { db } from '../db/db'
import type { Snapshot } from '../calc/snapshot'
import { todayISO } from '../calc/dates'
import { computeFarm, type FarmSummary } from '../calc/summary'

/** undefined while loading; null when no farm has been set up yet. */
export function useSnapshot(): Snapshot | null | undefined {
  const today = todayISO()
  return useLiveQuery(async () => {
    const farm = (await db.farms.toCollection().first()) ?? null
    if (!farm) return null
    const [pens, animals, batches, batchEvents, feedItems, feedPurchases, feedLogs, weightLogs, outputLogs, healthLogs, expenses, breedings, penMoves] =
      await Promise.all([
        db.pens.toArray(), db.animals.toArray(), db.batches.toArray(), db.batchEvents.toArray(),
        db.feedItems.toArray(), db.feedPurchases.toArray(), db.feedLogs.toArray(), db.weightLogs.toArray(),
        db.outputLogs.toArray(), db.healthLogs.toArray(), db.expenses.toArray(), db.breedings.toArray(), db.penMoves.toArray(),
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
