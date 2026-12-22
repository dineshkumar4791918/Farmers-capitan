// What the farm's own raw material cost to produce (item 22): a litre and an egg over the 28 days
// ending on the batch, a harvest over the lots that gave one in the last year, manure nothing.
import { describe, expect, test } from 'vitest'
import { HARVEST_LOOKBACK_DAYS, RAW_WINDOW_DAYS, keepingCost, rawCostOn } from './keeping'
import { computeFarm } from './summary'
import { addDays } from './dates'
import type { FullSnapshot } from './snapshot'
import type { Animal, Batch, CropType, Expense, FeedLog, HealthLog, OutputLog, ProductRawType } from '../db/types'
import { FARM, MAIZE, TODAY, snapshot } from '../test/fixtures'

const farmId = FARM.id
const ago = (n: number) => addDays(TODAY, -n)
const FIRST_DAY = ago(RAW_WINDOW_DAYS - 1)

let n = 0
const id = (p: string) => `${p}-${++n}`

const animal = (tagNo: string, over: Partial<Animal> = {}): Animal => ({
  id: tagNo,
  farmId,
  tagNo,
  species: 'cow',
  sex: 'female',
  entryType: 'purchased',
  entryDate: ago(300),
  purchasePrice: 5_000_000,
  penId: 'pen-1',
  status: 'active',
  ...over,
})
const batch = (name: string, over: Partial<Batch> = {}): Batch => ({
  id: name,
  farmId,
  name,
  species: 'chicken',
  kind: 'layer',
  entryDate: ago(300),
  initialCount: 10,
  purchasePrice: 900_000,
  penId: 'pen-1',
  status: 'active',
  ...over,
})
const penFeed = (cost: number, date = ago(3)): FeedLog => ({
  id: id('feed'),
  farmId,
  date,
  session: 'morning',
  feedItemId: MAIZE.id,
  qty: 1,
  costAtLog: cost,
  targetType: 'pen',
  targetId: 'pen-1',
})
const output = (targetId: string, qty: number, over: Partial<OutputLog> = {}): OutputLog => ({
  id: id('out'),
  farmId,
  date: ago(2),
  targetType: 'animal',
  targetId,
  type: 'milk',
  qty,
  unit: 'litre',
  disposition: 'stored',
  ...over,
})
const eggs = (targetId: string, qty: number): OutputLog =>
  output(targetId, qty, { targetType: 'batch', type: 'eggs', unit: 'count' })
const harvest = (targetId: string, qty: number, over: Partial<OutputLog> = {}): OutputLog =>
  output(targetId, qty, { targetType: 'batch', type: 'harvest', unit: 'kg', ...over })
const health = (targetId: string, cost: number): HealthLog => ({
  id: id('health'),
  farmId,
  date: ago(5),
  targetType: 'animal',
  targetId,
  type: 'treatment',
  name: 'Mastitis',
  cost,
})
const expense = (amount: number, periodStart = ago(10), periodEnd = ago(1)): Expense => ({
  id: id('exp'),
  farmId,
  targetType: 'farm',
  category: 'labour',
  amount,
  periodStart,
  periodEnd,
})
const costOf = (s: FullSnapshot, rawType: ProductRawType, rawCropTypeId?: string, date = TODAY) =>
  rawCostOn(s, computeFarm(s), { rawType, rawCropTypeId }, date)

