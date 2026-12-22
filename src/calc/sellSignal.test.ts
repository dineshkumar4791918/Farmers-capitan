import { describe, expect, it } from 'vitest'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type FeedLog, type WeightLog } from '../db/types'
import {
  computeSellSignals,
  costingCounts,
  isRateStale,
  pickWindowWeights,
  verdictFor,
  verdictRank,
  MIN_WEIGH_GAP_DAYS,
  RATE_STALE_DAYS,
  SELL_WINDOW_DAYS,
} from './sellSignal'

const farmId = 'f1'
const TODAY = '2026-09-16'
const WINDOW_START = '2026-08-17' // today − 30

function goat(id: string, extra: Partial<Animal> = {}): Animal {
  return {
    id,
    farmId,
    tagNo: id,
    species: 'goat',
    sex: 'male',
    entryDate: '2026-03-01',
    entryType: 'purchased',
    purchasePrice: 500000,
    status: 'active',
    penId: 'p1',
    ...extra,
  }
}
let n = 0
function weigh(targetId: string, date: string, kg: number): WeightLog {
  return { id: `w${n++}`, farmId, date, targetType: 'animal', targetId, weightKg: kg, method: 'scale' }
}
function feed(
  date: string,
  costAtLog: number,
  target: { targetType: FeedLog['targetType']; targetId: string },
): FeedLog {
  return { id: `l${n++}`, farmId, date, session: 'morning', feedItemId: 'fi', qty: 1, costAtLog, ...target }
}
function snap(over: Partial<Snapshot> = {}, rate?: { perKgLive: number; enteredOn: string }): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'Test',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
      marketRates: rate ? { goat: rate } : undefined,
    },
    pens: [{ id: 'p1', farmId, name: 'Goat shed' }],
    animals: [],
    batches: [],
    batchEvents: [],
    feedItems: [{ id: 'fi', farmId, name: 'Concentrate', unit: 'kg' }],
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
const RATE = { perKgLive: 40000, enteredOn: TODAY } // ₹400 per kg

describe('30-day window weighing selection', () => {
  it('uses the window start as defined', () => {
    expect(SELL_WINDOW_DAYS).toBe(30)
    const s = snap({ animals: [goat('a1')] }, RATE)
    expect(computeSellSignals(s).get('a1')!.windowStart).toBe(WINDOW_START)
  })
  it('takes the closest weighing on or before the window start as the baseline', () => {
    const pts = [
      { date: '2026-07-01', kg: 15 }, // older, ignored
      { date: '2026-08-10', kg: 18 }, // closest before window start
      { date: '2026-09-01', kg: 20 },
      { date: '2026-09-15', kg: 22 },
    ]
    const pair = pickWindowWeights(pts, WINDOW_START, TODAY)!
    expect(pair.from).toEqual({ date: '2026-08-10', kg: 18 })
    expect(pair.to).toEqual({ date: '2026-09-15', kg: 22 })
  })
  it('accepts a weighing exactly on the window start as the baseline', () => {
    const pair = pickWindowWeights(
      [
        { date: WINDOW_START, kg: 18 },
        { date: '2026-09-10', kg: 21 },
      ],
      WINDOW_START,
      TODAY,
    )!
    expect(pair.from.date).toBe(WINDOW_START)
  })
  it('falls back to the earliest weighing inside the window', () => {
    const pair = pickWindowWeights(
      [
        { date: '2026-08-20', kg: 19 },
        { date: '2026-09-01', kg: 20 },
        { date: '2026-09-14', kg: 21 },
      ],
      WINDOW_START,
      TODAY,
    )!
    expect(pair.from).toEqual({ date: '2026-08-20', kg: 19 })
    expect(pair.to).toEqual({ date: '2026-09-14', kg: 21 })
  })
  it('gives no pair with fewer than two weighings', () => {
    expect(pickWindowWeights([], WINDOW_START, TODAY)).toBeUndefined()
    expect(pickWindowWeights([{ date: '2026-09-01', kg: 20 }], WINDOW_START, TODAY)).toBeUndefined()
  })
  it('requires the two weighings to be at least 7 days apart', () => {
    expect(MIN_WEIGH_GAP_DAYS).toBe(7)
    expect(
      pickWindowWeights(
        [
          { date: '2026-09-08', kg: 20 },
          { date: '2026-09-14', kg: 21 },
        ],
        WINDOW_START,
        TODAY,
      ),
    ).toBeUndefined()
    expect(
      pickWindowWeights(
        [
          { date: '2026-09-07', kg: 20 },
          { date: '2026-09-14', kg: 21 },
        ],
        WINDOW_START,
        TODAY,
      ),
    ).toBeDefined()
  })
  it('ignores weighings dated after today', () => {
    const pair = pickWindowWeights(
      [
        { date: '2026-08-01', kg: 18 },
        { date: '2026-09-10', kg: 21 },
        { date: '2026-09-20', kg: 30 },
      ],
      WINDOW_START,
      TODAY,
    )!
    expect(pair.to.date).toBe('2026-09-10')
  })
  it('reports noData with a prompt to weigh when an animal has one weighing', () => {
    const s = snap({ animals: [goat('a1')], weightLogs: [weigh('a1', '2026-09-01', 20)] }, RATE)
    const sig = computeSellSignals(s).get('a1')!
    expect(sig.verdict).toBe('noData')
    expect(sig.noDataReason).toBe('needWeighings')
    expect(sig.gainKg).toBeUndefined()
    // value on hand still works from the single weighing
    expect(sig.valueOnHand).toBe(20 * 40000)
  })
  it('reports noData with a prompt to set the rate when there is no market rate', () => {
    const s = snap({
      animals: [goat('a1')],
      weightLogs: [weigh('a1', '2026-08-01', 18), weigh('a1', '2026-09-15', 22)],
    })
    const sig = computeSellSignals(s).get('a1')!
    expect(sig.verdict).toBe('noData')
    expect(sig.noDataReason).toBe('noRate')
    expect(sig.gainKg).toBe(4) // gain is still reported
    expect(sig.valueOnHand).toBeUndefined()
  })
})

