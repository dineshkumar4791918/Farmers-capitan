// The products write path (item 22): a product is made from something that is not itself, a price
// carries the day it was entered, a log keeps only what its type can hold, and a worker's phone
// never stores an amount.

import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FarmDB } from './db'
import {
  cleanInputs,
  deleteProduct,
  deleteProductLog,
  saveProduct,
  saveProductLog,
  type ProductLogSaveReason,
  type ProductSaveReason,
} from './products'
import { checkRow } from './schema'
import type { Product, ProductLog } from './types'
import type { Input, SaveResult } from './writePath'

const farmId = 'farm-1'
let db: FarmDB
let n = 0

beforeEach(async () => {
  db = new FarmDB(`products-${++n}`)
  await db.open()
})
afterEach(() => {
  vi.useRealTimers()
})

const product = (over: Partial<Input<Product>> = {}): Input<Product> => ({
  farmId,
  name: 'Paneer',
  unit: 'kg',
  rawType: 'milk',
  ...over,
})

const idOf = (r: SaveResult<ProductSaveReason | ProductLogSaveReason>): string => {
  if (!r.ok) throw new Error(`refused: ${r.reason}`)
  return r.id
}

const makeProduct = async (over: Partial<Input<Product>> = {}) => idOf(await saveProduct(db, product(over)))

const log = (productId: string, over: Partial<Input<ProductLog>> = {}): Input<ProductLog> => ({
  farmId,
  date: '2026-12-22',
  productId,
  type: 'made',
  qty: 2,
  ...over,
})

/** Only the clock: fake-indexeddb needs the real timers. */
const onDay = (day: string) => vi.useFakeTimers({ now: new Date(`${day}T10:00:00`), toFake: ['Date'] })

describe('saving a product', () => {
  it('needs a name and a unit, and trims them', async () => {
    expect(await saveProduct(db, product({ name: '  ' }))).toEqual({ ok: false, reason: 'required' })
    expect(await saveProduct(db, product({ unit: ' ' }))).toEqual({ ok: false, reason: 'required' })
    const id = await makeProduct({ name: '  Paneer ', unit: ' kg ', nameTa: '  பனீர் ' })
    expect(await db.products.get(id)).toMatchObject({ name: 'Paneer', unit: 'kg', nameTa: 'பனீர்' })
  })

  it('refuses a second product of the same name on the farm, but not on another farm or itself', async () => {
    const id = await makeProduct()
    expect(await saveProduct(db, product({ name: ' paneer ' }))).toEqual({ ok: false, reason: 'duplicate' })
    expect((await saveProduct(db, product({ farmId: 'farm-2' }))).ok).toBe(true)
    expect((await saveProduct(db, product({ unit: 'g' }), { replaceId: id })).ok).toBe(true)
    expect((await db.products.get(id))!.unit).toBe('g')
  })

  it('keeps the crop only for a harvest and the source product only for a product', async () => {
    const both = { rawCropTypeId: 'crop-1', rawProductId: 'p-0' }
    const milk = await makeProduct({ ...both, name: 'A' })
    const harvest = await makeProduct({ ...both, name: 'B', rawType: 'harvest' })
    const from = await makeProduct({ ...both, name: 'C', rawType: 'product' })
    const rows = await db.products.bulkGet([milk, harvest, from])
    expect(rows.map((r) => [r!.rawCropTypeId, r!.rawProductId])).toEqual([
      [undefined, undefined],
      ['crop-1', undefined],
      [undefined, 'p-0'],
    ])
    await saveProduct(db, product({ name: 'B', rawType: 'other' }), { replaceId: harvest })
    expect((await db.products.get(harvest))!.rawCropTypeId).toBeUndefined()
  })

  it('a product cannot be made from itself, directly or through another', async () => {
    const curd = await makeProduct({ name: 'Curd' })
    const butter = await makeProduct({ name: 'Butter', rawType: 'product', rawProductId: curd })
    const ghee = await makeProduct({ name: 'Ghee', rawType: 'product', rawProductId: butter })
    const from = (rawProductId: string) => product({ name: 'Curd', rawType: 'product', rawProductId })
    for (const source of [curd, butter, ghee]) {
      expect(await saveProduct(db, from(source), { replaceId: curd })).toEqual({ ok: false, reason: 'self' })
    }
    expect((await db.products.get(curd))!.rawType).toBe('milk')
  })

  it('does not loop over two products that already name each other', async () => {
    await db.products.bulkAdd([
      { id: 'a', ...product({ name: 'A', rawType: 'product', rawProductId: 'b' }) },
      { id: 'b', ...product({ name: 'B', rawType: 'product', rawProductId: 'a' }) },
    ])
    expect((await saveProduct(db, product({ name: 'C', rawType: 'product', rawProductId: 'a' }))).ok).toBe(true)
    const c = await makeProduct({ name: 'D' })
    const r = await saveProduct(db, product({ name: 'D', rawType: 'product', rawProductId: 'a' }), { replaceId: c })
    expect(r.ok).toBe(true)
  })

  it('stamps a price with the day it was entered and keeps that date until the price changes', async () => {
    onDay('2026-12-01')
    const id = await makeProduct({ salePrice: 40000, rawPrice: 5000 })
    expect(await db.products.get(id)).toMatchObject({ salePriceOn: '2026-12-01', rawPriceOn: '2026-12-01' })

    onDay('2026-12-10')
    // A date passed in is not believed: only a changed price moves it.
    const next = product({ salePrice: 42000, rawPrice: 5000, rawPriceOn: '2026-12-09' })
    await saveProduct(db, next, { replaceId: id })
    expect(await db.products.get(id)).toMatchObject({
      salePrice: 42000,
      salePriceOn: '2026-12-10',
      rawPrice: 5000,
      rawPriceOn: '2026-12-01',
    })

    await saveProduct(db, product(), { replaceId: id })
    const cleared = (await db.products.get(id))!
    for (const k of ['salePrice', 'salePriceOn', 'rawPrice', 'rawPriceOn']) expect(cleared).not.toHaveProperty(k)
  })

  it('two taps at once make one product', async () => {
    const [a, b] = await Promise.all([saveProduct(db, product()), saveProduct(db, product())])
    expect(a).toEqual(b)
    expect(await db.products.count()).toBe(1)
  })
})

