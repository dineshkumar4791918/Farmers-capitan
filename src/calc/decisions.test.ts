// The three decisions over the ledger (Deferred: decisions on top of the ledger), each on a
// farm small enough to check by hand.

import { describe, expect, it } from 'vitest'
import { gainPerRupeeByPen, moneyAlerts, rankByGroup } from './decisions'
import { computeFarm } from './summary'
import { computeSellSignals } from './sellSignal'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type FeedLog, type WeightLog } from '../db/types'

const farmId = 'f1'
const TODAY = '2026-09-24'
const rs = (r: number) => Math.round(r * 100)

function goat(id: string, over: Partial<Animal> = {}): Animal {
  return {
    id,
    farmId,
    tagNo: id,
    species: 'goat',
    sex: 'male',
    entryDate: '2026-03-01',
    entryType: 'purchased',
    purchasePrice: rs(5000),
    status: 'active',
    penId: 'p1',
    ...over,
  }
}
const weigh = (id: string, date: string, kg: number): WeightLog => ({
  id: `w-${id}-${date}`,
  farmId,
  date,
  targetType: 'animal',
  targetId: id,
  weightKg: kg,
  method: 'scale',
})
const fed = (id: string, target: string, date: string, qty: number, cost: number, pen = false): FeedLog => ({
  id,
  farmId,
  date,
  session: 'morning',
  feedItemId: 'maize',
  qty,
  costAtLog: cost,
  targetType: pen ? 'pen' : 'animal',
  targetId: target,
})

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'T',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
      marketRates: { goat: { perKgLive: rs(400), enteredOn: TODAY } },
    },
    pens: [
      { id: 'p1', farmId, name: 'Shed A' },
      { id: 'p2', farmId, name: 'Shed B' },
    ],
    animals: [],
    batches: [],
    batchEvents: [],
    feedItems: [
      { id: 'maize', farmId, name: 'Maize', unit: 'kg' },
      { id: 'bran', farmId, name: 'Bran', unit: 'kg' },
    ],
    feedPurchases: [],
    feedLogs: [],
    weightLogs: [],
    outputLogs: [],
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

describe('cull or buy again', () => {
  it('ranks sellers by what their goats earned, sold and standing alike', () => {
    const s = snap({
      animals: [
        goat('a', { source: 'Ramu', status: 'sold', exitDate: '2026-08-01', exitType: 'meat', exitPrice: rs(9000) }),
        goat('b', { source: 'Ramu' }),
        goat('c', { source: 'Market', status: 'sold', exitDate: '2026-08-01', exitType: 'meat', exitPrice: rs(5500) }),
        goat('d', { source: '' }),
      ],
    })
    const rows = rankByGroup(s, computeFarm(s).targets, 'source')
    // Market: +500 a head; Ramu: (+4,000 − 5,000) / 2 = −500; unrecorded: −5,000.
    expect(rows.map((r) => r.key)).toEqual(['Market', 'Ramu', ''])
    expect(rows[0].avgProfit).toBe(rs(500))
    expect(rows[1]).toMatchObject({ heads: 2, sold: 1, avgProfit: -rs(500) })
    expect(rows[2].avgProfit).toBe(-rs(5000))
  })
  it('leaves a palm out and groups by breed the same way', () => {
    const s = snap({
      animals: [goat('a', { breed: 'Boer' }), goat('p', { species: 'tree', kind: 'tree', breed: 'Boer' })],
    })
    const rows = rankByGroup(s, computeFarm(s).targets, 'breed')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ key: 'Boer', heads: 1 })
  })
})

