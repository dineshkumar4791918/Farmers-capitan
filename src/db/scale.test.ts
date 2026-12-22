// The ceiling, measured: a farm with three years of daily logging behind it.
//
// The morning screen, the day's log list and the forms run on a window of recent logs
// (src/db/loaders.ts). This proves it stays a window as the farm grows — that what a cold open
// reads is bounded by the window and not by the history, and that the lifetime figures the
// window cannot hold are still right, because they are streamed off the indexes instead.
//
// The assertions are about work done — rows read — not wall time, because a row count is the
// same on a fast machine and a loaded CI runner, and it is the thing that actually regresses:
// someone dropping the date range, or adding a log table to the core list, fails here rather
// than three years into a farmer's use. One generous timing check sits behind them to catch a
// blow-up that a row count would not see, such as a lost index turning a read into a scan.
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { FarmDB, TABLE_NAMES } from './db'
import {
  CORE_TABLES,
  HISTORY_TABLES,
  WINDOW_DAYS,
  readFeedTotals,
  readHistory,
  readHistoryForTarget,
  windowStart,
} from './loaders'
import { addDays } from '../calc/dates'
import { chargeFeedLog } from '../calc/ration'
import { feedStocksFrom } from '../calc/feed'
import type { FeedItem, FeedLog, WeightLog } from './types'

/**
 * The documented ceiling: 300 animals and three years of daily logging. Around 16 000 log rows,
 * which is a farm several times larger than the one this app was written for and still two
 * hundred times under the server's row quota (supabase/migrations/0008_quotas.sql).
 */
const YEARS = 3
const DAYS = YEARS * 365
const ANIMALS = 300
const PENS = 6
const SESSIONS = ['morning', 'evening'] as const
const TODAY = '2026-09-16'

let db: FarmDB
let seeded: { feedLogs: number; weightLogs: number }

beforeAll(async () => {
  db = new FarmDB(`scale-${Date.now()}`)
  const farmId = 'scale-farm'
  await db.farms.add({
    id: farmId,
    name: 'Three-year farm',
    currency: 'INR',
    language: 'en',
    speciesWeights: {},
    createdAt: '2023-01-01T00:00:00.000Z',
  })
  await db.pens.bulkAdd(Array.from({ length: PENS }, (_, i) => ({ id: `pen-${i}`, farmId, name: `Shed ${i + 1}` })))
  await db.animals.bulkAdd(
    Array.from({ length: ANIMALS }, (_, i) => ({
      id: `a-${i}`,
      farmId,
      tagNo: `G-${i}`,
      species: 'goat' as const,
      sex: 'female' as const,
      entryDate: addDays(TODAY, -(DAYS - (i % DAYS))),
      entryType: 'purchased' as const,
      purchasePrice: 800000,
      penId: `pen-${i % PENS}`,
      status: 'active' as const,
    })),
  )
  const items: FeedItem[] = [
    { id: 'maize', farmId, name: 'Maize', unit: 'kg' },
    { id: 'hay', farmId, name: 'Hay', unit: 'kg' },
  ]
  await db.feedItems.bulkAdd(items)
  // A purchase a week for three years: bought often, still nothing beside the logs.
  await db.feedPurchases.bulkAdd(
    Array.from({ length: Math.floor(DAYS / 7) }, (_, w) => ({
      id: `p-${w}`,
      farmId,
      feedItemId: w % 2 ? 'hay' : 'maize',
      date: addDays(TODAY, -(w * 7)),
      qty: 100,
      totalCost: 400000,
    })),
  )

  const feedLogs: FeedLog[] = []
  const weightLogs: WeightLog[] = []
  for (let n = DAYS; n >= 0; n--) {
    const date = addDays(TODAY, -n)
    for (let p = 0; p < PENS; p++) {
      for (const session of SESSIONS) {
        feedLogs.push({
          id: `f-${n}-${p}-${session}`,
          farmId,
          date,
          session,
          feedItemId: session === 'morning' ? 'maize' : 'hay',
          qty: 5,
          costAtLog: 20000,
          targetType: 'pen',
          targetId: `pen-${p}`,
        })
      }
    }
    // A weight on ten animals a day: every animal weighed about once a month.
    if (n % 1 === 0) {
      for (let k = 0; k < 10; k++) {
        const i = (n * 10 + k) % ANIMALS
        weightLogs.push({
          id: `w-${n}-${k}`,
          farmId,
          date,
          targetType: 'animal',
          targetId: `a-${i}`,
          weightKg: 20 + (i % 20),
          method: 'scale',
        })
      }
    }
  }
  await db.feedLogs.bulkAdd(feedLogs)
  await db.weightLogs.bulkAdd(weightLogs)
  seeded = { feedLogs: feedLogs.length, weightLogs: weightLogs.length }
}, 120_000)

const ms = async (fn: () => Promise<unknown>): Promise<number> => {
  const t0 = performance.now()
  await fn()
  return performance.now() - t0
}

