// Item 17's done line in numbers: two acres of CO-4 with seed, water and labour and forty
// cuttings over a year prices the grass per kg; a goat fed that grass shows the cost in its feed
// cost and its FCR moves accordingly. The price flows end to end through computeFarm.

import { describe, expect, it } from 'vitest'
import { fodderInto, fodderLotCost, grownFeed, grownPurchases, isGrownItem } from './fodder'
import { feedStocks, grownCosts } from './feed'
import { computeFarm } from './summary'
import { computeSellSignals } from './sellSignal'
import { addDays } from './dates'
import type { Snapshot } from './snapshot'
import {
  DEFAULT_SPECIES_WEIGHTS,
  type Animal,
  type Batch,
  type CropType,
  type Expense,
  type FeedLog,
  type OutputLog,
} from '../db/types'

const farmId = 'f1'
const rs = (rupees: number) => Math.round(rupees * 100)
const TODAY = '2026-09-18'
const d = (n: number) => addDays(TODAY, -n)

/** CO-4 hybrid napier: a fodder crop whose cuttings go into the "Green grass" feed item. */
const CO4: CropType = {
  id: 'ct-co4',
  farmId,
  name: 'CO-4 grass',
  nameTa: 'CO-4 புல்',
  shape: 'fodder',
  unit: 'kg',
  feedItemId: 'grass',
}

/** Two acres planted a year ago; the slips and the planting cost ₹4,000. */
function lot(over: Partial<Batch> = {}): Batch {
  return {
    id: 'lot-1',
    farmId,
    name: 'CO-4 east field',
    species: 'crop',
    kind: 'crop',
    cropTypeId: CO4.id,
    entryDate: d(365),
    initialCount: 1,
    areaPlanted: 2,
    areaUnit: 'acre',
    purchasePrice: rs(4000),
    penId: 'field-1',
    status: 'active',
    ...over,
  }
}

/** Forty cuttings of 150 kg, one every nine days from the sixth week. */
function cuttings(disposition: (i: number) => OutputLog['disposition'] = () => 'fed_back'): OutputLog[] {
  return Array.from({ length: 40 }, (_, i) => ({
    id: `cut-${i + 1}`,
    farmId,
    date: d(365 - 45 - i * 8),
    targetType: 'batch' as const,
    targetId: 'lot-1',
    type: 'harvest' as const,
    qty: 150,
    unit: 'kg',
    disposition: disposition(i),
    ...(disposition(i) === 'sold' ? { pricePerUnit: rs(2) } : {}),
  }))
}

/** ₹6,000 of water over the year and ₹8,000 of cutting labour. */
const BILLS: Expense[] = [
  {
    id: 'e-water',
    farmId,
    targetType: 'batch',
    targetId: 'lot-1',
    category: 'water',
    amount: rs(6000),
    periodStart: d(365),
    periodEnd: d(1),
  },
  {
    id: 'e-labour',
    farmId,
    targetType: 'batch',
    targetId: 'lot-1',
    category: 'labour',
    amount: rs(8000),
    periodStart: d(365),
    periodEnd: d(1),
  },
]

/** A goat bought 100 days ago, weighed at 20 kg then, 26 kg last week. */
const GOAT: Animal = {
  id: 'goat-1',
  farmId,
  tagNo: 'G1',
  species: 'goat',
  sex: 'female',
  entryDate: d(100),
  entryType: 'purchased',
  purchasePrice: rs(5000),
  penId: 'shed-1',
  status: 'active',
}

/** Sixty kg of grass to the goat over the last month, logged on a worker's phone (no price). */
function fed(qty = 60, over: Partial<FeedLog> = {}): FeedLog {
  return {
    id: `feed-${qty}`,
    farmId,
    date: d(20),
    session: 'morning',
    feedItemId: 'grass',
    qty,
    targetType: 'animal',
    targetId: 'goat-1',
    ...over,
  }
}

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'Test',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
      keeps: 'both',
    },
    pens: [
      { id: 'field-1', farmId, name: 'East field', kind: 'plot', area: 2, areaUnit: 'acre' },
      { id: 'shed-1', farmId, name: 'Shed' },
    ],
    animals: [GOAT],
    batches: [lot()],
    batchEvents: [],
    feedItems: [{ id: 'grass', farmId, name: 'Green grass', unit: 'kg', category: 'feed' }],
    feedPurchases: [],
    feedLogs: [fed()],
    weightLogs: [
      { id: 'w1', farmId, date: d(90), targetType: 'animal', targetId: 'goat-1', weightKg: 20, method: 'scale' },
      { id: 'w2', farmId, date: d(6), targetType: 'animal', targetId: 'goat-1', weightKg: 26, method: 'scale' },
    ],
    outputLogs: cuttings(),
    healthLogs: [],
    expenses: BILLS,
    breedings: [],
    penMoves: [],
    cropTypes: [CO4],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}

