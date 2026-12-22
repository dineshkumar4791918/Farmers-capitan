// Item 15's done line, in numbers: a groundnut lot on a two-acre plot with seed, two fertilizer
// applications and ploughing labour, harvested at 800 kg and sold at ₹60, must show the right
// cost per kg, break-even price and profit. Everything else here is the cost-sharing rule that
// makes those numbers right: a crop draws on a plot by its area, and a farm-wide expense is not
// divided between goats and groundnut by pretending head-days and acres are the same unit.

import { describe, expect, it } from 'vitest'
import { cropSeason, cropSeasons, cropTypeName, flocks, harvestUnitOf } from './crop'
import { computeFarm } from './summary'
import type { Snapshot } from './snapshot'
import {
  DEFAULT_SPECIES_WEIGHTS,
  type Animal,
  type Batch,
  type CropType,
  type Expense,
  type OutputLog,
  type Product,
  type ProductLog,
} from '../db/types'

const farmId = 'f1'
const rs = (rupees: number) => Math.round(rupees * 100)
const TODAY = '2026-09-18'
const PLANTED = '2026-06-05' // 105 days before today

const GROUNDNUT: CropType = {
  id: 'ct-groundnut',
  farmId,
  name: 'Groundnut',
  nameTa: 'நிலக்கடலை',
  shape: 'season',
  unit: 'kg',
  schedules: [
    { id: 'r-top', kind: 'apply', category: 'fertilizer', name: 'Top dressing', firstDueDays: 25 },
    { id: 'r-harvest', kind: 'harvest', name: 'Harvest', firstDueDays: 105 },
  ],
}

function lot(over: Partial<Batch> = {}): Batch {
  return {
    id: 'lot-1',
    farmId,
    name: 'Groundnut 2026',
    species: 'crop',
    kind: 'crop',
    cropTypeId: GROUNDNUT.id,
    entryDate: PLANTED,
    initialCount: 1,
    areaPlanted: 2,
    areaUnit: 'acre',
    purchasePrice: rs(3500), // seed and planting
    penId: 'plot-1',
    status: 'active',
    ...over,
  }
}

function harvest(over: Partial<OutputLog> = {}): OutputLog {
  return {
    id: 'h-1',
    farmId,
    date: '2026-09-17',
    targetType: 'batch',
    targetId: 'lot-1',
    type: 'harvest',
    qty: 800,
    unit: 'kg',
    disposition: 'stored',
    ...over,
  }
}

/** ₹4,000 of ploughing labour charged straight to the lot. */
const PLOUGHING: Expense = {
  id: 'e-plough',
  farmId,
  targetType: 'batch',
  targetId: 'lot-1',
  category: 'labour',
  amount: rs(4000),
  periodStart: PLANTED,
  periodEnd: PLANTED,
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
      { id: 'plot-1', farmId, name: 'North field', kind: 'plot', area: 2, areaUnit: 'acre' },
      { id: 'pen-1', farmId, name: 'Goat shed' },
    ],
    animals: [],
    batches: [],
    batchEvents: [],
    // 100 kg of urea for ₹5,000: ₹50 a kg.
    feedItems: [{ id: 'urea', farmId, name: 'Urea', unit: 'kg', category: 'fertilizer' }],
    feedPurchases: [{ id: 'buy-urea', farmId, feedItemId: 'urea', date: PLANTED, qty: 100, totalCost: rs(5000) }],
    // Two applications of 50 kg, straight onto the lot: ₹2,500 each.
    feedLogs: [
      {
        id: 'a1',
        farmId,
        date: '2026-06-05',
        session: 'morning',
        feedItemId: 'urea',
        qty: 50,
        targetType: 'batch',
        targetId: 'lot-1',
      },
      {
        id: 'a2',
        farmId,
        date: '2026-06-30',
        session: 'morning',
        feedItemId: 'urea',
        qty: 50,
        targetType: 'batch',
        targetId: 'lot-1',
      },
    ],
    weightLogs: [],
    outputLogs: [],
    healthLogs: [],
    expenses: [PLOUGHING],
    breedings: [],
    penMoves: [],
    cropTypes: [GROUNDNUT],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}

const seasonOf = (s: Snapshot, id = 'lot-1') => {
  const f = computeFarm(s)
  const row = s.batches.find((b) => b.id === id)!
  return cropSeason(s, row, f.targets.get(`batch:${id}`)!)
}

