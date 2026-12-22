import { describe, expect, it } from 'vitest'
import { computeFarm } from './summary'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type Batch } from '../db/types'
import { headDays, countOn } from './headcount'
import { feedStocks } from './feed'
import { productBook } from './products'
import type { CropType, Product, ProductLog } from '../db/types'

const farmId = 'f1'
function goat(id: string, extra: Partial<Animal> = {}): Animal {
  return {
    id,
    farmId,
    tagNo: id,
    species: 'goat',
    sex: 'female',
    entryDate: '2026-03-01',
    entryType: 'purchased',
    purchasePrice: 500000,
    status: 'active',
    penId: 'p1',
    ...extra,
  }
}
function chicks(id: string, extra: Partial<Batch> = {}): Batch {
  return {
    id,
    farmId,
    name: id,
    species: 'chicken',
    entryDate: '2026-03-01',
    initialCount: 200,
    purchasePrice: 800000,
    status: 'active',
    penId: 'p2',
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
    pens: [
      { id: 'p1', farmId, name: 'Goat shed' },
      { id: 'p2', farmId, name: 'Chick shed' },
    ],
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
    today: '2026-03-30',
    ...over,
  }
}

describe('head-days', () => {
  it('counts an animal inclusively from entry to today', () => {
    const s = snap({ animals: [goat('a1')] })
    const t = { type: 'animal' as const, row: s.animals[0] }
    expect(headDays(s, t, '2026-03-01', '2026-03-30')).toBe(30)
    expect(headDays(s, t, '2026-02-01', '2026-03-10')).toBe(10)
  })
  it('stops counting a sold animal after its exit date', () => {
    const s = snap({
      animals: [goat('a1', { status: 'sold', exitDate: '2026-03-15', exitType: 'live', exitPrice: 700000 })],
    })
    const t = { type: 'animal' as const, row: s.animals[0] }
    expect(headDays(s, t, '2026-03-01', '2026-03-30')).toBe(15)
  })
  it('uses batch count events by date', () => {
    const s = snap({
      batches: [chicks('b1')],
      batchEvents: [{ id: 'e1', farmId, batchId: 'b1', date: '2026-03-11', type: 'died', count: 20 }],
    })
    const t = { type: 'batch' as const, row: s.batches[0] }
    expect(countOn(s, t, '2026-03-10')).toBe(200)
    expect(countOn(s, t, '2026-03-11')).toBe(180)
    expect(headDays(s, t, '2026-03-01', '2026-03-30')).toBe(200 * 10 + 180 * 20)
  })
})

describe('shared expense allocation (worked example from REQUIREMENTS.md)', () => {
  it('splits labour 50/50 between 10 goats and 200 chicks by weighted head-days', () => {
    const animals = Array.from({ length: 10 }, (_, i) => goat(`g${i}`))
    const s = snap({
      animals,
      batches: [chicks('b1')],
      expenses: [
        {
          id: 'x1',
          farmId,
          targetType: 'farm',
          category: 'labour',
          amount: 600000,
          periodStart: '2026-03-01',
          periodEnd: '2026-03-30',
        },
      ],
    })
    const f = computeFarm(s)
    const g0 = f.targets.get('animal:g0')!
    const b1 = f.targets.get('batch:b1')!
    expect(g0.sharedExpense).toBeCloseTo(30000, 0)
    expect(b1.sharedExpense).toBeCloseTo(300000, 0)
    expect(f.unallocatedExpense).toBe(0)
  })
  it('charges a tagged expense directly', () => {
    const s = snap({
      animals: [goat('a1'), goat('a2')],
      expenses: [
        {
          id: 'x1',
          farmId,
          targetType: 'animal',
          targetId: 'a1',
          category: 'other',
          amount: 10000,
          periodStart: '2026-03-01',
          periodEnd: '2026-03-01',
        },
      ],
    })
    const f = computeFarm(s)
    expect(f.targets.get('animal:a1')!.directExpense).toBe(10000)
    expect(f.targets.get('animal:a2')!.directExpense).toBe(0)
  })
})

