// Item 16's done line in numbers: a grove of 60 palms with three harvest rounds, a manure
// application, six months of irrigation and two climbing bills shows nuts per palm per year,
// cost per nut and profit; and four tagged palms rank, weakest first.

import { describe, expect, it } from 'vitest'
import { bearingCount, rankPalms, standingYear, standingYears } from './standing'
import { computeFarm } from './summary'
import { addDays } from './dates'
import type { Snapshot, Target } from './snapshot'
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

const COCONUT: CropType = {
  id: 'ct-coconut',
  farmId,
  name: 'Coconut',
  nameTa: 'தென்னை',
  shape: 'standing',
  unit: 'nos',
  grades: [
    { id: 'g-nut', name: 'Nuts', nameTa: 'தேங்காய்', unit: 'nos' },
    { id: 'g-tender', name: 'Tender nuts', nameTa: 'இளநீர்', unit: 'nos' },
    { id: 'g-copra', name: 'Copra', nameTa: 'கொப்பரை', unit: 'kg' },
  ],
  schedules: [{ id: 'r-pick', kind: 'harvest', name: 'Pick nuts', firstDueDays: 45, repeatDays: 45 }],
}

/** 60 palms planted eight years ago, bearing for the last two. */
function grove(over: Partial<Batch> = {}): Batch {
  return {
    id: 'grove-1',
    farmId,
    name: 'North grove',
    species: 'crop',
    kind: 'grove',
    cropTypeId: COCONUT.id,
    entryDate: d(8 * 365),
    bearingFrom: d(2 * 365),
    initialCount: 60,
    purchasePrice: rs(45000), // what the stand cost to establish
    penId: 'plot-1',
    status: 'active',
    ...over,
  }
}

function palm(tag: string, over: Partial<Animal> = {}): Animal {
  return {
    id: `palm-${tag}`,
    farmId,
    tagNo: tag,
    species: 'tree',
    kind: 'tree',
    cropTypeId: COCONUT.id,
    sex: 'female',
    entryDate: d(8 * 365),
    bearingFrom: d(2 * 365),
    entryType: 'purchased',
    purchasePrice: 0,
    penId: 'plot-1',
    status: 'active',
    ...over,
  }
}

function round(id: string, days: number, qty: number, over: Partial<OutputLog> = {}): OutputLog {
  return {
    id,
    farmId,
    date: d(days),
    targetType: 'batch',
    targetId: 'grove-1',
    type: 'harvest',
    qty,
    unit: 'nos',
    grade: 'g-nut',
    disposition: 'sold',
    pricePerUnit: rs(12),
    ...over,
  }
}

/** ₹5 a kg of manure, 600 kg spread on the grove. */
const MANURE: FeedLog = {
  id: 'apply-manure',
  farmId,
  date: d(200),
  session: 'morning',
  feedItemId: 'manure',
  qty: 600,
  targetType: 'batch',
  targetId: 'grove-1',
}
/** Six months of irrigation at ₹800, and two climbing bills at ₹2,500. */
const BILLS: Expense[] = [
  {
    id: 'e-water',
    farmId,
    targetType: 'batch',
    targetId: 'grove-1',
    category: 'water',
    amount: rs(4800),
    periodStart: d(180),
    periodEnd: d(1),
  },
  ...[30, 120].map((n, i) => ({
    id: `e-climb-${i}`,
    farmId,
    targetType: 'batch' as const,
    targetId: 'grove-1',
    category: 'labour' as const,
    amount: rs(2500),
    periodStart: d(n),
    periodEnd: d(n),
  })),
]

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'Test',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
      keeps: 'crops',
    },
    pens: [{ id: 'plot-1', farmId, name: 'Thottam', kind: 'plot', area: 1, areaUnit: 'acre' }],
    animals: [],
    batches: [grove()],
    batchEvents: [],
    feedItems: [{ id: 'manure', farmId, name: 'Farmyard manure', unit: 'kg', category: 'manure' }],
    feedPurchases: [{ id: 'buy', farmId, feedItemId: 'manure', date: d(365), qty: 2000, totalCost: rs(10000) }],
    feedLogs: [MANURE],
    weightLogs: [],
    outputLogs: [round('r1', 200, 1800), round('r2', 120, 1650), round('r3', 40, 1900)],
    healthLogs: [],
    expenses: BILLS,
    breedings: [],
    penMoves: [],
    cropTypes: [COCONUT],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}

