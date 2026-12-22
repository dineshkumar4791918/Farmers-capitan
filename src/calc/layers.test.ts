// The layers shape in numbers: 100 hens, four weeks of eggs, the feed they ate, and whether
// the eggs paid for it.

import { describe, expect, it } from 'vitest'
import { layerYear, layerYears, LAYING_WINDOW_DAYS } from './layers'
import { computeFarm } from './summary'
import { curveIdFor, NO_CURVE_ID, COBB500_ID } from './growthCurve'
import { addDays } from './dates'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Batch, type FeedLog, type OutputLog } from '../db/types'

const farmId = 'f1'
const rs = (r: number) => Math.round(r * 100)
const TODAY = '2026-09-24'
const d = (n: number) => addDays(TODAY, -n)

function flock(over: Partial<Batch> = {}): Batch {
  return {
    id: 'hens',
    farmId,
    name: 'Layers 1',
    species: 'chicken',
    kind: 'layer',
    entryDate: d(200),
    ageAtArrivalDays: 120,
    initialCount: 100,
    purchasePrice: rs(25000),
    penId: 'pen-1',
    status: 'active',
    ...over,
  }
}
/** Eggs every day of the window: 80 a day, sold at ₹6. */
function eggs(perDay = 80, days = LAYING_WINDOW_DAYS, price: number | null = rs(6)): OutputLog[] {
  return Array.from({ length: days }, (_, i) => ({
    id: `e-${i}`,
    farmId,
    date: d(i),
    targetType: 'batch' as const,
    targetId: 'hens',
    type: 'eggs' as const,
    qty: perDay,
    unit: 'count' as const,
    pricePerUnit: price ?? undefined,
    disposition: price ? ('sold' as const) : ('home' as const),
  }))
}
/** 12 kg of mash a day at ₹30: ₹360 a day, ₹10,080 over the window. */
function feed(days = LAYING_WINDOW_DAYS): FeedLog[] {
  return Array.from({ length: days }, (_, i) => ({
    id: `f-${i}`,
    farmId,
    date: d(i),
    session: 'morning' as const,
    feedItemId: 'mash',
    qty: 12,
    costAtLog: rs(360),
    targetType: 'batch' as const,
    targetId: 'hens',
  }))
}
function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'T',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
    },
    pens: [{ id: 'pen-1', farmId, name: 'Layer house' }],
    animals: [],
    batches: [flock()],
    batchEvents: [],
    feedItems: [{ id: 'mash', farmId, name: 'Layer mash', unit: 'kg' }],
    feedPurchases: [],
    feedLogs: feed(),
    weightLogs: [],
    outputLogs: eggs(),
    healthLogs: [],
    expenses: [],
    breedings: [],
    penMoves: [],
    cropTypes: [],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}
const yearOf = (s: Snapshot) => layerYear(s, s.batches[0], computeFarm(s).targets.get('batch:hens')!)

describe('a laying flock', () => {
  it('reads its laying rate over four weeks of hen-days', () => {
    const y = yearOf(snap())
    expect(y.henDays).toBe(100 * LAYING_WINDOW_DAYS)
    expect(y.eggs).toBe(80 * LAYING_WINDOW_DAYS)
    expect(y.layRate).toBeCloseTo(0.8, 6)
    expect(y.day).toBe(320) // 200 days here, 120 old on arrival
    expect(y.hens).toBe(100)
  })

  it('costs a dozen in feed and says the eggs pay for it', () => {
    const y = yearOf(snap())
    // ₹10,080 of mash over 2,240 eggs: ₹54 a dozen; 2,240 eggs at ₹6 are ₹13,440, 1.33× the feed.
    expect(y.feedCost).toBe(rs(10080))
    expect(y.feedPerDozen).toBeCloseTo(rs(54), 6)
    expect(y.eggPrice).toBe(rs(6))
    expect(y.eggValue).toBe(rs(13440))
    expect(y.verdict).toBe('paying')
    expect(y.eggsPerHen).toBeCloseTo(22.4, 6)
    expect(y.feedPerDozenLife).toBeCloseTo(rs(54), 6)
  })

  it('turns costing when the eggs are worth less than the feed, and asks for a price without one', () => {
    expect(yearOf(snap({ outputLogs: eggs(50) })).verdict).toBe('costing') // 1,400 eggs, ₹8,400 < ₹10,080
    const unpriced = yearOf(snap({ outputLogs: eggs(80, LAYING_WINDOW_DAYS, null) }))
    expect(unpriced.verdict).toBe('noData')
    expect(unpriced.noDataReason).toBe('noPrice')
    const none = yearOf(snap({ outputLogs: [] }))
    expect(none.noDataReason).toBe('noEggs')
    expect(none.layRate).toBe(0)
  })

  it("prices home-used eggs at what the sold ones fetched, over the flock's life if need be", () => {
    // Nothing sold this month; eggs sold at ₹5 two months ago set the price.
    const old: OutputLog = { ...eggs(100, 1)[0], id: 'old', date: d(60), pricePerUnit: rs(5) }
    const y = yearOf(snap({ outputLogs: [...eggs(80, LAYING_WINDOW_DAYS, null), old] }))
    expect(y.eggPrice).toBe(rs(5))
    expect(y.eggValue).toBe(rs(80 * LAYING_WINDOW_DAYS * 5))
  })

  it('counts the flock by its events, a dead hen laying nothing from the day it died', () => {
    const s = snap({ batchEvents: [{ id: 'ev', farmId, batchId: 'hens', date: d(13), type: 'died', count: 10 }] })
    const y = yearOf(s)
    expect(y.hens).toBe(90)
    expect(y.henDays).toBe(100 * 14 + 90 * 14)
  })

  it('is compared to no growth curve unless one is chosen, and is listed for Home', () => {
    expect(curveIdFor(flock())).toBe(NO_CURVE_ID)
    expect(curveIdFor(flock({ kind: undefined }))).toBe(COBB500_ID)
    expect(curveIdFor(flock({ growthCurveId: COBB500_ID }))).toBe(COBB500_ID)
    const s = snap()
    expect(layerYears(s, computeFarm(s).targets).map((y) => y.batch.id)).toEqual(['hens'])
    const closed = snap({ batches: [flock({ status: 'closed', closedDate: d(1) })] })
    expect(layerYears(closed, computeFarm(closed).targets)).toEqual([])
  })
})