describe('milk', () => {
  const herd = [animal('c1'), animal('c2'), animal('dry')]
  const milk = [output('c1', 40, { disposition: 'sold', pricePerUnit: 4500 }), output('c2', 60)]

  test('a litre costs the herd’s 28 days divided by its milk', () => {
    const s = snapshot({
      animals: herd,
      feedLogs: [penFeed(14000, FIRST_DAY), penFeed(14000, TODAY)],
      healthLogs: [health('c1', 2000)],
      expenses: [expense(3000)],
      outputLogs: milk,
    })
    const c = costOf(s, 'milk')
    expect(c).toEqual({ ok: true, perUnit: expect.closeTo((28000 + 2000 + 3000) / 100) })
  })

  test('the dry cow carries cost and the purchase price does not', () => {
    const s = snapshot({
      animals: herd,
      feedLogs: [penFeed(28000), { ...penFeed(7000), targetType: 'animal', targetId: 'dry' }],
      outputLogs: milk,
    })
    expect(costOf(s, 'milk')).toEqual({ ok: true, perUnit: expect.closeTo(350) })
  })

  test('a goat in the same pen takes its share away from the milk', () => {
    const s = snapshot({
      animals: [...herd, animal('goat', { species: 'goat' })],
      feedLogs: [penFeed(28000)],
      expenses: [expense(4000)],
      outputLogs: milk,
    })
    expect(costOf(s, 'milk')).toEqual({ ok: true, perUnit: expect.closeTo((21000 + 3000) / 100) })
  })

  test('an expense half inside the window counts half', () => {
    const s = snapshot({
      animals: herd,
      feedLogs: [penFeed(28000)],
      expenses: [expense(3000, addDays(FIRST_DAY, -5), addDays(FIRST_DAY, 4)), expense(9000, ago(90), ago(60))],
      outputLogs: milk,
    })
    expect(costOf(s, 'milk')).toEqual({ ok: true, perUnit: expect.closeTo(295) })
  })

  test('feed logged the day before the window and the day after the batch do not count', () => {
    const date = ago(1)
    const dayBefore = addDays(date, -RAW_WINDOW_DAYS)
    const s = snapshot({
      animals: herd,
      // Out of date order, as rows arrive from sync.
      feedLogs: [penFeed(50000, TODAY), penFeed(28000, date), penFeed(70000, dayBefore)],
      outputLogs: [...milk, output('c1', 500, { date: TODAY }), output('c1', 500, { date: dayBefore })],
    })
    expect(costOf(s, 'milk', undefined, date)).toEqual({ ok: true, perUnit: expect.closeTo(280) })
  })

  test('no feed in the window is missing feed; no milk is missing output', () => {
    const unfed = snapshot({ animals: herd, expenses: [expense(3000)], outputLogs: milk })
    expect(costOf(unfed, 'milk')).toEqual({ ok: false, missing: 'feed' })
    const unmilked = snapshot({ animals: herd, feedLogs: [penFeed(28000)] })
    expect(costOf(unmilked, 'milk')).toEqual({ ok: false, missing: 'output' })
  })

  test('the same question of the same snapshot and summary is answered once', () => {
    const s = snapshot({ animals: herd, feedLogs: [penFeed(28000)], outputLogs: milk })
    const f = computeFarm(s)
    const today = rawCostOn(s, f, { rawType: 'milk' }, TODAY)
    expect(rawCostOn(s, f, { rawType: 'milk' }, TODAY)).toBe(today)
    expect(rawCostOn(s, f, { rawType: 'milk' }, ago(1))).not.toBe(today)
  })

  test('a batch priced after others gets the figure it would get on its own', () => {
    const s = snapshot({
      animals: herd,
      feedLogs: [penFeed(14000, ago(40)), penFeed(21000, ago(20)), penFeed(7000, TODAY)],
      healthLogs: [health('c1', 2000)],
      // Cut by the window at a different place on each date.
      expenses: [expense(3000, ago(45), ago(16)), expense(6000, ago(15), ago(1))],
      outputLogs: [...milk, output('c1', 30, { date: ago(30) })],
    })
    const f = computeFarm(s)
    // Each date shares days, and whole or cut bills, with the ones before it.
    for (let n = 25; n >= 0; n--) {
      const alone = rawCostOn({ ...s }, f, { rawType: 'milk' }, ago(n))
      const after = rawCostOn(s, f, { rawType: 'milk' }, ago(n))
      expect(alone.ok && after.ok, `${n} days ago`).toBe(true)
      if (alone.ok && after.ok) expect(after.perUnit).toBeCloseTo(alone.perUnit, 8)
    }
  })
})

test('keepingCost is what fell on the targets asked about, not on the farm', () => {
  const s = snapshot({
    animals: [animal('c1'), animal('c2')],
    feedLogs: [penFeed(20000)],
    healthLogs: [health('c1', 2000)],
  })
  const cost = keepingCost(s, [{ type: 'animal', row: s.animals[0] }], FIRST_DAY, TODAY, s.feedPurchases)
  expect(cost).toBeCloseTo(12000)
})

test('eggs pool every layer flock, laying or not', () => {
  const s = snapshot({
    batches: [batch('hens'), batch('pullets'), batch('broilers', { kind: undefined })],
    feedLogs: [penFeed(30000)],
    outputLogs: [eggs('hens', 100)],
  })
  // A third of the pen's feed is the broilers'.
  expect(costOf(s, 'eggs')).toEqual({ ok: true, perUnit: expect.closeTo(200) })
})

test('manure costs nothing', () => {
  expect(costOf(snapshot(), 'manure')).toEqual({ ok: true, perUnit: 0 })
})

test('a product with no raw output of the farm’s own has no raw cost', () => {
  expect(costOf(snapshot(), 'other')).toEqual({ ok: false, missing: 'output' })
  expect(costOf(snapshot(), 'product')).toEqual({ ok: false, missing: 'output' })
})