const yearOf = (s: Snapshot, t: Target) => standingYear(s, t, computeFarm(s).targets.get(`${t.type}:${t.row.id}`)!)
const groveTarget = (s: Snapshot): Target => ({ type: 'batch', row: s.batches.find((b) => b.id === 'grove-1')! })

describe('a grove of sixty palms', () => {
  it('counts every palm as bearing once the stand has started', () => {
    const s = snap()
    const t = groveTarget(s)
    expect(bearingCount(s, t)).toBe(60)
    // A stand planted last year bears nothing, and the figure is withheld rather than guessed.
    const young = snap({ batches: [grove({ bearingFrom: d(-200) })] })
    expect(bearingCount(young, groveTarget(young))).toBe(0)
    expect(yearOf(young, groveTarget(young)).yieldPerPalmYear).toBeUndefined()
  })

  it('gives nuts per palm per year over the trailing twelve months', () => {
    const c = yearOf(snap(), groveTarget(snap()))
    expect(c.qtyYear).toBe(5350) // 1800 + 1650 + 1900
    expect(c.palms).toBe(60)
    expect(c.yieldPerPalmYear).toBeCloseTo(5350 / 60, 6) // 89.2 nuts a palm
  })

  it('costs a nut on what the grove has drawn, never on what the palms cost to plant', () => {
    const s = snap()
    const c = yearOf(s, groveTarget(s))
    // ₹3,000 of manure + ₹4,800 of water + ₹5,000 of climbing = ₹12,800 of growing cost.
    expect(c.plantingCost).toBe(rs(45000))
    expect(c.cost).toBe(rs(45000 + 12800))
    expect(c.costPerUnit).toBeCloseTo(rs(12800) / 5350, 6) // ₹2.39 a nut
    // Profit is the whole ledger, establishment included: 5350 nuts at ₹12 is ₹64,200.
    expect(c.revenue).toBe(rs(64200))
    expect(c.profit).toBe(rs(64200 - 57800))
  })

  it('counts copra beside the nuts and never inside them', () => {
    const s = snap({
      outputLogs: [
        ...snap().outputLogs,
        round('r-copra', 60, 90, { unit: 'kg', grade: 'g-copra', pricePerUnit: rs(130) }),
      ],
    })
    const c = yearOf(s, groveTarget(s))
    // Kilos of copra are not nuts, so the yield and the cost per nut are untouched by them.
    expect(c.qtyYear).toBe(5350)
    expect(c.costPerUnit).toBeCloseTo(rs(12800) / 5350, 6)
    const copra = c.grades.find((g) => g.grade?.id === 'g-copra')!
    expect(copra).toMatchObject({ unit: 'kg', qty: 90, primary: false })
    expect(copra.revenue).toBe(rs(11700))
    expect(c.grades[0].primary).toBe(true) // the nuts lead
  })

  it('adds copra into the yield only once the farmer says what a kilo is worth in nuts', () => {
    const rounds = [
      ...snap().outputLogs,
      round('r-copra', 60, 90, { unit: 'kg', grade: 'g-copra', pricePerUnit: rs(130) }),
    ]
    // No factor: the combined figure is withheld rather than guessed.
    expect(yearOf(snap({ outputLogs: rounds }), groveTarget(snap())).qtyYearAll).toBeUndefined()
    // A kilo of copra from five nuts: 5,350 + 90 × 5 = 5,800 nuts, 96.7 a palm.
    const withFactor = {
      ...COCONUT,
      grades: COCONUT.grades!.map((g) => (g.id === 'g-copra' ? { ...g, perUnit: 5 } : g)),
    }
    const c = yearOf(snap({ outputLogs: rounds, cropTypes: [withFactor] }), groveTarget(snap()))
    expect(c.qtyYear).toBe(5350) // the yield itself is still nuts alone
    expect(c.qtyYearAll).toBe(5800)
    expect(c.yieldPerPalmYearAll).toBeCloseTo(5800 / 60, 6)
    expect(c.grades.find((g) => g.grade?.id === 'g-copra')!.inUnit).toBe(450)
  })

  it('compares this year against the one before it', () => {
    const s = snap({ outputLogs: [...snap().outputLogs, round('r-old', 500, 3000)] })
    const c = yearOf(s, groveTarget(s))
    expect(c.qtyPriorYear).toBe(3000)
    expect(c.priorYieldPerPalmYear).toBeCloseTo(3000 / 60, 6)
    expect(c.yieldPerPalmYear!).toBeGreaterThan(c.priorYieldPerPalmYear!)
  })

  it('is never a flock, an animal or a bird', () => {
    const f = computeFarm(snap())
    expect(f.activeBatches).toBe(0)
    expect(f.activeBirds).toBe(0)
    expect(f.activeAnimals).toBe(0)
    expect(f.activeCrops).toBe(1)
    expect(f.activePalms).toBe(60)
  })
})

