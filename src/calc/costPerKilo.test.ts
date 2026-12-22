import { describe, expect, it } from 'vitest'
import {
  costPerKilo,
  farmFeedRate,
  hasCostPerKilo,
  projectTo,
  saleFigures,
  salePriceFor,
  saleWeightFor,
  soldKilos,
} from './costPerKilo'
import { computeFarm } from './summary'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Batch, type Expense, type FeedLog, type WeightLog } from '../db/types'

const farmId = 'f1'
const today = '2026-09-16'
/** Entered 24 days before today with 200 chicks bought for ₹4,500. */
function chicks(extra: Partial<Batch> = {}): Batch {
  return {
    id: 'b1',
    farmId,
    name: 'Lot 3',
    species: 'chicken',
    entryDate: '2026-08-23',
    initialCount: 200,
    purchasePrice: 450000,
    status: 'active',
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
    animals: [],
    batches: [chicks()],
    batchEvents: [],
    feedItems: [],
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
    today,
    ...over,
  }
}
function weigh(date: string, kg: number): WeightLog {
  return {
    id: `w${date}`,
    farmId,
    date,
    targetType: 'batch',
    targetId: 'b1',
    weightKg: kg,
    method: 'scale',
    sampleSize: 10,
  }
}
/** 150 kg of starter logged to the batch for ₹7,500 → ₹50 per kg. */
function feed150(): FeedLog {
  return {
    id: 'l1',
    farmId,
    date: '2026-09-10',
    session: 'morning',
    feedItemId: 'fi1',
    qty: 150,
    costAtLog: 750000,
    targetType: 'batch',
    targetId: 'b1',
  }
}
const starter = { id: 'fi1', farmId, name: 'Starter', unit: 'kg' as const }

/** The worked sample: 195 birds (5 died) at 0.9 kg, ₹4,500 chicks + ₹7,500 feed = ₹12,000 to date. */
function sample(over: Partial<Snapshot> = {}): Snapshot {
  return snap({
    feedItems: [starter],
    feedLogs: [feed150()],
    batchEvents: [{ id: 'e1', farmId, batchId: 'b1', date: '2026-09-01', type: 'died', count: 5 }],
    weightLogs: [weigh('2026-09-13', 0.9)],
    ...over,
  })
}
function calc(s: Snapshot) {
  const sum = computeFarm(s).targets.get('batch:b1')!
  return costPerKilo(s, s.batches[0], sum)
}

describe('cost per live kilo today', () => {
  it('divides cost to date by live kilos on hand: ₹12,000 ÷ (195 × 0.9 kg) = ₹68.38/kg', () => {
    const c = calc(sample())
    expect(c.day).toBe(24)
    expect(c.count).toBe(195)
    expect(c.liveKg).toBeCloseTo(175.5, 6)
    expect(c.costBefore).toBe(1_200_000)
    expect(c.costAfter).toBe(1_200_000)
    expect(c.perKgAfter! / 100).toBeCloseTo(68.38, 2)
    expect(c.perKgBefore).toBe(c.perKgAfter)
    expect(c.basis).toBe('onHand')
  })
  it('shows the before- and after-shared figures separately when shared costs are allocated', () => {
    // ₹2,500 farm-wide labour over the batch's whole stay; it is the only target so it takes all of it.
    const labour: Expense = {
      id: 'x1',
      farmId,
      targetType: 'farm',
      category: 'labour',
      amount: 250000,
      periodStart: '2026-08-23',
      periodEnd: today,
    }
    const c = calc(sample({ expenses: [labour] }))
    expect(c.costBefore).toBe(1_200_000)
    expect(c.costAfter).toBeCloseTo(1_450_000, 3)
    expect(c.perKgBefore! / 100).toBeCloseTo(68.38, 2)
    expect(c.perKgAfter! / 100).toBeCloseTo(1_450_000 / 100 / 175.5, 2) // ₹82.62
  })
  it('is neutral (no live kilos, no per-kg figure) until a weight is logged', () => {
    const c = calc(sample({ weightLogs: [] }))
    expect(c.lastWeightKg).toBeUndefined()
    expect(c.liveKg).toBeUndefined()
    expect(c.perKgAfter).toBeUndefined()
    expect(c.perKgBefore).toBeUndefined()
    expect(c.costAfter).toBe(1_200_000)
  })
  it('has no per-kg figure when every bird has gone and nothing was weighed on sale', () => {
    const c = calc(
      sample({ batchEvents: [{ id: 'e2', farmId, batchId: 'b1', date: '2026-09-15', type: 'sold', count: 200 }] }),
    )
    expect(c.liveKg).toBe(0)
    expect(c.perKgAfter).toBeUndefined()
  })
  it('uses kilos sold for a closed batch with nothing on hand', () => {
    const sold = {
      id: 'e2',
      farmId,
      batchId: 'b1',
      date: '2026-09-15',
      type: 'sold' as const,
      count: 200,
      totalWeightKg: 400,
      price: 4_000_000,
    }
    const s = sample({ batches: [chicks({ status: 'closed', closedDate: '2026-09-15' })], batchEvents: [sold] })
    expect(soldKilos(s, 'b1')).toBe(400)
    const c = calc(s)
    expect(c.active).toBe(false)
    expect(c.basis).toBe('sold')
    expect(c.perKgAfter).toBeCloseTo(1_200_000 / 400, 6)
    expect(projectTo(c, 42)).toBeUndefined()
  })
  it('only applies to meat bird batches', () => {
    expect(hasCostPerKilo('chicken')).toBe(true)
    expect(hasCostPerKilo('quail')).toBe(true)
    expect(hasCostPerKilo('goat')).toBe(false)
  })
})