describe('verdict thresholds', () => {
  it('is paying only when gain value exceeds 1.2 × feed cost', () => {
    expect(verdictFor(1201, 1000)).toBe('paying')
    expect(verdictFor(1200, 1000)).toBe('breakeven') // exactly 1.2× is not "more than"
  })
  it('is break-even from 1.0× up to 1.2×, costing below 1.0×', () => {
    expect(verdictFor(1000, 1000)).toBe('breakeven')
    expect(verdictFor(999, 1000)).toBe('costing')
    expect(verdictFor(-100, 0)).toBe('costing') // lost weight, nothing fed
    expect(verdictFor(1, 0)).toBe('paying')
  })
  it('computes gain value, feed cost per kg and the verdict for an animal', () => {
    // 18 → 22 kg over the window at ₹400/kg = ₹1,600 gain value; feed ₹1,000 → paying
    const s = snap(
      {
        animals: [goat('a1')],
        weightLogs: [weigh('a1', '2026-08-01', 18), weigh('a1', '2026-09-15', 22)],
        feedLogs: [feed('2026-09-01', 100000, { targetType: 'animal', targetId: 'a1' })],
      },
      RATE,
    )
    const sig = computeSellSignals(s).get('a1')!
    expect(sig.gainKg).toBe(4)
    expect(sig.gainDays).toBe(45)
    expect(sig.feedCost).toBe(100000)
    expect(sig.feedCostPerKg).toBe(25000)
    expect(sig.gainValue).toBe(160000)
    expect(sig.verdict).toBe('paying')
  })
  it('marks an animal costing when feed exceeds the value of its gain', () => {
    // 1 kg gain = ₹400; feed ₹1,000
    const s = snap(
      {
        animals: [goat('a1')],
        weightLogs: [weigh('a1', '2026-08-01', 20), weigh('a1', '2026-09-15', 21)],
        feedLogs: [feed('2026-09-01', 100000, { targetType: 'animal', targetId: 'a1' })],
      },
      RATE,
    )
    expect(computeSellSignals(s).get('a1')!.verdict).toBe('costing')
  })
  it('skips exited animals and non-meat species', () => {
    const s = snap(
      { animals: [goat('a1', { status: 'sold' }), goat('c1', { species: 'cow' }), goat('s1', { species: 'sheep' })] },
      RATE,
    )
    const sigs = computeSellSignals(s)
    expect(sigs.has('a1')).toBe(false)
    expect(sigs.has('c1')).toBe(false)
    expect(sigs.has('s1')).toBe(true)
  })
})