describe('a season of groundnut', () => {
  it('adds up seed, inputs and labour into a cost per kg', () => {
    const s = snap({ batches: [lot()], outputLogs: [harvest()] })
    const c = seasonOf(s)
    // ₹3,500 seed + ₹5,000 of urea + ₹4,000 ploughing = ₹12,500.
    expect(c.cost).toBe(rs(12500))
    expect(c.harvestedQty).toBe(800)
    expect(c.costPerUnit).toBeCloseTo(rs(12500) / 800, 6) // ₹15.625 a kg
    expect(c.unit).toBe('kg')
    expect(c.days).toBe(106) // planted to today, inclusive
  })

  it('prices the unsold harvest at what it must fetch, and the sale at what it did', () => {
    // Nothing sold yet: every kg in the barn has to cover the whole season.
    const stored = seasonOf(snap({ batches: [lot()], outputLogs: [harvest()] }))
    expect(stored.storedQty).toBe(800)
    expect(stored.breakEvenPrice).toBeCloseTo(rs(12500) / 800, 6)
    expect(stored.revenue).toBe(0)
    expect(stored.profit).toBe(-rs(12500))
    expect(stored.avgPriceSold).toBeUndefined()

    // 500 kg sold at ₹60 already covers the season, so the 300 kg left is profit at any price.
    const part = seasonOf(
      snap({
        batches: [lot()],
        outputLogs: [
          harvest({ id: 'h-sold', qty: 500, disposition: 'sold', pricePerUnit: rs(60) }),
          harvest({ id: 'h-store', qty: 300, disposition: 'stored' }),
        ],
      }),
    )
    expect(part.soldQty).toBe(500)
    expect(part.storedQty).toBe(300)
    expect(part.revenue).toBe(rs(60) * 500)
    expect(part.breakEvenPrice).toBe(0)
    expect(part.avgPriceSold).toBe(rs(60))
  })

  it('all 800 kg at ₹60 is ₹48,000 in, ₹12,500 out and ₹35,500 of profit', () => {
    const s = snap({
      batches: [lot()],
      outputLogs: [harvest({ disposition: 'sold', pricePerUnit: rs(60) })],
    })
    const c = seasonOf(s)
    expect(c.revenue).toBe(rs(48000))
    expect(c.cost).toBe(rs(12500))
    expect(c.profit).toBe(rs(35500))
    expect(c.costPerUnit).toBeCloseTo(1562.5, 6) // ₹15.625 a kg, kept as paise and not rounded
    // Nothing is left in the barn, so there is no price left to ask for: the screen says so.
    expect(c.breakEvenPrice).toBeUndefined()
  })

  it('is the same arithmetic the farm summary already does for a batch', () => {
    const s = snap({ batches: [lot()], outputLogs: [harvest({ disposition: 'sold', pricePerUnit: rs(60) })] })
    const f = computeFarm(s)
    const sum = f.targets.get('batch:lot-1')!
    expect(sum.purchasePrice).toBe(rs(3500))
    expect(sum.feedCost).toBe(rs(5000))
    expect(sum.directExpense).toBe(rs(4000))
    expect(sum.profitAfter).toBe(rs(35500))
    // A crop lot is never a flock: it is out of the batch and bird counts on the morning screen.
    expect(f.activeBatches).toBe(0)
    expect(f.activeBirds).toBe(0)
    expect(f.activeCrops).toBe(1)
    expect(flocks(s)).toEqual([])
  })
})

describe('harvest that went into a product', () => {
  const oil: Product = {
    id: 'oil',
    farmId,
    name: 'Groundnut oil',
    unit: 'litre',
    rawType: 'harvest',
    rawCropTypeId: GROUNDNUT.id,
  }
  const pressed = (qty: number, id = 'made'): ProductLog => ({
    id,
    farmId,
    date: TODAY,
    productId: 'oil',
    type: 'made',
    qty: qty / 2.5,
    inputs: [{ id: 'own', kind: 'own', qty, unit: 'kg' }],
  })
  const season = (stored: number, ...productLogs: ProductLog[]) =>
    seasonOf(snap({ batches: [lot()], outputLogs: [harvest({ qty: stored })], products: [oil], productLogs }))

  it('harvest drawn into a product leaves the store, and break-even is asked of what is left', () => {
    const before = season(300)
    expect(before).toMatchObject({ storedQty: 300, toProductsQty: 0 })
    const c = season(300, pressed(100))
    expect(c.storedQty).toBe(200)
    expect(c.toProductsQty).toBe(100)
    expect(c.breakEvenPrice).toBeCloseTo(rs(12500) / 200, 6)
    // The season is not credited for it, and a kilo cost what it cost.
    expect(c).toMatchObject({ harvestedQty: 300, revenue: 0, profit: before.profit, costPerUnit: before.costPerUnit })
  })

  it('with all of it pressed nothing is in store and there is no price left to ask', () => {
    const c = season(0.3, pressed(0.1, 'a'), pressed(0.1, 'b'), pressed(0.1, 'c'))
    expect(c.storedQty).toBe(0)
    expect(c.breakEvenPrice).toBeUndefined()
    // A batch that says it used more than was logged takes what there was.
    expect(season(300, pressed(500))).toMatchObject({ storedQty: 0, toProductsQty: 300 })
  })

  it('takes the oldest lot first', () => {
    const s = snap({
      batches: [lot(), lot({ id: 'lot-2' })],
      outputLogs: [harvest(), harvest({ id: 'h-old', targetId: 'lot-2', qty: 60, date: '2026-09-10' })],
      products: [oil],
      productLogs: [pressed(100)],
    })
    const [one, two] = ['lot-1', 'lot-2'].map((id) => seasonOf(s, id))
    expect(two).toMatchObject({ storedQty: 0, toProductsQty: 60 })
    expect(one).toMatchObject({ storedQty: 760, toProductsQty: 40 })
  })
})

