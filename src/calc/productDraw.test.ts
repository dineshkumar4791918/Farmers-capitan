// What batches drew from the farm (item 22): raw kept for products and still there, harvest out
// of the store, and stock inputs.
import { describe, expect, test } from 'vitest'
import { RAW_FRESH_DAYS, harvestDrawn, liveProductLogs, rawOnHand, stockInputQty } from './productDraw'
import { addDays } from './dates'
import type { Batch, CropType, OutputLog, Product, ProductInput, ProductLog } from '../db/types'
import { FARM, MAIZE, TODAY, snapshot } from '../test/fixtures'

const farmId = FARM.id
const ago = (n: number) => addDays(TODAY, -n)

let n = 0
const id = (p: string) => `${p}-${++n}`

const product = (name: string, over: Partial<Product> = {}): Product => ({
  id: name,
  farmId,
  name,
  unit: 'kg',
  rawType: 'milk',
  ...over,
})
const made = (productId: string, date: string, inputs: ProductInput[], over: Partial<ProductLog> = {}): ProductLog => ({
  id: id('made'),
  farmId,
  date,
  productId,
  type: 'made',
  qty: 5,
  inputs,
  ...over,
})
const own = (qty: number): ProductInput => ({ id: id('in'), kind: 'own', qty })
const output = (qty: number, over: Partial<OutputLog> = {}): OutputLog => ({
  id: id('out'),
  farmId,
  date: TODAY,
  targetType: 'animal',
  targetId: 'c1',
  type: 'milk',
  qty,
  unit: 'litre',
  disposition: 'stored',
  ...over,
})
const harvest = (targetId: string, qty: number, date: string, over: Partial<OutputLog> = {}): OutputLog =>
  output(qty, { targetType: 'batch', targetId, date, type: 'harvest', unit: 'kg', ...over })
const groundnut: CropType = { id: 'groundnut', farmId, name: 'Groundnut', shape: 'season', unit: 'kg' }
const lot = (name: string, cropTypeId = 'groundnut'): Batch => ({
  id: name,
  farmId,
  name,
  species: 'crop',
  kind: 'crop',
  cropTypeId,
  entryDate: ago(200),
  initialCount: 1,
  purchasePrice: 0,
  status: 'active',
})
const chikki = product('chikki', { rawType: 'harvest', rawCropTypeId: 'groundnut' })

describe('the order of the logs', () => {
  test('by date; on one day batches first, one made from a product after the others', () => {
    const logs = [
      { ...made('a', ago(1), []), id: '1', type: 'sold' as const },
      made('a', ago(1), [{ id: 'x', kind: 'product', productId: 'b', qty: 1 }], { id: '2' }),
      made('a', ago(1), [], { id: '4' }),
      made('a', ago(1), [], { id: '3' }),
      { ...made('a', ago(2), []), id: '9', type: 'sold' as const },
      made('gone', ago(3), []),
    ]
    const s = snapshot({ products: [product('a'), product('b')], productLogs: logs })
    expect(liveProductLogs(s).map((l) => l.id)).toEqual(['9', '3', '4', '2', '1'])
  })
})

