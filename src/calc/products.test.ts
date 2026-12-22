// What a batch cost, what a product costs on average, and whether making it beat selling the raw
// (item 22). The first test is the done line of docs/PRODUCT_PLAN.md, by hand.
import { describe, expect, test } from 'vitest'
import { againstRaw, againstRawSince, productBook } from './products'
import { rawCostOn } from './keeping'
import { computeFarm } from './summary'
import { addDays } from './dates'
import type { Snapshot } from './snapshot'
import type { Animal, FeedItem, FeedLog, OutputLog, Product, ProductInput, ProductLog } from '../db/types'
import { FARM, HAY, MAIZE, MAIZE_PURCHASE, TODAY, snapshot } from '../test/fixtures'

const farmId = FARM.id
const ago = (n: number) => addDays(TODAY, -n)

let n = 0
const id = (p: string) => `${p}-${++n}`

const cow = (tagNo: string): Animal => ({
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
})
const herd = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map(cow)
const feedLogs: FeedLog[] = [
  {
    id: 'fed',
    farmId,
    date: ago(3),
    session: 'morning',
    feedItemId: MAIZE.id,
    qty: 1,
    costAtLog: 120000,
    targetType: 'pen',
    targetId: 'pen-1',
  },
]
const milk: OutputLog[] = herd.map((c) => ({
  id: `milk-${c.id}`,
  farmId,
  date: ago(1),
  targetType: 'animal',
  targetId: c.id,
  type: 'milk',
  qty: 10,
  unit: 'litre',
  disposition: 'stored',
}))
/** Paise a litre: 120000 of feed over 60 L. */
const R = 2000

const product = (name: string, over: Partial<Product> = {}): Product => ({
  id: name,
  farmId,
  name,
  unit: 'kg',
  rawType: 'other',
  ...over,
})
const paneer = product('paneer', { rawType: 'milk', salePrice: 38000, rawPrice: 4500 })

const log = (
  productId: string,
  type: ProductLog['type'],
  qty: number,
  date: string,
  over: Partial<ProductLog> = {},
) => ({
  id: id(type),
  farmId,
  date,
  productId,
  type,
  qty,
  ...over,
})
/** A batch whose whole cost is one amount paid. */
const madeFor = (productId: string, qty: number, paise: number | undefined, date: string): ProductLog =>
  log(productId, 'made', qty, date, {
    inputs: [{ id: 'pay', kind: 'cost', label: 'Labour' }],
    inputCosts: paise === undefined ? undefined : { pay: paise },
  })
const draws = (productId: string, qty: number): ProductInput => ({ id: id('in'), kind: 'product', productId, qty })

const paneerBatch = (over: Partial<ProductLog> = {}): ProductLog =>
  log('paneer', 'made', 7.5, TODAY, {
    inputs: [
      { id: 'own', kind: 'own', qty: 40, unit: 'litre' },
      { id: 'bought', kind: 'bought', qty: 10, unit: 'litre', from: 'Neighbour' },
      { id: 'stock', kind: 'stock', feedItemId: MAIZE.id, qty: 3 },
      { id: 'labour', kind: 'cost', label: 'Labour' },
    ],
    inputCosts: { bought: 42000, labour: 19000 },
    ...over,
  })
const dairy = (over: Partial<Snapshot> = {}) =>
  snapshot({ animals: herd, feedLogs, outputLogs: milk, products: [paneer], productLogs: [paneerBatch()], ...over })

const fullBook = (s: Snapshot) => productBook(s, { full: { s, f: computeFarm(s) } })

