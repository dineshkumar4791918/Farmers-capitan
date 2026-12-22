import { describe, expect, it } from 'vitest'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type FeedItem, type FeedLog } from '../db/types'
import {
  batchDryKg,
  dryEquivalentKg,
  dryPerUnit,
  dryPerWetKg,
  feedLogDryKg,
  ingredientShares,
  rationCost,
  rationCostPerDryKg,
  rationLogCost,
} from './ration'
import { feedCoster, feedStocks } from './feed'
import { feedUsage } from './reports'
import { computeFarm } from './summary'
import { computeSellSignals } from './sellSignal'

const farmId = 'f1'
const corn: FeedItem = { id: 'corn', farmId, name: 'Corn', unit: 'kg' }
const millet: FeedItem = { id: 'millet', farmId, name: 'Millet', unit: 'kg' }
const hay: FeedItem = { id: 'hay', farmId, name: 'Hay', unit: 'bundle' }
/** The worked example: 10 kg corn + 5 kg millet dry yield 27 kg wet; one bucket is 3 kg wet. */
const sprouted: FeedItem = {
  id: 'sprout',
  farmId,
  name: 'Sprouted grain',
  unit: 'bucket',
  kind: 'ration',
  recipe: [
    { feedItemId: 'corn', dryKg: 10 },
    { feedItemId: 'millet', dryKg: 5 },
  ],
  yieldWetKg: 27,
  unitWetKg: 3,
}
/** Corn ₹30/kg, millet ₹40/kg. */
const purchases = [
  { id: 'pc', farmId, feedItemId: 'corn', date: '2026-03-01', qty: 100, totalCost: 300000 },
  { id: 'pm', farmId, feedItemId: 'millet', date: '2026-03-01', qty: 50, totalCost: 200000 },
]
const goat: Animal = {
  id: 'g1',
  farmId,
  tagNo: 'G-1',
  species: 'goat',
  sex: 'male',
  entryDate: '2026-03-01',
  entryType: 'purchased',
  purchasePrice: 500000,
  status: 'active',
}
function bucketLog(id: string, qty: number, date = '2026-03-20', extra: Partial<FeedLog> = {}): FeedLog {
  return {
    id,
    farmId,
    date,
    session: 'morning',
    feedItemId: 'sprout',
    qty,
    targetType: 'animal',
    targetId: 'g1',
    ...extra,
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
    },
    pens: [],
    animals: [goat],
    batches: [],
    batchEvents: [],
    feedItems: [corn, millet, hay, sprouted],
    feedPurchases: purchases,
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
    today: '2026-03-30',
    ...over,
  }
}

const ONE_BUCKET_DRY = (3 * 15) / 27 // 1.6667
const PER_DRY_KG = (10 / 15) * 3000 + (5 / 15) * 4000 // 3333.33 paise
/** Cost of n buckets, rounded once as the coster does. */
const bucketsCost = (n: number) => Math.round(n * ONE_BUCKET_DRY * PER_DRY_KG)
const ONE_BUCKET_COST = bucketsCost(1) // 5556