describe('deleting a product', () => {
  it('is refused while a live log names it, as the product or as an input', async () => {
    const milkCake = await makeProduct({ name: 'Cake' })
    const curd = await makeProduct({ name: 'Curd' })
    const inputs = [{ id: 'i1', kind: 'product' as const, productId: curd, qty: 1, unit: 'kg' }]
    const logId = idOf(await saveProductLog(db, log(milkCake, { inputs })))
    expect(await deleteProduct(db, milkCake)).toEqual({ ok: false, reason: 'in_use' })
    expect(await deleteProduct(db, curd)).toEqual({ ok: false, reason: 'in_use' })
    await deleteProductLog(db, logId)
    expect(await deleteProduct(db, milkCake)).toEqual({ ok: true })
    expect(await deleteProduct(db, curd)).toEqual({ ok: true })
  })

  it('is refused while another live product is made from it', async () => {
    const curd = await makeProduct({ name: 'Curd' })
    const butter = await makeProduct({ name: 'Butter', rawType: 'product', rawProductId: curd })
    expect(await deleteProduct(db, curd)).toEqual({ ok: false, reason: 'in_use' })
    expect(await deleteProduct(db, butter)).toEqual({ ok: true })
    expect(await deleteProduct(db, curd)).toEqual({ ok: true })
    expect((await db.products.get(curd))!.deletedAt).toBeTruthy()
    expect(await deleteProduct(db, curd)).toEqual({ ok: false, reason: 'missing' })
  })
})

describe('the inputs of a batch', () => {
  it('drops a row with neither a quantity nor, for a cost, a label', () => {
    expect(cleanInputs(undefined)).toEqual([])
    expect(
      cleanInputs([
        { id: 'a', kind: 'own' },
        { id: 'b', kind: 'bought', qty: 0, from: 'Kumar' },
        { id: 'c', kind: 'stock', qty: NaN, feedItemId: 'f' },
        { id: 'd', kind: 'cost', label: '  ' },
        { id: 'e', kind: 'cost', label: ' Gas ' },
        { id: 'f', kind: 'bought', qty: 5, unit: ' l ', from: ' Kumar ' },
      ]),
    ).toEqual([
      { id: 'e', kind: 'cost', label: 'Gas' },
      { id: 'f', kind: 'bought', qty: 5, unit: 'l', from: 'Kumar' },
    ])
  })

  it('keeps on each row only what its kind carries', () => {
    const extra = { qty: 1, unit: 'kg', from: 'x', feedItemId: 'f', productId: 'p', label: 'l' }
    const rows = cleanInputs(
      (['own', 'bought', 'stock', 'product', 'cost'] as const).map((kind) => ({ id: kind, kind, ...extra })),
    )
    expect(rows).toEqual([
      { id: 'own', kind: 'own', qty: 1, unit: 'kg' },
      { id: 'bought', kind: 'bought', qty: 1, unit: 'kg', from: 'x' },
      { id: 'stock', kind: 'stock', qty: 1, unit: 'kg', feedItemId: 'f' },
      { id: 'product', kind: 'product', qty: 1, unit: 'kg', productId: 'p' },
      { id: 'cost', kind: 'cost', label: 'l' },
    ])
  })
})