describe('raw on hand', () => {
  const day = [output(40), output(12, { disposition: 'sold' })]

  test('52 L logged, 12 sold, 40 left; a 30 L batch leaves 10; milk three days old is gone', () => {
    const old = output(100, { date: ago(RAW_FRESH_DAYS + 1) })
    const s = snapshot({ products: [product('paneer')], outputLogs: [old, ...day] })
    expect(rawOnHand(s, { rawType: 'milk' })).toEqual({ logged: 52, elsewhere: 12, used: 0, left: 40, unit: 'litre' })
    const after = { ...s, productLogs: [made('paneer', TODAY, [own(30)])] }
    expect(rawOnHand(after, { rawType: 'milk' })).toMatchObject({ logged: 52, used: 30, left: 10 })
    expect(rawOnHand(s, { rawType: 'milk' }, ago(1))).toMatchObject({ logged: 100, left: 100 })
  })

  test('a batch that uses more than was logged leaves zero, not less', () => {
    const s = snapshot({
      products: [product('paneer')],
      productLogs: [made('paneer', ago(1), [own(50)])],
      outputLogs: [output(20, { date: ago(1) }), output(40)],
    })
    // Yesterday's shortfall is not taken from today's milk.
    expect(rawOnHand(s, { rawType: 'milk' })).toMatchObject({ logged: 60, used: 50, left: 40 })
  })

  test('only what was drawn as own raw of that type counts', () => {
    const s = snapshot({
      products: [product('paneer'), product('cake', { rawType: 'eggs' })],
      productLogs: [made('cake', TODAY, [own(6)]), made('paneer', TODAY, [{ id: 'b', kind: 'bought', qty: 9 }])],
      outputLogs: day,
    })
    expect(rawOnHand(s, { rawType: 'milk' })).toMatchObject({ used: 0, left: 40 })
  })

  test('a harvest is kept for as long as the snapshot looks back, and by crop', () => {
    const s = snapshot({
      cropTypes: [groundnut],
      batches: [lot('A'), lot('B', 'chilli')],
      products: [chikki],
      productLogs: [made('chikki', ago(150), [own(50)]), made('chikki', ago(10), [own(20)])],
      outputLogs: [harvest('A', 100, ago(160)), harvest('A', 60, ago(90)), harvest('B', 500, ago(90))],
    })
    expect(rawOnHand(s, chikki)).toEqual({ logged: 160, elsewhere: 0, used: 70, left: 90, unit: 'kg' })
    const windowed = { ...s, outputLogs: s.outputLogs.slice(1), windowFrom: ago(120) }
    expect(rawOnHand(windowed, chikki)).toMatchObject({ logged: 60, used: 20, left: 40 })
  })
})

describe('harvest drawn', () => {
  const base = {
    cropTypes: [groundnut],
    batches: [lot('A'), lot('B'), lot('C', 'chilli')],
    products: [chikki],
  }

  test('own copra drawn comes out of the oldest stored harvest first, lot by lot', () => {
    const s = snapshot({
      ...base,
      productLogs: [made('chikki', ago(5), [own(30)]), made('chikki', ago(8), [own(100)])],
      outputLogs: [
        harvest('B', 100, ago(20)),
        harvest('A', 80, ago(30)),
        harvest('A', 500, ago(40), { disposition: 'sold' }),
        harvest('C', 500, ago(40)),
      ],
    })
    expect([...harvestDrawn(s)]).toEqual([
      ['A', 80],
      ['B', 50],
    ])
  })

  test('never more than was stored, and never a harvest that came after the batch', () => {
    const s = snapshot({
      ...base,
      productLogs: [made('chikki', ago(20), [own(100)]), made('chikki', ago(5), [own(10)])],
      outputLogs: [harvest('A', 60, ago(30)), harvest('B', 40, ago(10))],
    })
    expect([...harvestDrawn(s)]).toEqual([
      ['A', 60],
      ['B', 10],
    ])
  })

  test('a harvest graded in another unit is not the raw a batch draws', () => {
    const coconut: CropType = {
      ...groundnut,
      id: 'coconut',
      shape: 'standing',
      unit: 'nos',
      grades: [{ id: 'copra', name: 'Copra', unit: 'kg' }],
    }
    const s = snapshot({
      cropTypes: [coconut],
      batches: [{ ...lot('grove', 'coconut'), kind: 'grove' }],
      products: [product('copra', { rawType: 'harvest', rawCropTypeId: 'coconut' })],
      productLogs: [made('copra', TODAY, [own(300)])],
      outputLogs: [harvest('grove', 200, ago(9), { grade: 'copra' }), harvest('grove', 250, ago(8), { unit: 'nos' })],
    })
    expect([...harvestDrawn(s)]).toEqual([['grove', 250]])
    expect(rawOnHand(s, s.products[0])).toEqual({ logged: 250, elsewhere: 0, used: 300, left: 0, unit: 'nos' })
  })
})

test('stock inputs add up per feed item', () => {
  const stock = (feedItemId: string, qty: number): ProductInput => ({ id: id('in'), kind: 'stock', feedItemId, qty })
  const drawn = stockInputQty([
    made('paneer', ago(2), [stock(MAIZE.id, 2), stock('salt', 1), own(40)]),
    made('paneer', ago(1), [stock(MAIZE.id, 3), stock(MAIZE.id, 1)]),
  ])
  expect(drawn.get(MAIZE.id)).toEqual({
    all: 6,
    byDate: [
      [ago(2), 2],
      [ago(1), 4],
    ],
  })
  expect(drawn.get('salt')).toEqual({ all: 1, byDate: [[ago(2), 1]] })
  expect(drawn.size).toBe(2)
})