describe('a batch', () => {
  test('the done line: paneer', () => {
    const s = dairy()
    const f = computeFarm(s)
    expect(rawCostOn(s, f, { rawType: 'milk' }, TODAY)).toEqual({ ok: true, perUnit: R })
    const state = productBook(s, { full: { s, f } }).byId.get('paneer')!
    const b = state.batches[0]
    expect(b).toMatchObject({ known: true, missing: [], ownRawQty: 40 })
    expect(b.other).toBe(67000)
    expect(b.cost).toBe(67000 + 40 * R)
    expect(b.costPerUnit).toBeCloseTo((67000 + 40 * R) / 7.5)
    expect(b.againstRaw).toBe(38000)
    expect(state.costPerUnit).toBeCloseTo(19600)
    expect(state.margin).toBeCloseTo(18400)
  })

  test('selling 5 kg leaves 2.5 kg at the same cost per kg and books the revenue', () => {
    const batch = paneerBatch({ date: ago(1) })
    const sale = log('paneer', 'sold', 5, TODAY, { pricePerUnit: 38000 })
    const book = fullBook(dairy({ productLogs: [sale, batch] }))
    const state = book.byId.get('paneer')!
    expect(state.qty).toBe(2.5)
    expect(state.costPerUnit).toBeCloseTo(19600)
    expect(state.movements).toEqual([sale])
    expect(book).toMatchObject({ revenue: 190000, cashOut: 61000, stockCost: 6000 })
    expect(book.cashRows).toEqual([
      { date: ago(1), revenue: 0, cost: 61000, label: 'paneer' },
      { date: TODAY, revenue: 190000, cost: 0, label: 'paneer' },
    ])
  })

  test('no feed in the window: cost incomplete, missing feed, no figure, against raw still shown', () => {
    const state = fullBook(dairy({ feedLogs: [] })).byId.get('paneer')!
    const b = state.batches[0]
    expect(b).toMatchObject({ known: false, missing: ['feed'], againstRaw: 38000 })
    expect(b.cost).toBeUndefined()
    expect(b.costPerUnit).toBeUndefined()
    expect(state).toMatchObject({ qty: 7.5, costKnown: false })
    expect(state.costPerUnit).toBeUndefined()
    expect(state.margin).toBeUndefined()
  })

  test.each([undefined, 0])('a bought input with no amount (%s) is missing amount and gives no against raw', (paid) => {
    const inputCosts: Record<string, number> = { labour: 19000 }
    if (paid !== undefined) inputCosts.bought = paid
    const b = fullBook(dairy({ productLogs: [paneerBatch({ inputCosts })] })).byId.get('paneer')!.batches[0]
    expect(b).toMatchObject({ known: false, missing: ['amount'], other: 25000 })
    expect(b.cost).toBeUndefined()
    expect(b.againstRaw).toBeUndefined()
  })

  test('a stock input never bought is missing its price', () => {
    const batch = paneerBatch({
      inputs: [{ id: 's', kind: 'stock', feedItemId: HAY.id, qty: 2 }],
      inputCosts: undefined,
    })
    const book = fullBook(dairy({ productLogs: [batch] }))
    expect(book.byId.get('paneer')!.batches[0]).toMatchObject({ known: false, missing: ['stockPrice'] })
    expect(book.byId.get('paneer')!.batches[0].againstRaw).toBeUndefined()
    expect(book.stockCost).toBe(0)
  })

  test('against raw needs both prices', () => {
    const batch = paneerBatch()
    expect(againstRaw(paneer, batch, 67000)).toBe(38000)
    expect(againstRaw({ ...paneer, rawPrice: undefined }, batch, 67000)).toBeUndefined()
    expect(againstRaw({ ...paneer, salePrice: undefined }, batch, 67000)).toBeUndefined()
  })

  test('against raw since a date adds up the batches from that day on', () => {
    const logs = [paneerBatch({ date: ago(8) }), paneerBatch({ date: ago(7) }), paneerBatch()]
    const book = productBook(dairy({ productLogs: logs }))
    expect(againstRawSince(book, ago(7))).toBe(76000)
  })
})