const target = (s: Snapshot, key: string) => computeFarm(s).targets.get(key)!

describe('two acres of CO-4', () => {
  it('links the crop to the feed item its cuttings go into', () => {
    const s = snap()
    expect(fodderInto(s)).toEqual(new Map([['ct-co4', 'grass']]))
    expect(isGrownItem(s, 'grass')).toBe(true)
    expect(isGrownItem(s, 'maize')).toBe(false)
    // A fodder type with nowhere to go feeds nothing back.
    const unlinked = snap({ cropTypes: [{ ...CO4, feedItemId: undefined }] })
    expect(fodderInto(unlinked).size).toBe(0)
    expect(computeFarm(unlinked).grownPurchases).toEqual([])
  })

  it('prices the grass per kilo on everything the lot cost, planting included', () => {
    const s = snap()
    const c = fodderLotCost(s, s.batches[0], target(s, 'batch:lot-1'))
    expect(c.kgCut).toBe(6000) // 40 × 150 kg
    expect(c.kgFed).toBe(6000)
    expect(c.cost).toBe(rs(18000)) // ₹4,000 slips + ₹6,000 water + ₹8,000 labour
    expect(c.perKg).toBeCloseTo(rs(3), 6) // ₹3 a kg
    const g = grownFeed(s, computeFarm(s).targets).get('grass')!
    expect(g.lots).toHaveLength(1)
    expect(g.perKg).toBeCloseTo(rs(3), 6)
  })

  it('turns each cutting fed back into a purchase of the feed item on the day it was cut', () => {
    const s = snap()
    const bought = grownPurchases(s, computeFarm(s).targets)
    expect(bought).toHaveLength(40)
    expect(bought.every((p) => p.feedItemId === 'grass' && p.qty === 150 && p.totalCost === rs(450))).toBe(true)
    expect(bought[0].id).toBe('grown:cut-1')
    expect(bought[0].date).toBe(d(365 - 45))
    expect(computeFarm(s).grownPurchases).toEqual(bought)
  })

  it('carries the cost into the goat: ₹180 of feed for 60 kg, and an FCR of 10', () => {
    const s = snap()
    const goat = target(s, 'animal:goat-1')
    expect(goat.feedQtyKg).toBe(60)
    expect(goat.feedCost).toBe(rs(180)) // 60 kg at ₹3
    expect(goat.weightGainedKg).toBe(6)
    expect(goat.fcr).toBeCloseTo(10, 6) // 60 kg of grass for 6 kg of goat
    expect(goat.costBeforeShared).toBe(rs(5000 + 180))
    // The lot itself is unchanged by the second pass: grass eats fertiliser, not grass.
    const lotSum = target(s, 'batch:lot-1')
    expect(lotSum.feedCost).toBe(0)
    expect(lotSum.costBeforeShared + lotSum.sharedExpense).toBe(rs(18000))
    // And the sell signal prices the same feed the same way.
    const sig = computeSellSignals(s, [...s.feedPurchases, ...computeFarm(s).grownPurchases]).get('goat-1')!
    expect(sig.feedCost).toBe(rs(180))
  })

  it('moves the FCR with the grass, and the feed cost with the water bill', () => {
    // Twice the grass for the same gain: FCR doubles, feed cost doubles.
    const more = snap({ feedLogs: [fed(120)] })
    const g2 = target(more, 'animal:goat-1')
    expect(g2.fcr).toBeCloseTo(20, 6)
    expect(g2.feedCost).toBe(rs(360))
    // A water bill that arrives later reprices every kilo already fed: ₹24,000 / 6,000 kg = ₹4.
    const wetter = snap({ expenses: [...BILLS, { ...BILLS[0], id: 'e-water-2', amount: rs(6000) }] })
    expect(target(wetter, 'animal:goat-1').feedCost).toBe(rs(240))
  })

  it('shares the cost over cuttings sold as well as fed, but only the fed ones become stock', () => {
    // Every fourth cutting sold to a neighbour at ₹2.
    const s = snap({ outputLogs: cuttings((i) => (i % 4 === 3 ? 'sold' : 'fed_back')) })
    const c = fodderLotCost(s, s.batches[0], target(s, 'batch:lot-1'))
    expect(c.kgCut).toBe(6000)
    expect(c.kgFed).toBe(4500)
    expect(c.perKg).toBeCloseTo(rs(3), 6) // the sold grass drew on the same water
    expect(computeFarm(s).grownPurchases).toHaveLength(30)
    expect(target(s, 'animal:goat-1').feedCost).toBe(rs(180))
    // The lot earned ₹3,000 on the ten cuttings sold.
    expect(target(s, 'batch:lot-1').revenue).toBe(rs(3000))
  })

  it('counts a cutting put in store as hay or silage as feed stock, priced the same', () => {
    // Every fourth cutting baled and stored; the rest fed fresh. All forty are feed.
    const s = snap({ outputLogs: cuttings((i) => (i % 4 === 3 ? 'stored' : 'fed_back')) })
    const c = fodderLotCost(s, s.batches[0], target(s, 'batch:lot-1'))
    expect(c.kgFed).toBe(6000)
    expect(computeFarm(s).grownPurchases).toHaveLength(40)
    expect(feedStocks(s, computeFarm(s).grownPurchases).find((x) => x.item.id === 'grass')!.stockQty).toBe(5940)
    expect(target(s, 'animal:goat-1').feedCost).toBe(rs(180))
  })

  it('puts the grass in stock at what it cost, blended with any that was bought', () => {
    const s = snap()
    const grown = computeFarm(s).grownPurchases
    let st = feedStocks(s, grown).find((x) => x.item.id === 'grass')!
    expect(st.grownQty).toBe(6000)
    expect(st.stockQty).toBe(5940) // 6,000 cut − 60 fed
    expect(st.costPerUnit).toBe(rs(3))
    // Without the grown cost the stock is still right; only the price waits.
    st = feedStocks(s).find((x) => x.item.id === 'grass')!
    expect(st.stockQty).toBe(5940)
    expect(st.costPerUnit).toBe(0)
    // 1,000 kg bought at ₹5 alongside 6,000 grown at ₹3: ₹23,000 over 7,000 kg.
    const mixed = snap({
      feedPurchases: [{ id: 'buy', farmId, feedItemId: 'grass', date: d(30), qty: 1000, totalCost: rs(5000) }],
    })
    const g = grownCosts(computeFarm(mixed).grownPurchases)
    expect(g.get('grass')).toEqual({ qty: 6000, cost: rs(18000) })
    st = feedStocks(mixed, computeFarm(mixed).grownPurchases).find((x) => x.item.id === 'grass')!
    expect(st.stockQty).toBe(6940)
    expect(st.costPerUnit).toBe(Math.round(rs(23000) / 7000))
  })

  it('prices nothing on a phone that holds no costs, and never divides by nothing', () => {
    // A worker's phone: the server strips the planting price and sends no expenses.
    const worker = snap({ batches: [lot({ purchasePrice: undefined as unknown as number })], expenses: [] })
    const f = computeFarm(worker)
    expect(f.grownPurchases).toHaveLength(40)
    expect(f.grownPurchases.every((p) => p.totalCost === 0)).toBe(true)
    expect(f.targets.get('animal:goat-1')!.feedCost).toBe(0)
    // A lot that has cut nothing yet has a cost and no price.
    const young = snap({ outputLogs: [] })
    const c = fodderLotCost(young, young.batches[0], target(young, 'batch:lot-1'))
    expect(c.perKg).toBeUndefined()
    expect(computeFarm(young).grownPurchases).toEqual([])
  })
})
