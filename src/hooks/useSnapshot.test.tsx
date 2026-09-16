// The per-table live queries behind every screen (item 11, tier 3): the snapshot's loading,
// no-farm and loaded states, and that a write to one table leaves the other tables' arrays
// untouched, so a feed-log save re-reads feedLogs only.
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useSnapshot, useSummary } from './useSnapshot'
import { db, wipeLocal } from '../db/db'
import { saveFeedLog } from '../db/logs'
import { todayISO } from '../calc/dates'
import { getRole, setRole } from '../sync/role'
import { FARM, HAY, MAIZE } from '../test/fixtures'

const useBoth = () => {
  const s = useSnapshot()
  return { s, f: useSummary(s) }
}
const seed = async () => {
  await db.farms.add(FARM)
  await db.pens.bulkAdd([
    { id: 'p2', farmId: FARM.id, name: 'Shed B' },
    { id: 'p1', farmId: FARM.id, name: 'Shed A' },
    { id: 'p9', farmId: FARM.id, name: 'Old shed', deletedAt: '2026-09-01T00:00:00.000Z' },
  ])
  await db.feedItems.bulkAdd([MAIZE, HAY])
}

beforeEach(async () => {
  await wipeLocal()
})
afterEach(() => {
  setRole('owner')
})

describe('useSnapshot', () => {
  it('is undefined while the tables load, then null when there is no farm', async () => {
    const { result } = renderHook(useSnapshot)
    expect(result.current).toBeUndefined()
    await waitFor(() => expect(result.current).toBeNull())
  })

  it('composes the snapshot from live rows, pens and feed items sorted by name, with today', async () => {
    await seed()
    const { result } = renderHook(useBoth)
    await waitFor(() => expect(result.current.s).toBeTruthy())
    const s = result.current.s!
    expect(s.farm.id).toBe(FARM.id)
    expect(s.pens.map((p) => p.name)).toEqual(['Shed A', 'Shed B'])
    expect(s.feedItems.map((f) => f.name)).toEqual(['Hay', 'Maize'])
    expect(s.feedLogs).toEqual([])
    expect(s.today).toBe(todayISO())
    expect(result.current.f).toBeDefined()
  })

  it('a feed-log write replaces feedLogs only: every other table keeps its array, and the summary is recomputed', async () => {
    await seed()
    const { result, rerender } = renderHook(useBoth)
    await waitFor(() => expect(result.current.s).toBeTruthy())
    const before = result.current.s!,
      fBefore = result.current.f
    rerender()
    expect(result.current.s).toBe(before)
    expect(result.current.f).toBe(fBefore)

    await act(async () => {
      await saveFeedLog(db, {
        farmId: FARM.id,
        date: before.today,
        session: 'morning',
        feedItemId: MAIZE.id,
        qty: 2,
        costAtLog: 0,
        targetType: 'pen',
        targetId: 'p1',
      })
    })
    await waitFor(() => expect(result.current.s!.feedLogs).toHaveLength(1))
    const after = result.current.s!
    expect(after).not.toBe(before)
    expect(result.current.f).not.toBe(fBefore)
    for (const key of [
      'pens',
      'animals',
      'batches',
      'batchEvents',
      'feedItems',
      'feedPurchases',
      'weightLogs',
      'outputLogs',
      'healthLogs',
      'expenses',
      'breedings',
      'penMoves',
    ] as const) {
      expect(after[key], key).toBe(before[key])
    }
    expect(after.farm).toBe(before.farm)
  })

  it('feeds the role store from the sync state before the snapshot is handed out', async () => {
    await seed()
    await db.syncState.put({ farmId: FARM.id, lastPulledAt: null, lastPushedAt: null, role: 'worker', userId: 'u-1' })
    const { result } = renderHook(useSnapshot)
    await waitFor(() => expect(result.current).toBeTruthy())
    expect(getRole()).toBe('worker')
  })
})