describe('the running average', () => {
  const copra = product('copra')
  const oil = product('oil', { rawType: 'product', rawProductId: 'copra' })

  test('oil drawing copra reduces copra stock and carries copra’s cost', () => {
    const s = snapshot({
      products: [oil, copra],
      productLogs: [
        // Same day, and an id that sorts before the copra's: the copra still comes first.
        log('oil', 'made', 6, TODAY, {
          id: 'a',
          inputs: [draws('copra', 15), { id: 'press', kind: 'cost', label: 'Press' }],
          inputCosts: { press: 3000 },
        }),
        { ...madeFor('copra', 10, 30000, TODAY), id: 'b' },
        madeFor('copra', 10, 10000, ago(2)),
      ],
    })
    const book = productBook(s)
    expect(book.byId.get('copra')).toMatchObject({ qty: 5, costPerUnit: 2000 })
    const b = book.byId.get('oil')!.batches[0]
    expect(b).toMatchObject({ known: true, other: 33000, cost: 33000, costPerUnit: 5500 })
    // The copra was paid for once, on its own batches.
    expect(book.cashOut).toBe(43000)
  })

  test('a batch that draws a product of unknown cost, or a product that is gone, is missing product', () => {
    const s = snapshot({
      products: [oil, copra],
      productLogs: [
        madeFor('copra', 10, undefined, ago(3)),
        log('oil', 'made', 2, ago(2), { inputs: [draws('copra', 4)] }),
        log('oil', 'made', 2, ago(1), { inputs: [draws('gone', 4)] }),
      ],
    })
    const book = productBook(s)
    expect(book.byId.get('copra')!.qty).toBe(6)
    expect(book.byId.get('oil')!.batches.map((b) => b.missing)).toEqual([['product'], ['product']])
  })

  test('a back-dated sale before any batch leaves negative stock and no cost', () => {
    const sale = log('copra', 'sold', 5, ago(5))
    const alone = productBook(snapshot({ products: [copra], productLogs: [sale] })).byId.get('copra')!
    expect(alone.qty).toBe(-5)
    expect(alone.costPerUnit).toBeUndefined()
    expect(alone.oldestOn).toBeUndefined()
    // The next batch covers the shortfall and prices what is left at its own cost per unit.
    const after = productBook(snapshot({ products: [copra], productLogs: [madeFor('copra', 15, 30000, ago(1)), sale] }))
    expect(after.byId.get('copra')).toMatchObject({ qty: 10, costPerUnit: 2000 })
  })

  test('stock at zero forgets an incomplete batch: the next complete batch prices the product', () => {
    const logs = [
      madeFor('copra', 0.3, undefined, ago(5)),
      // 0.3 - 0.1 - 0.1 - 0.1 is not zero in floating point.
      log('copra', 'sold', 0.1, ago(4)),
      log('copra', 'home', 0.1, ago(4)),
      log('copra', 'spoiled', 0.1, ago(4)),
    ]
    const empty = productBook(snapshot({ products: [copra], productLogs: logs })).byId.get('copra')!
    expect(empty).toMatchObject({ qty: 0, costKnown: true })
    expect(empty.costPerUnit).toBeUndefined()
    const next = productBook(
      snapshot({ products: [copra], productLogs: [...logs, madeFor('copra', 10, 20000, ago(1))] }),
    )
    expect(next.byId.get('copra')).toMatchObject({ qty: 10, costKnown: true, costPerUnit: 2000 })
  })

  test('while some of an incomplete batch is on hand the product has no cost', () => {
    const logs = [madeFor('copra', 10, undefined, ago(5)), madeFor('copra', 10, 20000, ago(1))]
    const state = productBook(snapshot({ products: [copra], productLogs: logs })).byId.get('copra')!
    expect(state).toMatchObject({ qty: 20, costKnown: false })
    expect(state.costPerUnit).toBeUndefined()
  })

  test.each([[undefined], [[]]])(
    'a batch with no inputs (%j) is missing them, and counts as unknown in the average',
    (inputs) => {
      const priced = { ...copra, salePrice: 38000, rawPrice: 4500 }
      const empty = log('copra', 'made', 5, ago(2), { inputs })
      const good = madeFor('copra', 5, 10000, ago(3))
      const state = productBook(snapshot({ products: [priced], productLogs: [good, empty] })).byId.get('copra')!
      const b = state.batches[1]
      expect(b).toMatchObject({ known: false, missing: ['inputs'], other: 0 })
      expect(b.cost).toBeUndefined()
      expect(b.costPerUnit).toBeUndefined()
      expect(b.againstRaw).toBeUndefined()
      expect(state).toMatchObject({ qty: 10, costKnown: false })
      expect(state.costPerUnit).toBeUndefined()
      expect(state.margin).toBeUndefined()
      // Forgotten once it is all gone, as any incomplete batch is.
      const later = [log('copra', 'sold', 10, ago(1)), madeFor('copra', 5, 10000, TODAY)]
      const next = productBook(snapshot({ products: [priced], productLogs: [good, empty, ...later] }))
      expect(next.byId.get('copra')).toMatchObject({ qty: 5, costKnown: true, costPerUnit: 2000 })
    },
  )

  test.each([0, -2])('a made log of %d adds no stock and leaves the average a number', (qty) => {
    const bad = madeFor('copra', qty, 5000, ago(2))
    const good = madeFor('copra', 5, 10000, ago(3))
    const state = productBook(snapshot({ products: [copra], productLogs: [good, bad] })).byId.get('copra')!
    expect(state).toMatchObject({ qty: 5, costKnown: true, costPerUnit: 2000, oldestOn: ago(3) })
    expect(state.batches[1].costPerUnit).toBeUndefined()
    // Also with stock below zero, and with nothing in stock at all.
    const sale = log('copra', 'sold', 1, ago(4))
    const short = productBook(snapshot({ products: [copra], productLogs: [sale, bad] })).byId.get('copra')!
    expect(short).toMatchObject({ qty: -1, costKnown: true })
    expect(short.costPerUnit).toBeUndefined()
  })

  test('a log whose product is gone is skipped everywhere', () => {
    const s = snapshot({
      products: [copra],
      productLogs: [
        madeFor('copra', 10, 20000, ago(3)),
        { ...madeFor('gone', 5, 9000, ago(2)), inputs: [draws('copra', 4)] },
        log('gone', 'sold', 5, ago(1), { pricePerUnit: 100 }),
      ],
    })
    const book = productBook(s)
    expect([...book.byId.keys()]).toEqual(['copra'])
    expect(book.byId.get('copra')!.qty).toBe(10)
    expect(book).toMatchObject({ revenue: 0, cashOut: 20000 })
    expect(book.cashRows).toHaveLength(1)
  })

  test('two products made from each other do not loop', () => {
    const s = snapshot({
      products: [product('a', { rawType: 'product', rawProductId: 'b' }), { ...copra, id: 'b' }],
      productLogs: [
        madeFor('a', 10, 10000, ago(3)),
        log('b', 'made', 5, ago(2), { inputs: [draws('a', 5)] }),
        log('a', 'made', 5, ago(1), { inputs: [draws('b', 5)] }),
      ],
    })
    const book = productBook(s)
    expect(book.byId.get('a')).toMatchObject({ qty: 10, costPerUnit: 1000 })
    expect(book.byId.get('b')).toMatchObject({ qty: 0, costKnown: true })
  })
})