describe('palms tagged one by one', () => {
  const tags = ['P-01', 'P-02', 'P-03', 'P-04']
  const yields = [120, 40, 95, 80]
  const tagged = (): Snapshot =>
    snap({
      batches: [],
      animals: tags.map((t) => palm(t)),
      outputLogs: tags.map((t, i) => round(`r-${t}`, 30, yields[i], { targetType: 'animal', targetId: `palm-${t}` })),
      feedLogs: [],
      expenses: [],
    })

  it('ranks them weakest first and marks the bottom quarter for replacing', () => {
    const s = tagged()
    const ranked = rankPalms(s, computeFarm(s).targets)
    expect(ranked.map((r) => r.year.name)).toEqual(['P-02', 'P-04', 'P-03', 'P-01'])
    expect(ranked.map((r) => r.weak)).toEqual([true, false, false, false])
    expect(ranked[0].year.yieldPerPalmYear).toBe(40)
  })

  it('does not pretend three palms are a ranking', () => {
    const s = tagged()
    const three = { ...s, animals: s.animals.slice(0, 3) }
    expect(rankPalms(three, computeFarm(three).targets).every((r) => !r.weak)).toBe(true)
  })

  it('leaves out a palm that is not bearing yet, and one that has been felled', () => {
    const s = tagged()
    const mixed: Snapshot = {
      ...s,
      animals: [
        ...s.animals,
        palm('P-05', { bearingFrom: undefined }),
        palm('P-06', { status: 'dead', exitDate: d(5) }),
      ],
    }
    expect(rankPalms(mixed, computeFarm(mixed).targets).map((r) => r.year.name)).toEqual([
      'P-02',
      'P-04',
      'P-03',
      'P-01',
    ])
  })

  it('shares a plot between two groves by their palms, not by the land', () => {
    const s = snap({
      batches: [grove(), grove({ id: 'grove-2', name: 'Well grove', initialCount: 20, purchasePrice: 0 })],
      feedLogs: [{ ...MANURE, targetType: 'pen', targetId: 'plot-1' }],
      expenses: [],
      outputLogs: [],
    })
    const f = computeFarm(s)
    const big = f.targets.get('batch:grove-1')!.feedCost
    const small = f.targets.get('batch:grove-2')!.feedCost
    expect(big + small).toBeCloseTo(rs(3000), 6)
    expect(big / small).toBeCloseTo(3, 6) // 60 palms to 20
  })

  it('lists groves and tagged palms together for the screens', () => {
    const s = snap({ animals: [palm('P-01')] })
    expect(standingYears(s, computeFarm(s).targets).map((y) => y.name)).toEqual(['North grove', 'P-01'])
  })
})