describe('gain per rupee by pen', () => {
  it("adds each pen's gain and feed over the window, and names what it was fed", () => {
    const s = snap({
      animals: [goat('a', { penId: 'p1' }), goat('b', { penId: 'p1' }), goat('c', { penId: 'p2' })],
      weightLogs: [
        weigh('a', '2026-08-20', 20),
        weigh('a', '2026-09-20', 24),
        weigh('b', '2026-08-20', 20),
        weigh('b', '2026-09-20', 22),
        weigh('c', '2026-08-20', 20),
        weigh('c', '2026-09-20', 21),
      ],
      feedLogs: [
        fed('l1', 'p1', '2026-09-01', 30, rs(600), true), // ₹300 a head in shed A
        fed('l2', 'p2', '2026-09-01', 10, rs(200), true), // ₹200 in shed B
        { ...fed('l3', 'p1', '2026-09-02', 5, rs(100), true), feedItemId: 'bran' },
      ],
    })
    const rows = gainPerRupeeByPen(s, computeSellSignals(s))
    // Shed A: 6 kg for ₹700 = 0.86 kg per ₹100; shed B: 1 kg for ₹200 = 0.5.
    expect(rows.map((r) => r.name)).toEqual(['Shed A', 'Shed B'])
    expect(rows[0]).toMatchObject({ heads: 2, gainKg: 6, feedCost: rs(700), fed: ['Maize', 'Bran'] })
    expect(rows[0].kgPer100).toBeCloseTo(6 / 7, 6)
    expect(rows[1].kgPer100).toBeCloseTo(0.5, 6)
  })
  it('skips a goat without two weighings, and a pen with none', () => {
    const s = snap({ animals: [goat('a')], weightLogs: [weigh('a', '2026-09-20', 24)] })
    expect(gainPerRupeeByPen(s, computeSellSignals(s))).toEqual([])
  })
})

describe('money alerts', () => {
  const buy = (id: string, date: string, qty: number, cost: number, item = 'maize') => ({
    id,
    farmId,
    feedItemId: item,
    date,
    qty,
    totalCost: cost,
  })
  it('flags a feed bought 15% dearer this month than over the three months before', () => {
    const s = snap({
      feedPurchases: [
        buy('p1', '2026-06-10', 100, rs(2000)), // ₹20
        buy('p2', '2026-07-10', 100, rs(2200)), // ₹22
        buy('p3', '2026-09-10', 100, rs(2600)), // ₹26: 24% over ₹21
        buy('p4', '2026-06-10', 100, rs(1000), 'bran'),
        buy('p5', '2026-09-10', 100, rs(1100), 'bran'), // 10%: not flagged
      ],
    })
    const a = moneyAlerts(s)
    expect(a).toHaveLength(1)
    expect(a[0]).toMatchObject({ kind: 'feedPrice', name: 'Maize' })
    if (a[0].kind === 'feedPrice') expect(a[0].pct).toBeCloseTo((26 / 21 - 1) * 100, 6)
  })
  it('says nothing about an item with no purchases before this month', () => {
    expect(moneyAlerts(snap({ feedPurchases: [buy('p', '2026-09-10', 100, rs(2600))] }))).toEqual([])
  })
  it('counts deaths this month against last, animals and batches together, with what they cost', () => {
    const s = snap({
      animals: [
        goat('a', { status: 'dead', exitDate: '2026-09-05', exitType: 'dead' }),
        goat('b', { status: 'dead', exitDate: '2026-08-20', exitType: 'dead' }),
      ],
      batches: [
        {
          id: 'lot',
          farmId,
          name: 'Lot',
          species: 'chicken',
          entryDate: '2026-08-01',
          initialCount: 100,
          purchasePrice: rs(5000),
          status: 'active',
        },
      ],
      batchEvents: [{ id: 'e', farmId, batchId: 'lot', date: '2026-09-10', type: 'died', count: 4 }],
    })
    const a = moneyAlerts(s)
    expect(a).toEqual([{ kind: 'deaths', count: 5, lastMonth: 1, value: rs(5000) + rs(200) }])
    // Fewer than last month and fewer than three: not worth a row.
    const quiet = snap({
      animals: [
        goat('a', { status: 'dead', exitDate: '2026-09-05', exitType: 'dead' }),
        goat('b', { status: 'dead', exitDate: '2026-08-20', exitType: 'dead' }),
        goat('c', { status: 'dead', exitDate: '2026-08-21', exitType: 'dead' }),
      ],
    })
    expect(moneyAlerts(quiet)).toEqual([])
  })
})