test('a worker book carries quantities and no money', () => {
  const s = dairy({ productLogs: [paneerBatch(), log('paneer', 'sold', 5, TODAY, { pricePerUnit: 38000 })] })
  const book = productBook(s, { money: false, full: { s, f: computeFarm(s) } })
  const state = book.byId.get('paneer')!
  expect(state).toMatchObject({ qty: 2.5, costKnown: false, oldestOn: TODAY })
  expect(state.batches[0]).toMatchObject({ known: false, missing: [], other: 0, ownRawQty: 40 })
  expect(book).toMatchObject({ revenue: 0, cashOut: 0, stockCost: 0, cashRows: [] })
  const keys: string[] = []
  JSON.stringify([...book.byId.values()], (key, value) => {
    if (value !== undefined) keys.push(key)
    return value
  })
  for (const money of [
    'salePrice',
    'rawPrice',
    'inputCosts',
    'pricePerUnit',
    'cost',
    'costPerUnit',
    'margin',
    'againstRaw',
  ])
    expect(keys).not.toContain(money)
})

test('without raw cost, what depends on it is unknown, never a figure short of it, and the money is the same', () => {
  const laddu = product('laddu', { rawType: 'product', rawProductId: 'paneer', salePrice: 50000, rawPrice: 30000 })
  const s = dairy({
    products: [paneer, laddu],
    productLogs: [
      paneerBatch({ date: ago(1) }),
      log('laddu', 'made', 2, TODAY, { inputs: [draws('paneer', 1)] }),
      log('paneer', 'sold', 5, TODAY, { pricePerUnit: 38000 }),
    ],
  })
  const full = { s, f: computeFarm(s) }
  const priced = productBook(s, { full })
  const book = productBook(s, { full, rawCost: false })

  const [b] = book.byId.get('paneer')!.batches
  // Against raw cancels the raw's own cost, so a batch without a product input keeps it.
  expect(b).toMatchObject({ known: false, missing: ['history'], other: 67000, againstRaw: 38000 })
  expect(b.cost).toBeUndefined()
  expect(b.costPerUnit).toBeUndefined()
  expect(book.byId.get('paneer')).toMatchObject({ costKnown: false })
  expect(book.byId.get('paneer')!.costPerUnit).toBeUndefined()
  expect(book.byId.get('paneer')!.margin).toBeUndefined()

  // A product input is priced at its source's average, which holds the raw cost: so here against
  // raw does depend on it.
  expect(priced.byId.get('laddu')!.batches[0].againstRaw).toBeDefined()
  const [made] = book.byId.get('laddu')!.batches
  expect(made).toMatchObject({ known: false, missing: ['product'] })
  expect(made.cost).toBeUndefined()
  expect(made.againstRaw).toBeUndefined()

  const { revenue, cashOut, stockCost, grownStockCost, cashRows } = priced
  expect(book).toMatchObject({ revenue, cashOut, stockCost, grownStockCost, cashRows })
})

