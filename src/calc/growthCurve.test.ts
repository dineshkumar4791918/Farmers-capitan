import { afterEach, describe, expect, it } from 'vitest'
import {
  CHICK_WEIGHT_KG,
  COBB500_CURVE,
  COBB500_ID,
  GENERIC_BROILER_CURVE,
  GENERIC_BROILER_ID,
  NO_CURVE_ID,
  batchAge,
  behindPct,
  checkBatch,
  curveForBatch,
  curveName,
  curvesFor,
  expectedAt,
  normalizePoints,
  referenceWeights,
  verdictFor,
} from './growthCurve'
import { computeFarm } from './summary'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Batch, type FeedLog, type WeightLog } from '../db/types'
import i18n from '../i18n'

const farmId = 'f1'
function chicks(extra: Partial<Batch> = {}): Batch {
  return {
    id: 'b1',
    farmId,
    name: 'Lot 3',
    species: 'chicken',
    entryDate: '2026-08-23',
    initialCount: 200,
    purchasePrice: 800000,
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
    batches: [],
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
    today: '2026-09-16',
    ...over,
  }
}
function weigh(id: string, date: string, kg: number): WeightLog {
  return { id, farmId, date, targetType: 'batch', targetId: 'b1', weightKg: kg, method: 'scale', sampleSize: 10 }
}

describe('expectedAt: interpolation on the Cobb 500 table', () => {
  it('returns the table row exactly on a listed day', () => {
    const p = expectedAt(COBB500_CURVE, 21)
    expect(p.weightKg).toBe(0.95)
    expect(p.fcr).toBe(1.25)
    expect(p.mortalityPct).toBe(2.0)
  })
  it('interpolates linearly at day 10 (between 7 and 14)', () => {
    const p = expectedAt(COBB500_CURVE, 10)
    expect(p.weightKg).toBeCloseTo(0.19 + (0.49 - 0.19) * (3 / 7), 6)
    expect(p.fcr).toBeCloseTo(0.9 + 0.2 * (3 / 7), 6)
    expect(p.mortalityPct).toBeCloseTo(1.0 + 0.5 * (3 / 7), 6)
  })
  it('interpolates linearly at day 30 (between 28 and 35)', () => {
    const p = expectedAt(COBB500_CURVE, 30)
    expect(p.weightKg).toBeCloseTo(1.52 + (2.16 - 1.52) * (2 / 7), 6)
    expect(p.fcr).toBeCloseTo(1.4 + 0.12 * (2 / 7), 6)
    expect(p.mortalityPct).toBeCloseTo(2.5 + 0.5 * (2 / 7), 6)
  })
  it('starts from chick weight at day 0 and climbs to the first row', () => {
    expect(expectedAt(COBB500_CURVE, 0).weightKg).toBe(CHICK_WEIGHT_KG)
    expect(expectedAt(COBB500_CURVE, 0).mortalityPct).toBe(0)
    expect(expectedAt(COBB500_CURVE, 3.5).weightKg).toBeCloseTo((CHICK_WEIGHT_KG + 0.19) / 2, 6)
    expect(expectedAt(COBB500_CURVE, 3.5).fcr).toBe(0.9)
    expect(expectedAt(COBB500_CURVE, -4).weightKg).toBe(CHICK_WEIGHT_KG)
  })
  it('extrapolates beyond day 42 along the last segment', () => {
    const p = expectedAt(COBB500_CURVE, 49)
    expect(p.weightKg).toBeCloseTo(2.85 + (2.85 - 2.16), 6)
    expect(p.fcr).toBeCloseTo(1.65 + (1.65 - 1.52), 6)
    expect(p.mortalityPct).toBeCloseTo(3.5 + 0.5, 6)
    expect(expectedAt(COBB500_CURVE, 45.5).weightKg).toBeCloseTo(2.85 + 0.69 / 2, 6)
  })
  it('sorts and de-duplicates typed-in rows before use', () => {
    const pts = normalizePoints([
      { day: 14, weightKg: 0.5, fcr: 1.1, mortalityPct: 1.5 },
      { day: 7, weightKg: 0.2, fcr: 0.9, mortalityPct: 1 },
      { day: 0, weightKg: 0, fcr: 0, mortalityPct: 0 },
      { day: 7, weightKg: 0.21, fcr: 0.9, mortalityPct: 1 },
    ])
    expect(pts.map((p) => p.day)).toEqual([7, 14])
    expect(pts[0].weightKg).toBe(0.21)
    expect(expectedAt({ id: 'x', name: 'x', points: pts }, 10.5).weightKg).toBeCloseTo(0.355, 6)
  })
  it('gives one reference point per day for the chart', () => {
    const ref = referenceWeights(COBB500_CURVE, 5, 9)
    expect(ref.map((r) => r.day)).toEqual([5, 6, 7, 8, 9])
    expect(ref[2].weightKg).toBe(0.19)
  })
})