describe('feed cost inside the window', () => {
  it('counts direct and pen-shared feed dated inside the window only', () => {
    const s = snap(
      {
        animals: [goat('a1'), goat('a2')],
        feedLogs: [
          feed('2026-08-16', 50000, { targetType: 'pen', targetId: 'p1' }), // day before window: excluded
          feed(WINDOW_START, 20000, { targetType: 'pen', targetId: 'p1' }), // first day of window: half each
          feed('2026-09-10', 30000, { targetType: 'pen', targetId: 'p1' }), // half each
          feed('2026-09-12', 7000, { targetType: 'animal', targetId: 'a1' }), // direct
          feed(TODAY, 4000, { targetType: 'animal', targetId: 'a2' }), // today: included
          feed('2026-09-17', 99000, { targetType: 'animal', targetId: 'a1' }), // tomorrow: excluded
        ],
      },
      RATE,
    )
    const sigs = computeSellSignals(s)
    expect(sigs.get('a1')!.feedCost).toBe(10000 + 15000 + 7000)
    expect(sigs.get('a2')!.feedCost).toBe(10000 + 15000 + 4000)
  })
  it('shares pen feed with a batch in the same pen by head count', () => {
    const s = snap(
      {
        animals: [goat('a1')],
        batches: [
          {
            id: 'b1',
            farmId,
            name: 'Chicks',
            species: 'chicken',
            entryDate: '2026-08-01',
            initialCount: 9,
            purchasePrice: 0,
            status: 'active',
            penId: 'p1',
          },
        ],
        feedLogs: [feed('2026-09-10', 100000, { targetType: 'pen', targetId: 'p1' })],
      },
      RATE,
    )
    expect(computeSellSignals(s).get('a1')!.feedCost).toBeCloseTo(10000, 5)
  })
})

describe('market rate staleness', () => {
  it('is fresh up to 30 days and stale from day 31', () => {
    expect(RATE_STALE_DAYS).toBe(30)
    expect(isRateStale({ perKgLive: 1, enteredOn: TODAY }, TODAY)).toBe(false)
    expect(isRateStale({ perKgLive: 1, enteredOn: '2026-08-17' }, TODAY)).toBe(false) // 30 days
    expect(isRateStale({ perKgLive: 1, enteredOn: '2026-08-16' }, TODAY)).toBe(true) // 31 days
    expect(isRateStale(undefined, TODAY)).toBe(false)
  })
  it('still uses a stale rate for the numbers but flags it', () => {
    const s = snap(
      {
        animals: [goat('a1')],
        weightLogs: [weigh('a1', '2026-08-01', 18), weigh('a1', '2026-09-15', 22)],
      },
      { perKgLive: 40000, enteredOn: '2026-07-01' },
    )
    const sig = computeSellSignals(s).get('a1')!
    expect(sig.rateStale).toBe(true)
    expect(sig.rateAgeDays).toBe(77)
    expect(sig.verdict).toBe('paying')
  })
  it('treats a zero rate as not set', () => {
    const s = snap(
      { animals: [goat('a1')], weightLogs: [weigh('a1', '2026-08-01', 18), weigh('a1', '2026-09-15', 22)] },
      { perKgLive: 0, enteredOn: TODAY },
    )
    expect(computeSellSignals(s).get('a1')!.noDataReason).toBe('noRate')
  })
})

describe('value on hand and aggregates', () => {
  it('is the last weight times the rate', () => {
    const s = snap(
      { animals: [goat('a1')], weightLogs: [weigh('a1', '2026-08-01', 18), weigh('a1', '2026-09-15', 22.5)] },
      RATE,
    )
    expect(computeSellSignals(s).get('a1')!.valueOnHand).toBe(22.5 * 40000)
  })
  it('is undefined without any weighing', () => {
    const s = snap({ animals: [goat('a1')] }, RATE)
    expect(computeSellSignals(s).get('a1')!.valueOnHand).toBeUndefined()
  })
  it('counts costing animals per species and ranks verdicts costing first', () => {
    const s = snap({
      animals: [goat('a1'), goat('a2'), goat('a3'), goat('s1', { species: 'sheep' })],
      farm: {
        id: farmId,
        name: 'Test',
        currency: 'INR',
        language: 'en',
        speciesWeights: DEFAULT_SPECIES_WEIGHTS,
        createdAt: '',
        marketRates: { goat: RATE, sheep: RATE },
      },
      weightLogs: [
        weigh('a1', '2026-08-01', 20),
        weigh('a1', '2026-09-15', 20.5), // ₹200 gain vs ₹1,000 feed → costing
        weigh('a2', '2026-08-01', 20),
        weigh('a2', '2026-09-15', 24), // ₹1,600 vs ₹1,000 → paying
        weigh('s1', '2026-08-01', 20),
        weigh('s1', '2026-09-15', 20), // ₹0 vs ₹1,000 → costing
      ],
      feedLogs: [
        feed('2026-09-01', 100000, { targetType: 'animal', targetId: 'a1' }),
        feed('2026-09-01', 100000, { targetType: 'animal', targetId: 'a2' }),
        feed('2026-09-01', 100000, { targetType: 'animal', targetId: 's1' }),
      ],
    })
    const sigs = computeSellSignals(s)
    expect(costingCounts(sigs.values())).toEqual({ goat: 1, sheep: 1 })
    const order = ['a1', 'a2', 'a3'].sort((x, y) => verdictRank(sigs.get(x)) - verdictRank(sigs.get(y)))
    expect(order).toEqual(['a1', 'a2', 'a3'])
    expect(sigs.get('a3')!.verdict).toBe('noData')
  })
})