test('the oldest stock is first in first out and marks a product past its keeping days', () => {
  const curd = product('curd', { keepsDays: 3 })
  const logs = [madeFor('curd', 5, 1000, ago(6)), madeFor('curd', 5, 1000, ago(3))]
  const stateOf = (sold: number) =>
    productBook(snapshot({ products: [curd], productLogs: [...logs, log('curd', 'sold', sold, ago(1))] })).byId.get(
      'curd',
    )!
  expect(stateOf(4)).toMatchObject({ oldestOn: ago(6), pastKeeping: true })
  // Exactly its keeping days old is not past them.
  expect(stateOf(5)).toMatchObject({ oldestOn: ago(3), pastKeeping: false })
  expect(stateOf(10).oldestOn).toBeUndefined()
  expect(stateOf(10).pastKeeping).toBe(false)
})

describe('a windowed snapshot', () => {
  test('a windowed snapshot gives quantities and against raw, and cost only where no history is needed', () => {
    const compost = product('compost', { rawType: 'manure' })
    const s = {
      ...dairy({
        products: [paneer, compost],
        productLogs: [
          paneerBatch(),
          log('compost', 'made', 100, TODAY, {
            inputs: [
              { id: 'dung', kind: 'own', qty: 200 },
              { id: 'husk', kind: 'cost', label: 'Husk' },
            ],
            inputCosts: { husk: 5000 },
          }),
        ],
      }),
      windowFrom: ago(120),
    }
    const book = productBook(s)
    const state = book.byId.get('paneer')!
    expect(state).toMatchObject({ qty: 7.5, costKnown: false })
    expect(state.batches[0]).toMatchObject({ known: false, missing: ['history'], againstRaw: 38000 })
    expect(state.batches[0].cost).toBeUndefined()
    expect(book.byId.get('compost')).toMatchObject({ costKnown: true, costPerUnit: 50 })
  })

  test('the history can come beside it, or be the snapshot itself', () => {
    const s = dairy()
    const windowed = { ...s, windowFrom: ago(120) }
    expect(productBook(windowed, { full: { s, f: computeFarm(s) } }).byId.get('paneer')!.costPerUnit).toBeCloseTo(19600)
    expect(productBook(s).byId.get('paneer')!.costPerUnit).toBeCloseTo(19600)
  })

  test('a stock input the farm also grows is priced with what growing it cost, or waits for the history', () => {
    const grass: FeedItem = { id: 'grass', farmId, name: 'Grass', unit: 'kg' }
    const s = snapshot({
      feedItems: [grass],
      feedPurchases: [{ ...MAIZE_PURCHASE, feedItemId: 'grass', date: ago(20), qty: 100, totalCost: 1000 }],
      cropTypes: [{ id: 'napier', farmId, name: 'Napier', shape: 'fodder', unit: 'kg', feedItemId: 'grass' }],
      batches: [
        {
          id: 'plot',
          farmId,
          name: 'plot',
          species: 'crop',
          kind: 'crop',
          cropTypeId: 'napier',
          entryDate: ago(90),
          initialCount: 1,
          purchasePrice: 5000,
          status: 'active',
        },
      ],
      outputLogs: [
        { ...milk[0], targetType: 'batch', targetId: 'plot', type: 'harvest', unit: 'kg', date: ago(10), qty: 100 },
      ],
      products: [{ ...paneer, rawType: 'manure' }],
      productLogs: [
        log('paneer', 'made', 1, TODAY, { inputs: [{ id: 'g', kind: 'stock', feedItemId: 'grass', qty: 10 }] }),
      ],
    })
    // 100 kg bought for 1000 and 100 kg grown for 5000: 30 a kilo.
    expect(fullBook(s).byId.get('paneer')!.batches[0].cost).toBe(300)
    const b = productBook({ ...s, windowFrom: ago(120) } as Snapshot).byId.get('paneer')!.batches[0]
    expect(b).toMatchObject({ known: false, missing: ['history'] })
    expect(b.againstRaw).toBeUndefined()
  })
})
