// The dairy shape in numbers: a cow calved in July, milked twice a day, her feed, and whether
// the milk pays for it; and a cow nobody has logged milk for in a fortnight.

import { describe, expect, it } from 'vitest'
import { dairyYear, dairyYears, DRY_AFTER_DAYS, isDairy, lastCalving, MILK_WINDOW_DAYS } from './dairy'
import { computeFarm } from './summary'
import { addDays } from './dates'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type FeedLog, type OutputLog } from '../db/types'

const farmId = 'f1'
const rs = (r: number) => Math.round(r * 100)
const TODAY = '2026-09-24'
const d = (n: number) => addDays(TODAY, -n)
const CALVED = d(70) // 2026-07-16

function cow(over: Partial<Animal> = {}): Animal {
  return {
    id: 'cow-1',
    farmId,
    tagNo: 'C1',
    species: 'cow',
    sex: 'female',
    entryDate: d(400),
    entryType: 'purchased',
    purchasePrice: rs(60000),
    penId: 'shed',
    status: 'active',
    ...over,
  }
}
/** Twice a day since calving, today included: 6 L morning, 4 L evening, sold at ₹40. */
function milk(days = 71, perDay = 10, price: number | null = rs(40), from = CALVED): OutputLog[] {
  const out: OutputLog[] = []
  for (let i = 0; i < days; i++) {
    const date = addDays(from, i)
    if (date > TODAY) break
    for (const [session, qty] of [
      ['morning', perDay * 0.6],
      ['evening', perDay * 0.4],
    ] as const)
      out.push({
        id: `m-${i}-${session}`,
        farmId,
        date,
        session,
        targetType: 'animal',
        targetId: 'cow-1',
        type: 'milk',
        qty,
        unit: 'litre',
        pricePerUnit: price ?? undefined,
        disposition: price ? 'sold' : 'home',
      })
  }
  return out
}
/** 8 kg of concentrate a day at ₹30: ₹240 a day. */
function feed(days = 70): FeedLog[] {
  return Array.from({ length: days }, (_, i) => ({
    id: `f-${i}`,
    farmId,
    date: d(i),
    session: 'morning' as const,
    feedItemId: 'conc',
    qty: 8,
    costAtLog: rs(240),
    targetType: 'animal' as const,
    targetId: 'cow-1',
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
    pens: [{ id: 'shed', farmId, name: 'Cow shed' }],
    animals: [cow()],
    batches: [],
    batchEvents: [],
    feedItems: [{ id: 'conc', farmId, name: 'Concentrate', unit: 'kg' }],
    feedPurchases: [],
    feedLogs: feed(),
    weightLogs: [],
    outputLogs: milk(),
    healthLogs: [],
    expenses: [],
    breedings: [{ id: 'b1', farmId, motherId: 'cow-1', status: 'delivered', birthDate: CALVED, bornAlive: 1 }],
    penMoves: [],
    cropTypes: [],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}
const yearOf = (s: Snapshot) => dairyYear(s, s.animals[0], computeFarm(s).targets.get('animal:cow-1')!)

describe('a cow in milk', () => {
  it('counts the days in milk from the calving the app recorded', () => {
    const y = yearOf(snap())
    expect(lastCalving(snap(), 'cow-1')).toBe(CALVED)
    expect(y.lactationFrom).toBe(CALVED)
    expect(y.fromCalving).toBe(true)
    expect(y.daysInMilk).toBe(71)
    expect(y.lactationLitres).toBeCloseTo(710, 6)
  })

  it('gives litres a day this week against the month, and the feed a litre cost', () => {
    const y = yearOf(snap())
    expect(y.litresPerDay7).toBeCloseTo(10, 6)
    expect(y.litresPerDay28).toBeCloseTo(10, 6)
    expect(y.litres28).toBeCloseTo(280, 6)
    // ₹6,720 of concentrate over 280 L: ₹24 a litre; 280 L at ₹40 are ₹11,200, 1.67× the feed.
    expect(y.feedCost).toBe(rs(6720))
    expect(y.feedPerLitre).toBeCloseTo(rs(24), 6)
    expect(y.milkValue).toBeCloseTo(rs(11200), 6)
    expect(y.verdict).toBe('paying')
    expect(y.feedPerLitreLife).toBeCloseTo(rs(70 * 240) / 710, 6)
  })

  it('turns costing when the milk is worth less than the feed, and asks for a price without one', () => {
    expect(yearOf(snap({ outputLogs: milk(71, 5) })).verdict).toBe('costing') // 140 L at ₹40 = ₹5,600 < ₹6,720
    const unpriced = yearOf(snap({ outputLogs: milk(71, 10, null) }))
    expect(unpriced.verdict).toBe('noData')
    expect(unpriced.noDataReason).toBe('noPrice')
  })

  it('reads dry after two weeks without a milk log, and only after milking before', () => {
    const stopped = yearOf(snap({ outputLogs: milk(50) })) // last milked 21 days ago
    expect(stopped.dry).toBe(true)
    expect(stopped.daysDry).toBe(21)
    expect(stopped.litresPerDay7).toBe(0)
    expect(yearOf(snap()).dry).toBe(false)
    const never = yearOf(snap({ outputLogs: [], breedings: [] }))
    expect(never.dry).toBe(false)
    expect(never.lactationFrom).toBeUndefined()
    expect(never.noDataReason).toBe('noMilk')
    expect(DRY_AFTER_DAYS).toBe(14)
  })

  it('draws the lactation by week, litres a day', () => {
    const y = yearOf(snap())
    expect(y.curve).toHaveLength(11) // 71 days: ten full weeks and a day
    expect(y.curve[0]).toEqual({ week: 1, litresPerDay: 10 })
    expect(y.curve[10].litresPerDay).toBeCloseTo(10, 6)
  })

  it('starts the lactation at the first milking when no calving was recorded', () => {
    const y = yearOf(snap({ breedings: [] }))
    expect(y.fromCalving).toBe(false)
    expect(y.lactationFrom).toBe(CALVED)
  })

  it('knows a cow by her species and a goat by her milk, and lists the active ones for Home', () => {
    const s = snap()
    expect(isDairy(s, cow())).toBe(true)
    expect(isDairy(s, cow({ id: 'g', species: 'goat' }))).toBe(false)
    const milkedGoat = snap({ animals: [cow({ species: 'goat' })] })
    expect(isDairy(milkedGoat, milkedGoat.animals[0])).toBe(true)
    expect(dairyYears(s, computeFarm(s).targets).map((y) => y.animal.id)).toEqual(['cow-1'])
    expect(MILK_WINDOW_DAYS).toBe(28)
  })
})