describe('harvest', () => {
  const type = (over: Partial<CropType> = {}): CropType => ({
    id: 'groundnut',
    farmId,
    name: 'Groundnut',
    shape: 'season',
    unit: 'kg',
    ...over,
  })
  const lot = (name: string, cost: number, over: Partial<Batch> = {}): Batch =>
    batch(name, {
      species: 'crop',
      kind: 'crop',
      cropTypeId: 'groundnut',
      entryDate: ago(500),
      purchasePrice: cost,
      penId: undefined,
      ...over,
    })

  test('a harvest costs the weighted cost per unit of the lots that harvested in the last year', () => {
    const s = snapshot({
      cropTypes: [type()],
      batches: [lot('A', 3000), lot('B', 2000), lot('old', 90000), lot('other', 90000, { cropTypeId: 'chilli' })],
      outputLogs: [
        harvest('A', 300, { date: ago(HARVEST_LOOKBACK_DAYS) }),
        harvest('B', 100),
        harvest('old', 100, { date: ago(400) }),
        harvest('other', 100),
      ],
    })
    expect(costOf(s, 'harvest', 'groundnut')).toEqual({ ok: true, perUnit: expect.closeTo(12.5) })
  })

  test('the weight is what a lot gave in the year, not in its life', () => {
    const s = snapshot({
      cropTypes: [type()],
      batches: [lot('A', 3000), lot('B', 2000)],
      outputLogs: [harvest('A', 200, { date: ago(400) }), harvest('A', 100), harvest('B', 100)],
    })
    expect(costOf(s, 'harvest', 'groundnut')).toEqual({ ok: true, perUnit: expect.closeTo(15) })
  })

  test('a grove counts in its own unit, without what the palms cost to plant', () => {
    const s = snapshot({
      cropTypes: [
        type({ id: 'coconut', shape: 'standing', unit: 'nos', grades: [{ id: 'copra', name: 'Copra', unit: 'kg' }] }),
      ],
      batches: [
        lot('north', 500000, { kind: 'grove', cropTypeId: 'coconut' }),
        lot('south', 500000, { kind: 'grove', cropTypeId: 'coconut' }),
      ],
      expenses: [
        { ...expense(4000), targetType: 'batch', targetId: 'north' },
        { ...expense(2000), targetType: 'batch', targetId: 'south' },
      ],
      outputLogs: [
        harvest('north', 100, { unit: 'nos' }),
        harvest('north', 900, { grade: 'copra' }),
        harvest('south', 100, { unit: 'nos' }),
      ],
    })
    // 40 and 20 a nut, a hundred nuts each: the copra is not nuts and weighs nothing.
    expect(costOf(s, 'harvest', 'coconut')).toEqual({ ok: true, perUnit: expect.closeTo(30) })
  })

  test('no harvest in the year, or no crop named, is missing harvest', () => {
    const s = snapshot({
      cropTypes: [type()],
      batches: [lot('A', 3000), lot('unnamed', 3000, { cropTypeId: undefined })],
      outputLogs: [harvest('A', 100, { date: ago(400) }), harvest('unnamed', 100)],
    })
    expect(costOf(s, 'harvest', 'groundnut')).toEqual({ ok: false, missing: 'harvest' })
    expect(costOf(s, 'harvest')).toEqual({ ok: false, missing: 'harvest' })
  })

  test('a fodder crop is not a raw material', () => {
    const s = snapshot({
      cropTypes: [type({ shape: 'fodder' })],
      batches: [lot('A', 3000)],
      outputLogs: [harvest('A', 300)],
    })
    expect(costOf(s, 'harvest', 'groundnut')).toEqual({ ok: false, missing: 'harvest' })
  })
})

describe('two summaries of one snapshot', () => {
  // computeFarm prices a fodder farm in two passes, so one snapshot can be asked about with either.
  const lot = (name: string, cropTypeId: string, cost: number) =>
    batch(name, { species: 'crop', kind: 'crop', cropTypeId, purchasePrice: cost, penId: undefined })

  test('a litre is priced from the summary it was asked with', () => {
    const s = snapshot({
      feedItems: [MAIZE, { id: 'grass', farmId, name: 'Grass', unit: 'kg' }],
      cropTypes: [{ id: 'napier', farmId, name: 'Napier', shape: 'fodder', unit: 'kg', feedItemId: 'grass' }],
      animals: [animal('c1')],
      batches: [lot('plot', 'napier', 5000)],
      feedLogs: [penFeed(1000), { ...penFeed(0), feedItemId: 'grass', qty: 100, costAtLog: undefined }],
      outputLogs: [harvest('plot', 100, { date: ago(10), disposition: 'fed_back' }), output('c1', 100)],
    })
    const final = computeFarm(s)
    const boughtOnly = { ...final, grownPurchases: [] }
    expect(rawCostOn(s, boughtOnly, { rawType: 'milk' }, TODAY)).toEqual({ ok: true, perUnit: expect.closeTo(10) })
    expect(rawCostOn(s, final, { rawType: 'milk' }, TODAY)).toEqual({ ok: true, perUnit: expect.closeTo(60) })
  })

  test('a harvest is priced from the summary it was asked with', () => {
    const s = snapshot({
      cropTypes: [{ id: 'groundnut', farmId, name: 'Groundnut', shape: 'season', unit: 'kg' }],
      batches: [lot('A', 'groundnut', 3000)],
      outputLogs: [harvest('A', 100)],
    })
    const raw = { rawType: 'harvest' as const, rawCropTypeId: 'groundnut' }
    const f = computeFarm(s)
    const sum = f.targets.get('batch:A')!
    const dearer = { ...f, targets: new Map([['batch:A', { ...sum, costBeforeShared: 6000 }]]) }
    expect(rawCostOn(s, f, raw, TODAY)).toEqual({ ok: true, perUnit: expect.closeTo(30) })
    expect(rawCostOn(s, dearer, raw, TODAY)).toEqual({ ok: true, perUnit: expect.closeTo(60) })
  })
})
