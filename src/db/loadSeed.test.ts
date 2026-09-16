import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, TABLE_NAMES } from './db'
import { buildLoadFarm, LOAD_FARM_ID, seedLoadFarm } from './loadSeed'
import { computeFarm } from '../calc/summary'
import { computeSellSignals } from '../calc/sellSignal'
import { allHealthDue } from '../calc/healthSchedule'
import { feedStocks } from '../calc/feed'
import { entriesOn } from './logs'
import type { Snapshot } from '../calc/snapshot'

const TODAY = '2026-09-16'

function snapshotOf(today: string): Snapshot {
  const d = buildLoadFarm(today)
  return { ...d, farm: d.farms[0], today }
}

/** Median wall time of `fn` over `runs` calls after one warm-up, in ms. */
function timeIt(fn: () => unknown, runs = 5): number {
  fn()
  const ms: number[] = []
  for (let i = 0; i < runs; i++) {
    const t0 = performance.now()
    fn()
    ms.push(performance.now() - t0)
  }
  ms.sort((a, b) => a - b)
  return ms[Math.floor(ms.length / 2)]
}

describe('load-test farm seed', () => {
  it('has the target farm at full size', () => {
    const a = buildLoadFarm(TODAY)
    expect(a.pens).toHaveLength(6)
    expect(a.animals).toHaveLength(80)
    expect(a.animals.filter((x) => x.status === 'sold')).toHaveLength(25)
    expect(a.animals.filter((x) => x.status === 'sold').every((x) => x.exitWeightKg! > 0 && x.exitPrice! > 0)).toBe(
      true,
    )
    expect(a.batches).toHaveLength(3)
    expect(a.batches.filter((b) => b.status === 'closed')).toHaveLength(2)
    expect(a.feedItems).toHaveLength(8)
    expect(a.feedItems.filter((f) => f.kind === 'ration')).toHaveLength(2)
    expect(a.feedPurchases).toHaveLength(30)
    expect(a.feedLogs.length).toBeGreaterThan(2000)
    expect(a.feedLogs.length).toBeLessThan(2400)
    expect(a.weightLogs.length).toBeGreaterThan(1800)
    expect(a.weightLogs.length).toBeLessThan(2400)
    expect(a.healthLogs.length).toBeGreaterThanOrEqual(36)
    expect(a.expenses).toHaveLength(40)
    expect(a.penMoves).toHaveLength(20)
    expect(a.farms[0].marketRates?.goat?.perKgLive).toBe(48000)
    // Deterministic, every row on the load farm, every id unique.
    expect(buildLoadFarm(TODAY)).toEqual(a)
    const ids = new Set<string>()
    for (const n of TABLE_NAMES) {
      for (const row of a[n] as { id: string; farmId?: string }[]) {
        expect(ids.has(row.id)).toBe(false)
        ids.add(row.id)
        if (n !== 'farms') expect(row.farmId).toBe(LOAD_FARM_ID)
      }
    }
    // Pen moves are the animals' current pens, so the list and the history agree.
    for (const m of a.penMoves) expect(a.animals.find((x) => x.id === m.targetId)?.penId).toBe(m.penId)
  })

  it('computes a sensible summary: 55 goats and one lot of about 490 birds on the farm', () => {
    const s = snapshotOf(TODAY)
    const f = computeFarm(s)
    expect(f.activeAnimals).toBe(55)
    expect(f.activeBatches).toBe(1)
    expect(f.activeBirds).toBeGreaterThan(480)
    expect(f.activeBirds).toBeLessThanOrEqual(500)
    expect(f.unallocatedFeedCost).toBe(0)
    expect(f.feedLoggedToday.morning).toBe(true)
    expect(f.feedLoggedToday.evening).toBe(false)
    const lot3 = f.targets.get('batch:load-batch-3')!
    expect(lot3.feedQtyKg).toBeGreaterThan(0)
    // Every active goat has a recent weight, so the sell signal can be judged.
    const signals = computeSellSignals(s)
    expect(signals.size).toBe(55)
    expect([...signals.values()].every((x) => x.verdict !== 'noData')).toBe(true)
    expect(entriesOn(s, TODAY).length).toBeGreaterThan(5)
  })

  it('seeds every table', async () => {
    await seedLoadFarm(TODAY)
    const counts: Record<string, number> = {}
    for (const n of TABLE_NAMES) counts[n] = await db.table(n).count()
    const a = buildLoadFarm(TODAY)
    for (const n of TABLE_NAMES) expect(counts[n]).toBe(a[n].length)
    expect((await db.farms.get(LOAD_FARM_ID))?.demo).toBe(true)
  })

  it('computes the farm summary in bounded time (PERF=1 prints the numbers)', () => {
    const s = snapshotOf(TODAY)
    const farm = timeIt(() => computeFarm(s))
    const sell = timeIt(() => computeSellSignals(s))
    const due = timeIt(() => allHealthDue(s))
    const stocks = timeIt(() => feedStocks(s))
    if ((globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.PERF) {
      console.log(
        `[perf] computeFarm ${farm.toFixed(1)} ms · computeSellSignals ${sell.toFixed(1)} ms · allHealthDue ${due.toFixed(1)} ms · feedStocks ${stocks.toFixed(1)} ms`,
      )
    }
    // Generous: the number to watch is the printed one; this only catches a blow-up.
    expect(farm).toBeLessThan(2000)
  })
})