describe('ration arithmetic (worked example from the plan)', () => {
  it('one bucket of 3 kg wet is 1.667 kg dry', () => {
    expect(batchDryKg(sprouted)).toBe(15)
    expect(dryPerWetKg(sprouted)).toBeCloseTo(15 / 27, 6)
    expect(dryPerUnit(sprouted)).toBeCloseTo(1.6667, 3)
    expect(dryEquivalentKg(sprouted, 1)).toBeCloseTo(1.6667, 3)
    expect(dryEquivalentKg(sprouted, 2)).toBeCloseTo(3.3333, 3)
    expect(dryEquivalentKg(sprouted, 0)).toBe(0)
  })

  it('splits the dry kg across ingredients in recipe proportion', () => {
    const shares = ingredientShares(sprouted, dryEquivalentKg(sprouted, 1))
    expect(shares.map((x) => x.feedItemId)).toEqual(['corn', 'millet'])
    expect(shares[0].dryKg).toBeCloseTo(1.1111, 3)
    expect(shares[1].dryKg).toBeCloseTo(0.5556, 3)
  })

  it('prices a bucket as 1.111 kg corn + 0.556 kg millet', () => {
    const s = snap()
    expect(rationCostPerDryKg(s, sprouted)).toBeCloseTo((10 / 15) * 3000 + (5 / 15) * 4000, 3)
    expect(rationLogCost(s, sprouted, 1)).toBe(ONE_BUCKET_COST)
    expect(rationLogCost(s, sprouted, 1)).toBe(Math.round(1.1111 * 3000 + 0.5556 * 4000))
    expect(rationCost(s, sprouted).perUnit).toBe(ONE_BUCKET_COST)
    expect(rationCost(s, sprouted).uncosted).toEqual([])
  })

  it('a ration logged in kg uses wet kg directly: 3 kg wet = 1.667 kg dry', () => {
    const inKg: FeedItem = { ...sprouted, id: 'sprout-kg', unit: 'kg', unitWetKg: undefined }
    expect(dryPerUnit(inKg)).toBeCloseTo(15 / 27, 6)
    expect(dryEquivalentKg(inKg, 3)).toBeCloseTo(ONE_BUCKET_DRY, 4)
    expect(feedLogDryKg(snap({ feedItems: [corn, millet, inKg] }), { feedItemId: 'sprout-kg', qty: 3 })).toBeCloseTo(
      ONE_BUCKET_DRY,
      4,
    )
  })

  it('an ingredient never bought counts as 0 and is flagged', () => {
    const s = snap({ feedPurchases: purchases.filter((p) => p.feedItemId === 'corn') })
    const c = rationCost(s, sprouted)
    expect(c.perDryKg).toBeCloseTo((10 / 15) * 3000, 3)
    expect(c.uncosted).toEqual(['millet'])
    expect(rationLogCost(s, sprouted, 1)).toBe(Math.round(ONE_BUCKET_DRY * (10 / 15) * 3000))
  })

  it('is 0 without a yield or a unit weight, never NaN', () => {
    expect(dryEquivalentKg({ ...sprouted, yieldWetKg: undefined }, 1)).toBe(0)
    expect(dryEquivalentKg({ ...sprouted, unitWetKg: undefined }, 1)).toBe(0)
    expect(ingredientShares({ ...sprouted, recipe: [] }, 2)).toEqual([])
  })

  it('feedLogDryKg: kg items count their qty, bundles 0, rations their dry kg', () => {
    const s = snap()
    expect(feedLogDryKg(s, { feedItemId: 'corn', qty: 2 })).toBe(2)
    expect(feedLogDryKg(s, { feedItemId: 'hay', qty: 2 })).toBe(0)
    expect(feedLogDryKg(s, { feedItemId: 'sprout', qty: 1 })).toBeCloseTo(ONE_BUCKET_DRY, 4)
    expect(feedLogDryKg(s, { feedItemId: 'nope', qty: 1 })).toBe(0)
  })
})

describe('ration stock and cost in the feed engine', () => {
  it('one bucket drops corn stock by 1.111 kg and millet by 0.556 kg', () => {
    const s = snap({ feedLogs: [bucketLog('l1', 1)] })
    const st = feedStocks(s)
    const of = (id: string) => st.find((x) => x.item.id === id)!
    expect(of('corn').stockQty).toBeCloseTo(100 - 1.1111, 3)
    expect(of('millet').stockQty).toBeCloseTo(50 - 0.5556, 3)
    expect(of('corn').usedQty).toBeCloseTo(1.1111, 3)
    // The ration itself is made to order: no stock, no days left, usage in buckets, cost per bucket.
    expect(of('sprout')).toMatchObject({
      purchasedQty: 0,
      usedQty: 1,
      stockQty: 0,
      daysLeft: null,
      costPerUnit: ONE_BUCKET_COST,
    })
    expect(of('corn').dailyUsage).toBeCloseTo(1.1111 / 14, 3)
  })

  it('deducts across several logs, mixed with a direct corn log', () => {
    const s = snap({
      feedLogs: [
        bucketLog('l1', 1, '2026-03-20'),
        bucketLog('l2', 2, '2026-03-21'),
        {
          id: 'l3',
          farmId,
          date: '2026-03-22',
          session: 'evening',
          feedItemId: 'corn',
          qty: 4,
          targetType: 'animal',
          targetId: 'g1',
        },
      ],
    })
    const st = feedStocks(s)
    expect(st.find((x) => x.item.id === 'corn')!.stockQty).toBeCloseTo(100 - 3 * 1.1111 - 4, 3)
    expect(st.find((x) => x.item.id === 'millet')!.stockQty).toBeCloseTo(50 - 3 * 0.5556, 3)
    expect(st.find((x) => x.item.id === 'sprout')!.usedQty).toBe(3)
  })

  it('the coster keeps costAtLog and prices a worker log from the ingredients on the log date', () => {
    const s = snap({
      feedPurchases: [
        ...purchases,
        // Corn gets dearer after the log date: the log is priced at the earlier average.
        { id: 'pc2', farmId, feedItemId: 'corn', date: '2026-03-25', qty: 100, totalCost: 500000 },
      ],
    })
    const costOf = feedCoster(s)
    expect(costOf(bucketLog('w', 1))).toBe(ONE_BUCKET_COST)
    expect(costOf(bucketLog('w2', 1, '2026-03-26'))).toBe(
      Math.round(ONE_BUCKET_DRY * ((10 / 15) * 4000 + (5 / 15) * 4000)),
    )
    expect(costOf(bucketLog('o', 1, '2026-03-20', { costAtLog: 1234 }))).toBe(1234)
    expect(costOf(bucketLog('none', 1, '2026-03-20', { feedItemId: 'sprout-unknown' }))).toBe(0)
  })
})

