import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, TABLE_NAMES } from './db'
import { buildLoadFarm, LOAD_FARM_ID, seedLoadFarm } from './loadSeed'
import { computeFarm } from '../calc/summary'
import { fodderLotCost } from '../calc/fodder'
import { cropSeasons } from '../calc/crop'
import { rankPalms } from '../calc/standing'
import { computeSellSignals } from '../calc/sellSignal'
import { allHealthDue } from '../calc/healthSchedule'
import { feedStocks } from '../calc/feed'
import { entriesOn } from './logs'
import type { Snapshot } from '../calc/snapshot'
import { productBook } from '../calc/products'
import { TABLE_SCHEMAS } from './schema'
import * as v from 'valibot'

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
    expect(a.pens).toHaveLength(8) // six for the animals, two plots (item 15)
    expect(a.pens.filter((p) => p.kind === 'plot')).toHaveLength(2)
    expect(a.animals.filter((x) => x.kind !== 'tree')).toHaveLength(80)
    expect(a.animals.filter((x) => x.status === 'sold')).toHaveLength(25)
    expect(a.animals.filter((x) => x.status === 'sold').every((x) => x.exitWeightKg! > 0 && x.exitPrice! > 0)).toBe(
      true,
    )
    // Three broiler lots, three seasons of a crop and a grove: batches of three kinds.
    const flockRows = a.batches.filter((b) => !b.kind)
    expect(flockRows).toHaveLength(3)
    expect(flockRows.filter((b) => b.status === 'closed')).toHaveLength(2)
    expect(a.batches.filter((b) => b.kind === 'crop')).toHaveLength(4) // three seasons and the CO-4 lot (item 17)
    expect(a.batches.filter((b) => b.kind === 'crop' && b.status === 'active')).toHaveLength(2)
    expect(a.batches.filter((b) => b.kind === 'grove')).toHaveLength(1)
    expect(a.cropTypes).toHaveLength(5) // three seasons, the coconut (item 16) and CO-4 (item 17)
    expect(a.cropTypes.find((c) => c.shape === 'fodder')!.feedItemId).toBe('load-feed-co4')
    // The grove: 60 palms, eight rounds of nuts, one copra sale and four tagged trees.
    expect(a.batches.find((b) => b.kind === 'grove')!.initialCount).toBe(60)
    expect(a.animals.filter((x) => x.kind === 'tree')).toHaveLength(4)
    expect(a.outputLogs.filter((o) => o.targetId === 'load-grove')).toHaveLength(9)
    // Two season harvests, nine rounds off the grove and one off each tagged palm.
    expect(a.outputLogs.filter((o) => o.type === 'harvest')).toHaveLength(22) // and seven cuttings of grass
    expect(a.outputLogs.filter((o) => o.disposition === 'fed_back')).toHaveLength(7)
    expect(a.feedItems).toHaveLength(11) // eight feeds, two crop inputs and the grass the farm grows
    expect(a.feedItems.filter((f) => f.kind === 'ration')).toHaveLength(2)
    expect(a.feedItems.filter((f) => f.category === 'fertilizer')).toHaveLength(2)
    expect(a.feedPurchases).toHaveLength(32)
    expect(a.feedLogs.length).toBeGreaterThan(2000)
    expect(a.feedLogs.length).toBeLessThan(2400)
    expect(a.weightLogs.length).toBeGreaterThan(1800)
    expect(a.weightLogs.length).toBeLessThan(2400)
    expect(a.healthLogs.length).toBeGreaterThanOrEqual(36)
    expect(a.expenses).toHaveLength(46) // forty, ploughing for each season, climbing for the grove, water and cutting for the grass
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

  it('the load farm has three products and three years of daily batches', () => {
    const a = buildLoadFarm(TODAY)
    expect(a.farms[0].makesProducts).toBe(true)
    const [milk, harvest, second] = a.products
    expect(a.products).toHaveLength(3)
    expect(milk.rawType).toBe('milk')
    expect(harvest).toMatchObject({ rawType: 'harvest', rawCropTypeId: 'load-crop-groundnut' })
    expect(second).toMatchObject({ rawType: 'product', rawProductId: harvest.id })
    for (const p of a.products) {
      const logs = a.productLogs.filter((l) => l.productId === p.id)
      const made = logs.filter((l) => l.type === 'made')
      expect(new Set(made.map((l) => l.date)).size).toBe(3 * 365)
      expect(made).toHaveLength(3 * 365)
      expect(made.every((l) => (l.inputs?.length ?? 0) > 0)).toBe(true)
      expect(logs.filter((l) => l.type === 'sold')).toHaveLength(365)
    }
    for (const p of a.products) expect(v.safeParse(TABLE_SCHEMAS.products, p).issues).toBeUndefined()
    for (const l of a.productLogs) expect(v.safeParse(TABLE_SCHEMAS.productLogs, l).issues).toBeUndefined()

    // Milk is logged and kept, so a recent batch of each has a cost and the ledger is really worked.
    const s = snapshotOf(TODAY)
    const book = productBook(s, { full: { s, f: computeFarm(s) } })
    for (const p of a.products) {
      const state = book.byId.get(p.id)!
      expect(state.qty, p.name).toBeGreaterThan(0)
      expect(state.batches.at(-1)!.known, p.name).toBe(true)
    }
    // Three years of batches validated and priced: seconds on a loaded runner.
  }, 60_000)

  it('computes a sensible summary: 55 goats and one lot of about 490 birds on the farm', () => {
    const s = snapshotOf(TODAY)
    const f = computeFarm(s)
    expect(f.activeAnimals).toBe(55)
    expect(f.activeBatches).toBe(1)
    expect(f.activeBirds).toBeGreaterThan(480)
    expect(f.activeBirds).toBeLessThanOrEqual(500)
    expect(f.unallocatedFeedCost).toBe(0)
    // The crops (item 15): three seasons, one still growing, and the two that were sold each
    // priced per unit off their own inputs. The animals still carry the farm-wide bills alone.
    expect(f.activeCrops).toBe(3) // the maize still growing, the coconut grove and the CO-4 lot
    // The loop (item 17): the grass is priced off the lot and shed A's weekly feed of it carries
    // that price, so nothing the shed ate is unpriced.
    expect(f.grownPurchases).toHaveLength(7)
    expect(f.grownPurchases.every((p) => p.feedItemId === 'load-feed-co4' && p.totalCost > 0)).toBe(true)
    // The lot's own cost is urea off the north field and its water and cutting bills, the same in
    // both passes, and what a kilo of its grass cost is what shed A's feed of it is priced at.
    const co4 = fodderLotCost(
      s,
      s.batches.find((b) => b.id === 'load-lot-co4')!,
      f.targets.get('batch:load-lot-co4')!,
    )
    expect(co4.kgFed).toBe(co4.kgCut)
    expect(co4.perKg).toBeGreaterThan(0)
    expect(f.grownPurchases.reduce((a, p) => a + p.totalCost, 0)).toBeCloseTo(co4.cost, -2)
    expect(f.activePalms).toBe(64) // sixty in the grove and four tagged
    const ranked = rankPalms(s, f.targets)
    expect(ranked.map((r) => r.year.name)).toEqual(['P-04', 'P-03', 'P-02', 'P-01'])
    expect(ranked.filter((r) => r.weak).map((r) => r.year.name)).toEqual(['P-04'])
    const seasons = cropSeasons(s, f.targets)
    expect(seasons).toHaveLength(4) // three seasons and the CO-4 lot, which is a season of grass
    const groundnut = seasons.find((c) => c.lot.id === 'load-lot-groundnut')!
    expect(groundnut.harvestedQty).toBe(800)
    expect(groundnut.costPerUnit).toBeGreaterThan(0)
    expect(groundnut.profit).toBeGreaterThan(0)
    expect(f.targets.get('batch:load-lot-groundnut')!.sharedExpense).toBe(0)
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