describe('saving a product log', () => {
  const made = {
    inputs: [
      { id: 'own', kind: 'own' as const, qty: 10, unit: 'l' },
      { id: 'bought', kind: 'bought' as const, qty: 5, unit: 'l' },
      { id: 'gas', kind: 'cost' as const, label: 'Gas' },
      { id: 'blank', kind: 'cost' as const },
    ],
    inputCosts: { own: 100, bought: 25000, gas: 3000, blank: 1, ghost: 2 },
    byProducts: [
      { label: ' Whey ', qty: 8, unit: 'l' },
      { label: '', qty: 1, unit: 'l' },
      { label: 'Cream', qty: NaN, unit: 'l' },
    ],
  }

  it('needs a quantity above zero', async () => {
    const id = await makeProduct()
    for (const qty of [0, -1, NaN, Infinity]) {
      expect(await saveProductLog(db, log(id, { qty }))).toEqual({ ok: false, reason: 'required' })
    }
    expect(await db.productLogs.count()).toBe(0)
  })

  it('keeps of a batch the rows that say something and the costs that have a row to belong to', async () => {
    const id = await makeProduct()
    const logId = idOf(await saveProductLog(db, log(id, { ...made, pricePerUnit: 900, notes: '  soft ' })))
    const row = (await db.productLogs.get(logId))!
    expect(row.inputs!.map((i) => i.id)).toEqual(['own', 'bought', 'gas'])
    expect(row.inputCosts).toEqual({ bought: 25000, gas: 3000 })
    expect(row.byProducts).toEqual([{ label: 'Whey', qty: 8, unit: 'l' }])
    expect(row.pricePerUnit).toBeUndefined()
    expect(row.notes).toBe('soft')
    expect(checkRow('productLogs', row).ok).toBe(true)
  })

  it('a sold log drops inputs and a made log drops a price', async () => {
    const id = await makeProduct()
    const logId = idOf(await saveProductLog(db, log(id, made)))
    await saveProductLog(db, log(id, { ...made, type: 'sold', pricePerUnit: 40000 }), { replaceId: logId })
    const sold = (await db.productLogs.get(logId))!
    expect(sold.pricePerUnit).toBe(40000)
    for (const k of ['inputs', 'inputCosts', 'byProducts']) expect(sold).not.toHaveProperty(k)
    for (const type of ['home', 'spoiled'] as const) {
      await saveProductLog(db, log(id, { ...made, type, pricePerUnit: 40000 }), { replaceId: logId })
      const row = (await db.productLogs.get(logId))!
      for (const k of ['inputs', 'inputCosts', 'byProducts', 'pricePerUnit']) expect(row).not.toHaveProperty(k)
    }
    await saveProductLog(db, log(id, { pricePerUnit: 40000 }), { replaceId: logId })
    expect(await db.productLogs.get(logId)).not.toHaveProperty('pricePerUnit')
    expect(await db.productLogs.count()).toBe(1)
  })

  it('a log for a deleted product is refused, and saving twice at once writes one row', async () => {
    const id = await makeProduct()
    const [a, b] = await Promise.all([saveProductLog(db, log(id, made)), saveProductLog(db, log(id, made))])
    expect(a).toEqual(b)
    expect(await db.productLogs.count()).toBe(1)

    const gone = await makeProduct({ name: 'Ghee' })
    await deleteProduct(db, gone)
    const refused = { ok: false, reason: 'missing_product' }
    expect(await saveProductLog(db, log(gone))).toEqual(refused)
    expect(await saveProductLog(db, log('nowhere'))).toEqual(refused)
    expect(await saveProductLog(db, log(id, { farmId: 'farm-2' }))).toEqual(refused)
  })

  it('a worker saves a batch: inputs kept, inputCosts gone', async () => {
    const id = await makeProduct()
    db.role = 'worker'
    const logId = idOf(await saveProductLog(db, log(id, made)))
    const check = async () => {
      const row = (await db.productLogs.get(logId))!
      expect(row.inputs!.map((i) => i.id)).toEqual(['own', 'bought', 'gas'])
      expect(row.inputCosts).toBeUndefined()
    }
    await check()
    await saveProductLog(db, log(id, { ...made, qty: 3 }), { replaceId: logId })
    await check()
  })

  it('deleting a log marks it deleted, once', async () => {
    const id = await makeProduct()
    const logId = idOf(await saveProductLog(db, log(id)))
    expect(await deleteProductLog(db, logId)).toEqual({ ok: true })
    expect((await db.productLogs.get(logId))!.deletedAt).toBeTruthy()
    expect(await deleteProductLog(db, logId)).toEqual({ ok: false, reason: 'missing' })
  })
})

describe('numbers from outside', () => {
  const row = { id: 'l', farmId, date: '2026-12-22', productId: 'p', type: 'made', qty: 1 }

  it.each([NaN, Infinity, -Infinity])('a product log carrying %s is refused', (bad) => {
    expect(checkRow('productLogs', row).ok).toBe(true)
    for (const over of [
      { qty: bad },
      { inputs: [{ id: 'i', kind: 'own', qty: bad }] },
      { inputCosts: { i: bad } },
      { pricePerUnit: bad },
      { byProducts: [{ label: 'Whey', qty: bad, unit: 'l' }] },
    ]) {
      expect(checkRow('productLogs', { ...row, ...over }).ok, Object.keys(over)[0]).toBe(false)
    }
  })
})