describe('what a crop draws on a plot', () => {
  const brinjal = (): Batch =>
    lot({ id: 'lot-2', name: 'Brinjal', cropTypeId: GROUNDNUT.id, areaPlanted: 50, areaUnit: 'cent' })

  it('splits a plot expense by area, not by plant count', () => {
    // Two acres of groundnut and half an acre of brinjal on the same plot: 4 to 1.
    const s = snap({
      batches: [lot({ initialCount: 20000 }), brinjal()],
      expenses: [
        {
          id: 'e-water',
          farmId,
          targetType: 'pen',
          targetId: 'plot-1',
          category: 'water',
          amount: rs(5000),
          periodStart: PLANTED,
          periodEnd: TODAY,
        },
      ],
    })
    const f = computeFarm(s)
    const a = f.targets.get('batch:lot-1')!.directExpense
    const b = f.targets.get('batch:lot-2')!.directExpense
    expect(a + b).toBeCloseTo(rs(5000), 6)
    expect(a / b).toBeCloseTo(4, 6)
  })

  it('splits an input spread over the plot by area too', () => {
    const s = snap({
      batches: [lot({ initialCount: 20000 }), brinjal()],
      feedLogs: [
        {
          id: 'a-plot',
          farmId,
          date: '2026-07-01',
          session: 'morning',
          feedItemId: 'urea',
          qty: 100,
          targetType: 'pen',
          targetId: 'plot-1',
        },
      ],
    })
    const f = computeFarm(s)
    expect(f.targets.get('batch:lot-1')!.feedCost / f.targets.get('batch:lot-2')!.feedCost).toBeCloseTo(4, 6)
    expect(f.unallocatedFeedCost).toBe(0)
  })

  it('lets a grove given an area share the plot by land instead of by palms', () => {
    // Sixty palms over an acre and a two-acre groundnut season under them: by land, 1 to 2.
    // Without the area the palms would count as sixty against the season's two acres.
    const grove = (over: Partial<Batch> = {}): Batch =>
      lot({
        id: 'grove-1',
        name: 'Palms',
        kind: 'grove',
        initialCount: 60,
        areaPlanted: undefined,
        areaUnit: undefined,
        ...over,
      })
    const water = {
      id: 'e-water',
      farmId,
      targetType: 'pen' as const,
      targetId: 'plot-1',
      category: 'water' as const,
      amount: rs(3000),
      periodStart: PLANTED,
      periodEnd: TODAY,
    }
    const byPalms = computeFarm(snap({ batches: [lot(), grove()], expenses: [water] }))
    expect(
      byPalms.targets.get('batch:grove-1')!.directExpense / byPalms.targets.get('batch:lot-1')!.directExpense,
    ).toBeCloseTo(30, 6)
    const byLand = computeFarm(
      snap({ batches: [lot(), grove({ areaPlanted: 1, areaUnit: 'acre' })], expenses: [water] }),
    )
    expect(byLand.targets.get('batch:grove-1')!.directExpense).toBeCloseTo(rs(1000), 6)
    expect(byLand.targets.get('batch:lot-1')!.directExpense).toBeCloseTo(rs(2000), 6)
  })

  it('splits evenly between lots planted without an area', () => {
    const s = snap({
      batches: [lot({ areaPlanted: undefined, areaUnit: undefined }), brinjal()],
      expenses: [
        {
          id: 'e-water',
          farmId,
          targetType: 'pen',
          targetId: 'plot-1',
          category: 'water',
          amount: rs(1000),
          periodStart: TODAY,
          periodEnd: TODAY,
        },
      ],
    })
    const f = computeFarm(s)
    // One acre-equivalent each against half an acre: the groundnut's fallback of one, and the
    // brinjal's fifty cents. Both get a share, and nothing is left unallocated.
    expect(f.unallocatedExpense).toBe(0)
    expect(f.targets.get('batch:lot-1')!.directExpense).toBeGreaterThan(0)
    expect(f.targets.get('batch:lot-2')!.directExpense).toBeGreaterThan(0)
  })
})