describe('feed rate for the projection', () => {
  it('takes feed cost ÷ kg fed when the batch has kg feed logged', () => {
    const c = calc(sample())
    expect(c.feedRate).toBe(5000)
    expect(c.feedRateSource).toBe('batch')
  })
  it("falls back to the farm's average kg feed price from purchases", () => {
    const s = sample({
      feedLogs: [],
      feedPurchases: [
        { id: 'p1', farmId, feedItemId: 'fi1', date: '2026-08-20', qty: 100, totalCost: 400000 },
        { id: 'p2', farmId, feedItemId: 'fi2', date: '2026-08-20', qty: 300, totalCost: 1_500_000 },
        { id: 'p3', farmId, feedItemId: 'fi3', date: '2026-08-20', qty: 10, totalCost: 900000 },
      ],
      feedItems: [
        starter,
        { id: 'fi2', farmId, name: 'Finisher', unit: 'kg' },
        { id: 'fi3', farmId, name: 'Hay', unit: 'bundle' },
      ],
    })
    // (100 × ₹40 + 300 × ₹50) ÷ 400 = ₹47.50; the bundle item is ignored.
    expect(farmFeedRate(s)).toBeCloseTo(4750, 6)
    const c = calc(s)
    expect(c.feedRate).toBeCloseTo(4750, 6)
    expect(c.feedRateSource).toBe('farm')
  })
  it('is 0 and says so when nothing is known', () => {
    const c = calc(sample({ feedLogs: [] }))
    expect(c.feedRate).toBe(0)
    expect(c.feedRateSource).toBe('none')
    expect(projectTo(c, 42)!.extraFeedCost).toBe(0)
  })
})