describe('feed allocation', () => {
  const feedItems = [{ id: 'fi', farmId, name: 'Concentrate', unit: 'kg' as const }]
  it('splits a pen-level feed log by head count', () => {
    const s = snap({
      feedItems,
      animals: [goat('a1'), goat('a2')],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 12000,
          targetType: 'pen',
          targetId: 'p1',
        },
      ],
    })
    const f = computeFarm(s)
    expect(f.targets.get('animal:a1')!.feedCost).toBe(6000)
    expect(f.targets.get('animal:a1')!.feedQtyKg).toBe(2)
  })
  it('does not give pen feed to an animal that had already left', () => {
    const s = snap({
      feedItems,
      animals: [goat('a1'), goat('a2', { status: 'sold', exitDate: '2026-03-05', exitType: 'live', exitPrice: 1 })],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 12000,
          targetType: 'pen',
          targetId: 'p1',
        },
      ],
    })
    const f = computeFarm(s)
    expect(f.targets.get('animal:a1')!.feedCost).toBe(12000)
    expect(f.targets.get('animal:a2')!.feedCost).toBe(0)
  })
  it('charges spoiled feed to the pen and counts it for nothing in the kilos eaten', () => {
    const s = snap({
      feedItems,
      animals: [goat('a1')],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 12000,
          targetType: 'pen',
          targetId: 'p1',
        },
        {
          id: 'l2',
          farmId,
          date: '2026-03-11',
          session: 'morning',
          feedItemId: 'fi',
          qty: 2,
          costAtLog: 6000,
          targetType: 'pen',
          targetId: 'p1',
          wasted: true,
        },
      ],
    })
    const a1 = computeFarm(s).targets.get('animal:a1')!
    expect(a1.feedCost).toBe(18000)
    expect(a1.feedQtyKg).toBe(4)
  })
  it('reprices a log stamped with a cost of 0 from the purchases, as it does an unpriced one', () => {
    const s = snap({
      feedItems,
      animals: [goat('a1')],
      // The grain was bought a week after the ration was first logged: the phone had no price then.
      feedPurchases: [{ id: 'p', farmId, feedItemId: 'fi', date: '2026-03-15', qty: 100, totalCost: 300000 }],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 0,
          targetType: 'animal',
          targetId: 'a1',
        },
      ],
    })
    expect(computeFarm(s).targets.get('animal:a1')!.feedCost).toBe(12000) // 4 kg at ₹30
  })
  it('computes stock and weighted average cost', () => {
    const s = snap({
      feedItems,
      feedPurchases: [
        { id: 'p1', farmId, feedItemId: 'fi', date: '2026-03-01', qty: 50, totalCost: 150000 },
        { id: 'p2', farmId, feedItemId: 'fi', date: '2026-03-15', qty: 50, totalCost: 250000 },
      ],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-20',
          session: 'morning',
          feedItemId: 'fi',
          qty: 14,
          costAtLog: 0,
          targetType: 'pen',
          targetId: 'p1',
        },
      ],
    })
    const [st] = feedStocks(s)
    expect(st.stockQty).toBe(86)
    expect(st.costPerUnit).toBe(4000)
    expect(st.dailyUsage).toBe(1)
    expect(st.daysLeft).toBe(86)
  })
})

describe('profit and growth', () => {
  it('computes ADG, FCR and profit for a goat sold for meat', () => {
    const s = snap({
      feedItems: [{ id: 'fi', farmId, name: 'Concentrate', unit: 'kg' }],
      animals: [
        goat('a1', {
          status: 'sold',
          exitDate: '2026-03-30',
          exitType: 'meat',
          exitWeightKg: 25,
          exitRatePerKg: 40000,
          exitPrice: 1000000,
        }),
      ],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 30,
          costAtLog: 120000,
          targetType: 'animal',
          targetId: 'a1',
        },
      ],
      weightLogs: [
        { id: 'w1', farmId, date: '2026-03-01', targetType: 'animal', targetId: 'a1', weightKg: 20, method: 'scale' },
        { id: 'w2', farmId, date: '2026-03-30', targetType: 'animal', targetId: 'a1', weightKg: 25, method: 'scale' },
      ],
      outputLogs: [
        {
          id: 'o1',
          farmId,
          date: '2026-03-05',
          targetType: 'animal',
          targetId: 'a1',
          type: 'milk',
          qty: 2,
          unit: 'litre',
          pricePerUnit: 6000,
          disposition: 'sold',
        },
      ],
    })
    const f = computeFarm(s)
    const a = f.targets.get('animal:a1')!
    expect(a.daysOnFarm).toBe(30)
    expect(a.weightGainedKg).toBe(5)
    expect(a.adgKg).toBeCloseTo(5 / 29, 5)
    expect(a.fcr).toBe(6)
    expect(a.outputRevenue).toBe(12000)
    expect(a.saleRevenue).toBe(1000000)
    expect(a.profitBefore).toBe(1012000 - 500000 - 120000)
    expect(a.profitAfter).toBe(a.profitBefore)
    expect(f.totalProfit).toBe(a.profitAfter)
  })
  it('does not count home-consumed milk as revenue', () => {
    const s = snap({
      animals: [goat('a1')],
      outputLogs: [
        {
          id: 'o1',
          farmId,
          date: '2026-03-05',
          targetType: 'animal',
          targetId: 'a1',
          type: 'milk',
          qty: 2,
          unit: 'litre',
          pricePerUnit: 6000,
          disposition: 'home',
        },
      ],
    })
    expect(computeFarm(s).targets.get('animal:a1')!.revenue).toBe(0)
  })
  it('computes batch mortality, cost per head and sale revenue', () => {
    const s = snap({
      batches: [chicks('b1')],
      batchEvents: [
        { id: 'e1', farmId, batchId: 'b1', date: '2026-03-11', type: 'died', count: 20 },
        {
          id: 'e2',
          farmId,
          batchId: 'b1',
          date: '2026-03-25',
          type: 'sold',
          count: 80,
          totalWeightKg: 160,
          price: 1600000,
        },
      ],
    })
    const b = computeFarm(s).targets.get('batch:b1')!
    expect(b.currentCount).toBe(100)
    expect(b.deaths).toBe(20)
    expect(b.mortalityPct).toBe(10)
    expect(b.saleRevenue).toBe(1600000)
    expect(b.costPerHead).toBe(8000)
  })
})