describe('a farm-wide expense', () => {
  const goat = (): Animal => ({
    id: 'a1',
    farmId,
    tagNo: 'G-1',
    species: 'goat',
    sex: 'female',
    entryDate: PLANTED,
    entryType: 'purchased',
    purchasePrice: rs(5000),
    penId: 'pen-1',
    status: 'active',
  })
  const wages: Expense = {
    id: 'e-wages',
    farmId,
    targetType: 'farm',
    category: 'labour',
    amount: rs(9000),
    periodStart: PLANTED,
    periodEnd: TODAY,
  }

  it('goes to the animals on a farm that keeps both, never to the crop', () => {
    const s = snap({ animals: [goat()], batches: [lot()], expenses: [wages] })
    const f = computeFarm(s)
    expect(f.targets.get('animal:a1')!.sharedExpense).toBe(rs(9000))
    expect(f.targets.get('batch:lot-1')!.sharedExpense).toBe(0)
    expect(f.unallocatedExpense).toBe(0)
  })

  it('goes to the crops when there are no animals to carry it', () => {
    const s = snap({
      farm: { ...snap().farm, keeps: 'crops' },
      batches: [lot(), lot({ id: 'lot-2', name: 'Brinjal', areaPlanted: 50, areaUnit: 'cent' })],
      expenses: [wages],
    })
    const f = computeFarm(s)
    const a = f.targets.get('batch:lot-1')!.sharedExpense
    const b = f.targets.get('batch:lot-2')!.sharedExpense
    expect(a + b).toBeCloseTo(rs(9000), 6)
    expect(a / b).toBeCloseTo(4, 6)
    expect(f.unallocatedExpense).toBe(0)
  })
})

describe('reading a crop', () => {
  it('shows the Tamil name to a Tamil reader and the typed name to everyone else', () => {
    expect(cropTypeName(GROUNDNUT, 'ta')).toBe('நிலக்கடலை')
    expect(cropTypeName(GROUNDNUT, 'en')).toBe('Groundnut')
    // A crop the farmer never named in Tamil reads the same in both.
    expect(cropTypeName({ name: 'Ragi' }, 'ta')).toBe('Ragi')
    expect(cropTypeName(undefined, 'en')).toBe('')
  })

  it('falls back to kg when the crop type has gone', () => {
    const s = snap({ batches: [lot({ cropTypeId: 'deleted' })] })
    expect(harvestUnitOf(s, s.batches[0])).toBe('kg')
    expect(cropSeasons(s, computeFarm(s).targets)).toHaveLength(1)
  })
})

describe('a season counted in plants', () => {
  // 200 brinjal seedlings at ₹1,000; 20 die and 20 are set into the gaps at ₹300 (item 15
  // follow-up, 2026-09-19): the count is back to 200 and the replacements are planting cost.
  const brinjal = () => lot({ id: 'lot-b', name: 'Brinjal', initialCount: 200, purchasePrice: rs(1000) })
  const events = [
    { id: 'ev-lost', farmId, batchId: 'lot-b', date: '2026-07-01', type: 'died' as const, count: 20 },
    { id: 'ev-added', farmId, batchId: 'lot-b', date: '2026-07-10', type: 'added' as const, count: 20, price: rs(300) },
  ]

  it('counts plants lost and plants set into the gaps, and costs the replacements as planting', () => {
    const s = snap({ batches: [brinjal()], batchEvents: events, feedLogs: [], expenses: [] })
    const c = seasonOf(s, 'lot-b')
    expect(c.lostCount).toBe(20)
    expect(c.addedCount).toBe(20)
    const sum = computeFarm(s).targets.get('batch:lot-b')!
    expect(sum.currentCount).toBe(200)
    expect(sum.purchasePrice).toBe(rs(1300)) // ₹1,000 of seedlings and ₹300 more
    expect(c.cost).toBe(rs(1300))
  })

  it('prices nothing for a replanting a worker logged, and the count still moves', () => {
    const s = snap({
      batches: [brinjal()],
      batchEvents: [events[0], { ...events[1], price: undefined }],
      feedLogs: [],
      expenses: [],
    })
    const sum = computeFarm(s).targets.get('batch:lot-b')!
    expect(sum.currentCount).toBe(200)
    expect(sum.purchasePrice).toBe(rs(1000))
  })
})