describe('projection to day 42 for a Cobb 500 batch at day 24', () => {
  // Cobb 500 rows: day 21 (0.95 kg, FCR 1.25, 2.0 % dead), day 28 (1.52, 1.40, 2.5), day 42 (2.85, 1.65, 3.5).
  // Today is day 24 = 3/7 of the way from 21 to 28:
  //   weight 0.95 + 0.57 × 3/7 = 1.194286 kg, FCR 1.25 + 0.15 × 3/7 = 1.314286, dead 2.0 + 0.5 × 3/7 = 2.214286 %
  const fcrNow = 1.25 + 0.15 * (3 / 7)
  const mortNow = 2.0 + 0.5 * (3 / 7)

  it('matches the hand calculation for birds, kilos, feed and cost per kilo', () => {
    const c = calc(sample())
    expect(c.defaultSaleDay).toBe(42)
    const p = projectTo(c, 42)!
    expect(p.daysAhead).toBe(18)
    expect(p.weightKg).toBe(2.85)

    // Birds: 195 × (100 − 3.5) ÷ (100 − 2.214286) = 195 × 0.986854 = 192.44 → 192
    const survive = (100 - 3.5) / (100 - mortNow)
    expect(Math.round(195 * survive)).toBe(192)
    expect(p.count).toBe(192)

    // Live kilos on day 42: 192 × 2.85 = 547.2 kg
    expect(p.liveKg).toBeCloseTo(547.2, 6)

    // Feed still to give: 1.65 × 547.2 − 1.314286 × 175.5 = 902.88 − 230.657 = 672.223 kg
    const extraKg = 1.65 * 547.2 - fcrNow * 175.5
    expect(extraKg).toBeCloseTo(672.223, 2)
    expect(p.extraFeedKg).toBeCloseTo(extraKg, 6)

    // At ₹50/kg: ₹33,611.14; no shared costs in this sample.
    expect(p.extraFeedCost).toBeCloseTo(extraKg * 5000, 3)
    expect(p.extraFeedCost / 100).toBeCloseTo(33611.14, 1)
    expect(p.extraShared).toBe(0)

    // Projected cost ₹12,000 + ₹33,611.14 = ₹45,611.14; ÷ 547.2 kg = ₹83.35/kg
    expect(p.costAfter / 100).toBeCloseTo(45611.14, 1)
    expect(p.perKgAfter! / 100).toBeCloseTo(83.35, 2)
    expect(p.perKgBefore).toBe(p.perKgAfter)
  })
  it('continues shared costs at the current daily rate', () => {
    // ₹2,500 shared over 25 days on farm = ₹100/day; 18 more days = ₹1,800 more.
    const labour: Expense = {
      id: 'x1',
      farmId,
      targetType: 'farm',
      category: 'labour',
      amount: 250000,
      periodStart: '2026-08-23',
      periodEnd: today,
    }
    const c = calc(sample({ expenses: [labour] }))
    expect(c.daysOnFarm).toBe(25)
    const p = projectTo(c, 42)!
    expect(p.extraShared).toBeCloseTo(180000, 3)
    expect(p.costAfter).toBeCloseTo(1_200_000 + p.extraFeedCost + 250000 + 180000, 3)
    expect(p.costBefore).toBeCloseTo(1_200_000 + p.extraFeedCost, 3)
    expect(p.perKgAfter).toBeCloseTo(p.costAfter / 547.2, 6)
  })
  it('never projects to a day earlier than today', () => {
    const c = calc(sample())
    const p = projectTo(c, 10)!
    expect(p.saleDay).toBe(24)
    expect(p.daysAhead).toBe(0)
    expect(p.count).toBe(195)
    expect(p.extraShared).toBe(0)
    // The projection puts the birds on the curve (1.194 kg today) while the sample says 0.9 kg,
    // so even "today" carries the feed needed to catch up: 1.314286 × 195 × (1.194286 − 0.9) kg.
    expect(p.liveKg).toBeCloseTo(195 * (0.95 + 0.57 * (3 / 7)), 6)
    expect(p.extraFeedKg).toBeCloseTo(fcrNow * (p.liveKg - 175.5), 6)
    expect(p.costAfter).toBeCloseTo(1_200_000 + p.extraFeedKg * 5000, 3)
  })
  it('adds nothing for a sale today when the batch sits on the curve', () => {
    const onCurve = 0.95 + 0.57 * (3 / 7)
    const c = calc(sample({ weightLogs: [weigh('2026-09-16', onCurve)] }))
    const p = projectTo(c, 24)!
    expect(p.extraFeedKg).toBeCloseTo(0, 6)
    expect(p.costAfter).toBeCloseTo(1_200_000, 3)
    expect(p.perKgAfter).toBeCloseTo(c.perKgAfter!, 6)
  })
  it('uses the curve weight for today when no sample exists yet', () => {
    const c = calc(sample({ weightLogs: [] }))
    const p = projectTo(c, 42)!
    // live kilos now = 195 × 1.194286 = 232.886; feed to give = 1.65 × 547.2 − 1.314286 × 232.886
    const liveNow = 195 * (0.95 + 0.57 * (3 / 7))
    expect(p.extraFeedKg).toBeCloseTo(1.65 * 547.2 - fcrNow * liveNow, 6)
    expect(p.perKgAfter).toBeCloseTo((1_200_000 + p.extraFeedKg * 5000) / 547.2, 6)
  })
  it('has no projection without a growth curve', () => {
    const c = calc(sample({ batches: [chicks({ growthCurveId: 'none' })] }))
    expect(c.curve).toBeUndefined()
    expect(c.defaultSaleDay).toBeUndefined()
    expect(projectTo(c, 42)).toBeUndefined()
  })
})

describe('sale calculator', () => {
  it('gives revenue, profit, margin and the break-even rate for a rate', () => {
    // 175.5 kg at ₹95/kg = ₹16,672.50 against ₹12,000 → profit ₹4,672.50, margin 28.0 %, break-even ₹68.38/kg
    const f = saleFigures(175.5, 1_200_000, 9500)
    expect(f.revenue).toBeCloseTo(1_667_250, 6)
    expect(f.profit).toBeCloseTo(467_250, 6)
    expect(f.marginPct).toBeCloseTo(28.03, 2)
    expect(f.breakEvenPerKg! / 100).toBeCloseTo(68.38, 2)
  })
  it('shows a loss below break-even and no margin without revenue', () => {
    expect(saleFigures(175.5, 1_200_000, 6000).profit).toBeLessThan(0)
    const none = saleFigures(0, 1_200_000, 9500)
    expect(none.marginPct).toBeUndefined()
    expect(none.breakEvenPerKg).toBeUndefined()
  })
})

describe('sell-birds pre-fill', () => {
  it('pre-fills total weight = birds × last sample weight, rounded to 2 decimals', () => {
    expect(saleWeightFor(50, 0.9)).toBe(45)
    expect(saleWeightFor(33, 1.234)).toBe(40.72)
    expect(saleWeightFor(0, 0.9)).toBeUndefined()
    expect(saleWeightFor(50, undefined)).toBeUndefined()
  })
  it('pre-fills the price from the calculator rate', () => {
    expect(salePriceFor(45, 9500)).toBe(427_500)
    expect(salePriceFor(45, undefined)).toBeUndefined()
    expect(salePriceFor(45, 0)).toBeUndefined()
  })
})