describe('verdict thresholds', () => {
  it('is green within 5 %, amber to 15 %, red beyond, and green when ahead', () => {
    expect(verdictFor(0)).toBe('ok')
    expect(verdictFor(-12)).toBe('ok')
    expect(verdictFor(4.99)).toBe('ok')
    expect(verdictFor(5)).toBe('ok')
    expect(verdictFor(5.01)).toBe('warn')
    expect(verdictFor(14.99)).toBe('warn')
    expect(verdictFor(15)).toBe('warn')
    expect(verdictFor(15.01)).toBe('bad')
    expect(verdictFor(40)).toBe('bad')
  })
  it('measures "behind" as lighter for weight and higher for deaths and FCR', () => {
    expect(behindPct(0.855, 0.95, false)).toBeCloseTo(10, 6)
    expect(behindPct(1.045, 0.95, false)).toBeCloseTo(-10, 6)
    expect(behindPct(2.4, 2.0, true)).toBeCloseTo(20, 6)
    expect(behindPct(1.0, 1.25, true)).toBeCloseTo(-20, 6)
    expect(behindPct(1, 0, true)).toBe(100)
  })
})

describe('curve choice and batch age', () => {
  it('defaults chicken batches to Cobb 500 and other species to no curve', () => {
    const farm = { growthCurves: undefined }
    expect(curveForBatch(farm, chicks())?.id).toBe(COBB500_ID)
    expect(curveForBatch(farm, chicks({ species: 'duck' }))).toBeUndefined()
    expect(curveForBatch(farm, chicks({ species: 'duck', growthCurveId: GENERIC_BROILER_ID }))?.name).toBe(
      'Generic broiler',
    )
    expect(curveForBatch(farm, chicks({ growthCurveId: NO_CURVE_ID }))).toBeUndefined()
  })
  it('lets an edited copy on the farm replace a built-in, and lists custom curves after them', () => {
    const edited = {
      id: COBB500_ID,
      name: 'Cobb 500 (ours)',
      points: [{ day: 21, weightKg: 1.0, fcr: 1.2, mortalityPct: 2 }],
    }
    const mine = { id: 'c-1', name: 'Vencobb', points: [{ day: 21, weightKg: 0.9, fcr: 1.3, mortalityPct: 2 }] }
    const farm = { growthCurves: [mine, edited] }
    expect(curvesFor(farm).map((c) => c.id)).toEqual([COBB500_ID, GENERIC_BROILER_ID, 'c-1'])
    expect(curveForBatch(farm, chicks())?.name).toBe('Cobb 500 (ours)')
    expect(expectedAt(curveForBatch(farm, chicks())!, 21).weightKg).toBe(1.0)
  })
  it('adds the age at arrival to days since entry', () => {
    expect(batchAge(chicks(), '2026-09-16')).toBe(24)
    expect(batchAge(chicks({ ageAtArrivalDays: 1 }), '2026-09-16')).toBe(25)
    expect(batchAge(chicks(), '2026-08-23')).toBe(0)
  })
})