describe(`a farm with ${YEARS} years of daily logging`, () => {
  it('really is that big, or the rest of this file proves nothing', () => {
    expect(seeded.feedLogs).toBeGreaterThan(10_000)
    expect(seeded.weightLogs).toBeGreaterThan(10_000)
  })

  it('reads a window of the logs, not the history, however long the history is', async () => {
    const from = windowStart(TODAY)
    const windowed = await readHistory(db.feedLogs, from)
    const all = await readHistory(db.feedLogs)

    expect(all).toHaveLength(seeded.feedLogs)
    // The window is what a screen holds: a fixed number of days, whatever the farm has behind it.
    expect(windowed).toHaveLength((WINDOW_DAYS + 1) * PENS * SESSIONS.length)
    expect(windowed.every((l) => l.date >= from)).toBe(true)
    // The point of the whole exercise: a cold open reads a small fraction of the farm.
    expect(windowed.length / all.length).toBeLessThan(0.15)
  })

  it('reads one animal by its own index, not by sifting the farm', async () => {
    const mine = await readHistoryForTarget(db.weightLogs, 'animal', 'a-7')
    expect(mine.length).toBeGreaterThan(0)
    expect(mine.every((w) => w.targetId === 'a-7')).toBe(true)
    // An animal page costs that animal's history, not the farm's.
    expect(mine.length).toBeLessThan(seeded.weightLogs / 100)
  })

  it('keeps feed stock right without holding a single feed log', async () => {
    const items = await db.feedItems.toArray()
    const totals = await readFeedTotals(db, TODAY, items, chargeFeedLog)
    const stocks = feedStocksFrom(items, totals)

    // Three years of maize: a purchase every other week against one 5 kg feed a day.
    const maize = stocks.find((s) => s.item.id === 'maize')!
    const boughtMaize = Math.ceil(Math.floor(DAYS / 7) / 2) * 100
    const fedMaize = (DAYS + 1) * PENS * 5
    expect(maize.purchasedQty).toBe(boughtMaize)
    expect(maize.usedQty).toBe(fedMaize)
    expect(maize.stockQty).toBe(boughtMaize - fedMaize)
    // Days left comes off the last fortnight, so it is a real figure and not the whole history.
    expect(maize.dailyUsage).toBeCloseTo((14 * PENS * 5) / 14, 5)
  })

  it('takes what went into products off the stock as well', async () => {
    const items = await db.feedItems.toArray()
    const before = await readFeedTotals(db, TODAY, items, chargeFeedLog)
    await db.products.add({ id: 'sweet', farmId: 'scale-farm', name: 'Sweet', unit: 'kg', rawType: 'other' })
    await db.productLogs.bulkAdd(
      [0, 400].map((daysAgo) => ({
        id: `made-${daysAgo}`,
        farmId: 'scale-farm',
        date: addDays(TODAY, -daysAgo),
        productId: 'sweet',
        type: 'made' as const,
        qty: 1,
        inputs: [{ id: 'i', kind: 'stock' as const, feedItemId: 'maize', qty: 3 }],
      })),
    )
    const after = await readFeedTotals(db, TODAY, items, chargeFeedLog)
    expect(after.usedQty.get('maize')).toBe(before.usedQty.get('maize')! + 6)
    expect(after.recentQty.get('maize')).toBe(before.recentQty.get('maize')! + 3)
    expect(after.usedQty.get('hay')).toBe(before.usedQty.get('hay'))
  })

  it('every table is read one way or the other, so nothing silently stops loading', () => {
    expect([...CORE_TABLES, ...HISTORY_TABLES].sort()).toEqual([...TABLE_NAMES].sort())
  })

  it('both product tables are core tables', () => {
    expect(CORE_TABLES).toContain('products')
    expect(CORE_TABLES).toContain('productLogs')
  })

  it('is not accidentally reading the whole farm to fill the window', async () => {
    const from = windowStart(TODAY)
    const windowMs = await ms(() => readHistory(db.feedLogs, from))
    const fullMs = await ms(() => readHistory(db.feedLogs))
    const items = await db.feedItems.toArray()
    const totalsMs = await ms(() => readFeedTotals(db, TODAY, items, chargeFeedLog))
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF) {
      const rows = seeded.feedLogs + seeded.weightLogs
      console.log(
        `[scale] ${ANIMALS} animals, ${YEARS} years, ${rows} log rows · window ${windowMs.toFixed(1)} ms · whole history ${fullMs.toFixed(1)} ms · feed totals ${totalsMs.toFixed(1)} ms`,
      )
    }
    // Generous by design: the row counts above are the real guard, and this only catches a lost
    // index turning the window into a scan of the table. A scan would be at or near the full read.
    expect(windowMs).toBeLessThan(Math.max(fullMs * 0.75, 50))
  }, 60_000)
})