describe('rations in reports, summary and the sell signal', () => {
  it('feed usage shows buckets and their dry kg', () => {
    const s = snap({
      feedLogs: [
        bucketLog('l1', 1),
        bucketLog('l2', 2, '2026-03-21'),
        {
          id: 'l3',
          farmId,
          date: '2026-03-22',
          session: 'evening',
          feedItemId: 'hay',
          qty: 2,
          targetType: 'animal',
          targetId: 'g1',
        },
      ],
    })
    const rows = feedUsage(s, '2026-03-01', '2026-03-30')
    const r = rows.find((x) => x.itemId === 'sprout')!
    expect(r).toMatchObject({ unit: 'bucket', qty: 3, ration: true, cost: ONE_BUCKET_COST + bucketsCost(2) })
    expect(r.dryKg).toBeCloseTo(3 * ONE_BUCKET_DRY, 3)
    expect(rows.find((x) => x.itemId === 'hay')).toMatchObject({ qty: 2, dryKg: 0, ration: false })
  })

  it('summary feedQtyKg and FCR use the dry-equivalent kg', () => {
    const s = snap({
      feedLogs: [bucketLog('l1', 1, '2026-03-10', { costAtLog: ONE_BUCKET_COST }), bucketLog('l2', 2, '2026-03-20')],
      weightLogs: [
        { id: 'w1', farmId, date: '2026-03-01', targetType: 'animal', targetId: 'g1', weightKg: 20, method: 'scale' },
        { id: 'w2', farmId, date: '2026-03-30', targetType: 'animal', targetId: 'g1', weightKg: 22, method: 'scale' },
      ],
    })
    const g = computeFarm(s).targets.get('animal:g1')!
    expect(g.feedQtyKg).toBeCloseTo(3 * ONE_BUCKET_DRY, 3)
    expect(g.feedCost).toBe(ONE_BUCKET_COST + bucketsCost(2))
    expect(g.fcr).toBeCloseTo((3 * ONE_BUCKET_DRY) / 2, 3)
  })

  it('the sell-signal window prices a ration log logged without a cost', () => {
    const s = snap({
      farm: {
        id: farmId,
        name: 'Test',
        currency: 'INR',
        language: 'en',
        speciesWeights: DEFAULT_SPECIES_WEIGHTS,
        createdAt: '',
        marketRates: { goat: { perKgLive: 45000, enteredOn: '2026-03-20' } },
      },
      feedLogs: [bucketLog('in', 2, '2026-03-15'), bucketLog('out', 5, '2026-02-20')],
      weightLogs: [
        { id: 'w1', farmId, date: '2026-02-28', targetType: 'animal', targetId: 'g1', weightKg: 20, method: 'scale' },
        { id: 'w2', farmId, date: '2026-03-30', targetType: 'animal', targetId: 'g1', weightKg: 22, method: 'scale' },
      ],
    })
    const sig = computeSellSignals(s).get('g1')!
    expect(sig.feedCost).toBe(bucketsCost(2))
    expect(sig.gainKg).toBe(2)
    expect(sig.feedCostPerKg).toBeCloseTo(bucketsCost(2) / 2, 6)
    expect(sig.verdict).toBe('paying')
  })
})