describe('done scenario: a batch weighed at three ages against the table', () => {
  const feedLogs: FeedLog[] = [
    {
      id: 'fl1',
      farmId,
      date: '2026-09-13',
      session: 'morning',
      feedItemId: 'fi1',
      qty: 150,
      costAtLog: 750000,
      targetType: 'batch',
      targetId: 'b1',
    },
  ]
  const base = {
    batches: [chicks()],
    feedItems: [{ id: 'fi1', farmId, name: 'Starter', unit: 'kg' as const }],
    feedLogs,
    batchEvents: [{ id: 'e1', farmId, batchId: 'b1', date: '2026-09-01', type: 'died' as const, count: 3 }],
  }
  const w7 = weigh('w1', '2026-08-30', 0.19) // day 7: exactly on the table
  const w14 = weigh('w2', '2026-09-06', 0.44) // day 14: 10.2 % under 0.49
  const w21 = weigh('w3', '2026-09-13', 0.76) // day 21: 20 % under 0.95

  function run(weights: WeightLog[], over: Partial<Snapshot> = {}) {
    const s = snap({ ...base, weightLogs: weights, ...over })
    const f = computeFarm(s)
    return checkBatch(s, s.batches[0], f.targets.get('batch:b1'))!
  }

  it('reports the age today and the curve in use', () => {
    const r = run([w7])
    expect(r.day).toBe(24)
    expect(r.curve.id).toBe(COBB500_ID)
  })
  it('weight on the table at day 7 is green', () => {
    const r = run([w7])
    expect(r.weight.day).toBe(7)
    expect(r.weight.actual).toBe(0.19)
    expect(r.weight.expected).toBe(0.19)
    expect(r.weight.behindPct).toBeCloseTo(0, 6)
    expect(r.weight.verdict).toBe('ok')
  })
  it('weight 10 % under at day 14 is amber, judged at the sample age not today', () => {
    const r = run([w7, w14])
    expect(r.weight.day).toBe(14)
    expect(r.weight.expected).toBe(0.49)
    expect(r.weight.behindPct).toBeCloseTo(((0.49 - 0.44) / 0.49) * 100, 6)
    expect(r.weight.verdict).toBe('warn')
  })
  it('weight 20 % under at day 21 is red', () => {
    const r = run([w7, w14, w21])
    expect(r.weight.day).toBe(21)
    expect(r.weight.behindPct).toBeCloseTo(20, 6)
    expect(r.weight.verdict).toBe('bad')
  })
  it("mortality compares cumulative loss today against the curve at today's age", () => {
    const r = run([w7, w14, w21])
    // 3 of 200 = 1.5 % vs 2.0 + 0.5 * 3/7 = 2.214 % at day 24: better than the curve
    expect(r.mortality.day).toBe(24)
    expect(r.mortality.actual).toBeCloseTo(1.5, 6)
    expect(r.mortality.expected).toBeCloseTo(2.0 + 0.5 * (3 / 7), 6)
    expect(r.mortality.behindPct).toBeLessThan(0)
    expect(r.mortality.verdict).toBe('ok')
    const worse = run([w7], {
      batchEvents: [{ id: 'e1', farmId, batchId: 'b1', date: '2026-09-01', type: 'died', count: 6 }],
    })
    expect(worse.mortality.actual).toBeCloseTo(3, 6)
    expect(worse.mortality.verdict).toBe('bad')
  })
  it('FCR reuses the summary figure and compares it at the last sample age', () => {
    const r = run([w7, w14, w21])
    // gain per head 0.76 - 0.19 = 0.57 over 197 birds; 150 kg feed
    const fcr = 150 / (0.57 * 197)
    expect(r.fcr.actual).toBeCloseTo(fcr, 6)
    expect(r.fcr.day).toBe(21)
    expect(r.fcr.expected).toBe(1.25)
    expect(r.fcr.behindPct).toBeCloseTo(((fcr - 1.25) / 1.25) * 100, 6)
    expect(r.fcr.verdict).toBe('warn')
  })
  it('falls back to gain from chick weight when only one sample exists', () => {
    const r = run([w21])
    const fcr = 150 / ((0.76 - CHICK_WEIGHT_KG) * 197)
    expect(r.fcr.actual).toBeCloseTo(fcr, 6)
    expect(r.fcr.verdict).toBe('ok')
  })
  it('has no weight or FCR verdict before the first weighing, but still an expected value', () => {
    const r = run([])
    expect(r.weight.actual).toBeUndefined()
    expect(r.weight.verdict).toBeUndefined()
    expect(r.weight.day).toBe(24)
    expect(r.weight.expected).toBeCloseTo(0.95 + (1.52 - 0.95) * (3 / 7), 6)
    expect(r.fcr.verdict).toBeUndefined()
    expect(r.mortality.verdict).toBe('ok')
  })
  it('returns nothing for a batch without a curve', () => {
    const s = snap({ ...base, batches: [chicks({ species: 'quail' })] })
    expect(checkBatch(s, s.batches[0], computeFarm(s).targets.get('batch:b1'))).toBeUndefined()
  })
  it('freezes the age at the closing date for a closed batch', () => {
    const r = run([w7], { batches: [chicks({ status: 'closed', closedDate: '2026-09-10' })] })
    expect(r.day).toBe(18)
  })
})

// Item 13: Cobb 500 is a breed and is written the same in both languages; "Generic broiler" is our
// own name, so it reads Tamil on the batch page, in the chart legend and on the Settings card.
// Nothing is migrated: the curve stored on the farm keeps the name it was saved with.
describe('built-in curve names', () => {
  const GENERIC_TA = 'பொது பிராய்லர்'
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('translates our own built-in name, and leaves the breed and a typed name alone', async () => {
    expect(curveName(GENERIC_BROILER_CURVE)).toBe('Generic broiler')
    await i18n.changeLanguage('ta')
    expect(curveName(GENERIC_BROILER_CURVE)).toBe(GENERIC_TA)
    expect(curveName(COBB500_CURVE)).toBe('Cobb 500')
    expect(curveName({ id: 'c-1', name: 'Vencobb' })).toBe('Vencobb')
    // Renamed in Settings: what the farmer typed wins over the built-in translation.
    expect(curveName({ id: GENERIC_BROILER_ID, name: 'Country bird' })).toBe('Country bird')
  })

  it('hands the batch page a translated name without touching what curvesFor returns', async () => {
    const farm = {}
    await i18n.changeLanguage('ta')
    expect(curveForBatch(farm, chicks({ growthCurveId: GENERIC_BROILER_ID }))?.name).toBe(GENERIC_TA)
    expect(curveForBatch(farm, chicks())?.name).toBe('Cobb 500')
    // curvesFor is what the editor and db/farm.ts write back, so it stays as stored.
    expect(curvesFor(farm).map((c) => c.name)).toEqual(['Cobb 500', 'Generic broiler'])
  })
})
