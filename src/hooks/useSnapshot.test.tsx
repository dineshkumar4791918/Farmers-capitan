// The per-table live queries behind every screen: the snapshot's loading, no-farm and loaded
// states, and that a write to one table leaves the other tables' arrays untouched, so a
// feed-log save re-reads feedLogs only.
//
// The windowed store and the full store are the two halves of src/db/loaders.ts: the screens
// run on the window, and only the four that show a lifetime figure ask for everything.
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useFeedTotals, useFullSnapshot, useFullSummary, useSnapshot } from './useSnapshot'
import { WINDOW_DAYS, windowStart } from '../db/loaders'
import { addDays } from '../calc/dates'
import { db, wipeLocal } from '../db/db'
import { saveFeedLog } from '../db/logs'
import { todayISO } from '../calc/dates'
import { getRole, setRole } from '../sync/role'
import { FARM, HAY, MAIZE } from '../test/fixtures'

const useBoth = () => {
  const s = useSnapshot()
  return { s, f: useFullSummary() }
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

describe('useFeedTotals', () => {
  it('counts a stock input as soon as the batch is saved', async () => {
    await seed()
    await db.products.add({ id: 'feed-mix', farmId: FARM.id, name: 'Mix', unit: 'kg', rawType: 'other' })
    const { result } = renderHook(() => useFeedTotals(useSnapshot()))
    await waitFor(() => expect(result.current).toBeDefined())
    expect(result.current!.usedQty.get(MAIZE.id)).toBeUndefined()
    await act(async () => {
      await db.productLogs.add({
        id: 'made',
        farmId: FARM.id,
        date: todayISO(),
        productId: 'feed-mix',
        type: 'made',
        qty: 1,
        inputs: [{ id: 'i', kind: 'stock', feedItemId: MAIZE.id, qty: 3 }],
      })
    })
    await waitFor(() => expect(result.current!.usedQty.get(MAIZE.id)).toBe(3))
  })
})

describe('the window', () => {
  const feedLog = (date: string, id: string) => ({
    id,
    farmId: FARM.id,
    date,
    session: 'morning' as const,
    feedItemId: MAIZE.id,
    qty: 1,
    costAtLog: 0,
    targetType: 'pen' as const,
    targetId: 'p1',
  })

  it('holds the recent logs and leaves the old ones in the database', async () => {
    await seed()
    const today = todayISO()
    const old = addDays(today, -(WINDOW_DAYS + 30))
    await db.feedLogs.bulkAdd([feedLog(today, 'new'), feedLog(addDays(today, -7), 'recent'), feedLog(old, 'ancient')])

    const { result } = renderHook(useSnapshot)
    await waitFor(() => expect(result.current).toBeTruthy())
    const s = result.current!
    expect(s.feedLogs.map((l) => l.id).sort()).toEqual(['new', 'recent'])
    expect(s.windowFrom).toBe(windowStart(today))
    // Nothing was deleted: the row is there, it was simply not read.
    expect(await db.feedLogs.count()).toBe(3)
  })

  it('holds the herd whole however old it is, because the herd is not what grows without end', async () => {
    await seed()
    const today = todayISO()
    await db.animals.add({
      id: 'old-goat',
      farmId: FARM.id,
      tagNo: 'G-OLD',
      species: 'goat',
      sex: 'female',
      entryDate: addDays(today, -900),
      entryType: 'purchased',
      purchasePrice: 0,
      status: 'active',
    })
    const { result } = renderHook(useSnapshot)
    await waitFor(() => expect(result.current).toBeTruthy())
    expect(result.current!.animals.map((a) => a.tagNo)).toEqual(['G-OLD'])
  })

  it('the full snapshot holds everything, and says so, so a lifetime figure is computed from all of it', async () => {
    await seed()
    const today = todayISO()
    const old = addDays(today, -(WINDOW_DAYS + 30))
    await db.feedLogs.bulkAdd([feedLog(today, 'new'), feedLog(old, 'ancient')])

    const { result } = renderHook(useFullSnapshot)
    await waitFor(() => expect(result.current).toBeTruthy())
    expect(result.current!.feedLogs.map((l) => l.id).sort()).toEqual(['ancient', 'new'])
    expect(result.current!.windowFrom).toBeUndefined()
  })

  it('a soft-deleted log is in neither, whichever side of the window it falls', async () => {
    await seed()
    const today = todayISO()
    await db.feedLogs.bulkAdd([
      { ...feedLog(today, 'gone'), deletedAt: '2026-09-01T00:00:00.000Z' },
      { ...feedLog(addDays(today, -(WINDOW_DAYS + 5)), 'gone-old'), deletedAt: '2026-09-01T00:00:00.000Z' },
      feedLog(today, 'here'),
    ])
    const { result } = renderHook(() => ({ w: useSnapshot(), f: useFullSnapshot() }))
    await waitFor(() => expect(result.current.f).toBeTruthy())
    expect(result.current.w!.feedLogs.map((l) => l.id)).toEqual(['here'])
    expect(result.current.f!.feedLogs.map((l) => l.id)).toEqual(['here'])
  })
})