describe('what products do to the farm totals', () => {
  const TODAY = '2026-03-30'
  const cow = goat('cow-1', { species: 'cow', purchasePrice: 5000000 })
  /** 60 L kept for products over the month, on ₹1,200 of feed: ₹20 a litre. */
  const dairy = (over: Partial<Snapshot> = {}) =>
    snap({
      animals: [cow],
      feedItems: [{ id: 'maize', farmId, name: 'Maize', unit: 'kg' }],
      feedPurchases: [{ id: 'buy', farmId, feedItemId: 'maize', date: '2026-03-01', qty: 100, totalCost: 200000 }],
      feedLogs: [
        {
          id: 'fed',
          farmId,
          date: '2026-03-28',
          session: 'morning',
          feedItemId: 'maize',
          qty: 60,
          targetType: 'animal',
          targetId: 'cow-1',
        },
      ],
      outputLogs: [
        {
          id: 'milk',
          farmId,
          date: '2026-03-29',
          targetType: 'animal',
          targetId: 'cow-1',
          type: 'milk',
          qty: 60,
          unit: 'litre',
          disposition: 'stored',
        },
      ],
      ...over,
    })
  const paneer: Product = { id: 'paneer', farmId, name: 'Paneer', unit: 'kg', rawType: 'milk' }
  /** 40 L of own milk, 10 L bought for ₹420, 3 kg of maize at ₹20, ₹190 of labour. */
  const batch: ProductLog = {
    id: 'made',
    farmId,
    date: '2026-03-29',
    productId: 'paneer',
    type: 'made',
    qty: 7.5,
    inputs: [
      { id: 'own', kind: 'own', qty: 40, unit: 'litre' },
      { id: 'bought', kind: 'bought', qty: 10, unit: 'litre' },
      { id: 'stock', kind: 'stock', feedItemId: 'maize', qty: 3 },
      { id: 'labour', kind: 'cost', label: 'Labour' },
    ],
    inputCosts: { bought: 42000, labour: 19000 },
  }
  const sale: ProductLog = {
    id: 'sold',
    farmId,
    date: TODAY,
    productId: 'paneer',
    type: 'sold',
    qty: 5,
    pricePerUnit: 38000,
  }
  const makesPaneer = { products: [paneer], productLogs: [batch, sale] }

  it('a farm that makes nothing has the totals it had', () => {
    const f = computeFarm(dairy())
    expect(f.productRevenue).toBe(0)
    expect(f.productCost).toBe(0)
    expect(f.totalRevenue).toBe(0)
    expect(f.totalCost).toBe(5000000 + 120000) // the cow and what she ate
    expect(f.totalProfit).toBe(-5120000)
    // A product defined and never made is still a farm that makes nothing.
    expect(computeFarm(dairy({ products: [paneer] }))).toEqual(f)
  })

  it('sold paneer is revenue; bought milk, labour and stock inputs are cost; own milk is not counted twice', () => {
    const before = computeFarm(dairy())
    const f = computeFarm(dairy(makesPaneer))
    expect(f.productRevenue).toBe(190000)
    expect(f.productCost).toBe(42000 + 19000 + 6000)
    expect(f.totalRevenue).toBe(before.totalRevenue + 190000)
    expect(f.totalCost).toBe(before.totalCost + 67000)
    expect(f.totalProfit).toBe(f.totalRevenue - f.totalCost)
  })

  it('milk kept for products is not revenue to the cow, and her profit is what it was', () => {
    const before = computeFarm(dairy())
    const f = computeFarm(dairy(makesPaneer))
    expect(f.targets.get('animal:cow-1')!.outputRevenue).toBe(0)
    expect(f.targets).toEqual(before.targets)
    expect(f.best).toEqual(before.best)
  })

  it('working out a farm with products ends, and its summary prices the own milk in a batch', () => {
    const s = dairy(makesPaneer)
    const made = productBook(s, { full: { s, f: computeFarm(s) } }).byId.get('paneer')!.batches[0]
    expect(made).toMatchObject({ known: true, cost: 67000 + 40 * 2000 })
  })

  it('an input nobody priced adds nothing, and a log whose product is gone is left out', () => {
    const unpaid = { ...batch, inputCosts: { labour: 19000 } }
    const orphan = { ...sale, id: 'orphan', productId: 'gone' }
    const f = computeFarm(dairy({ products: [paneer], productLogs: [unpaid, sale, orphan] }))
    expect(f.productRevenue).toBe(190000)
    expect(f.productCost).toBe(19000 + 6000)
  })

  /** The dairy with an ₹8,000 field that gave 1,000 kg of grass: ₹8 a kilo. */
  const withField = (over: Partial<Snapshot> = {}) => {
    const co4: CropType = { id: 'co4', farmId, name: 'CO-4', shape: 'fodder', unit: 'kg', feedItemId: 'grass' }
    const s = dairy({
      ...makesPaneer,
      feedItems: [
        { id: 'maize', farmId, name: 'Maize', unit: 'kg' },
        { id: 'grass', farmId, name: 'Grass', unit: 'kg' },
      ],
      cropTypes: [co4],
      batches: [chicks('field', { species: 'crop', kind: 'crop', cropTypeId: 'co4', initialCount: 1, penId: 'p1' })],
      ...over,
    })
    s.outputLogs.push({
      id: 'cut',
      farmId,
      date: '2026-03-20',
      targetType: 'batch',
      targetId: 'field',
      type: 'harvest',
      qty: 1000,
      unit: 'kg',
      disposition: 'fed_back',
    })
    return s
  }
  const grass = (qty: number) => ({ id: 'g', kind: 'stock' as const, feedItemId: 'grass', qty })

  it('on a farm that grows its own fodder the products are counted once, and the grass in them stays with its field', () => {
    const s = withField()
    // The paneer was wrapped in 2 kg of grass.
    const wrapped = { ...batch, inputs: [...batch.inputs!, grass(2)] }
    const before = computeFarm({ ...s, productLogs: [] })
    const f = computeFarm({ ...s, productLogs: [wrapped, sale] })
    expect(f.grownPurchases).toHaveLength(1)
    expect(f.productRevenue).toBe(190000)
    expect(f.productCost).toBe(67000)
    expect(f.totalRevenue).toBe(before.totalRevenue + 190000)
    expect(f.totalCost).toBe(before.totalCost + 67000)
    // What the batch cost still has the grass in it: 40 L of own milk at ₹20, the rest, ₹16 of grass.
    const book = productBook({ ...s, productLogs: [wrapped, sale] }, { full: { s, f } })
    expect(book.byId.get('paneer')!.batches[0].cost).toBe(80000 + 67000 + 1600)
  })

  it('a field whose grass all went into a product costs the farm what the field cost', () => {
    const pressed = { ...batch, inputs: [grass(1000)], inputCosts: undefined }
    const f = computeFarm(
      withField({ animals: [], feedLogs: [], outputLogs: [], products: [paneer], productLogs: [pressed] }),
    )
    expect(f.productCost).toBe(0)
    expect(f.totalCost).toBe(800000)
    expect(f.totalProfit).toBe(-800000)
  })

  it('of a feed both bought and grown, only what was paid for the bought part is added', () => {
    const bought = { id: 'hay', farmId, feedItemId: 'grass', date: '2026-03-10', qty: 1000, totalCost: 400000 }
    // ₹4,000 bought and ₹8,000 grown over 2,000 kg: ₹6 a kilo, ₹2 of it paid for.
    const s = withField({ feedPurchases: [bought], productLogs: [{ ...batch, inputs: [grass(100)] }] })
    const f = computeFarm(s)
    expect(f.productCost).toBe(20000)
    expect(productBook(s, { full: { s, f } }).byId.get('paneer')!.batches[0].cost).toBe(60000)
  })
})
