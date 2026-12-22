// The Dexie write hooks (db.ts) are what makes a local change "pending": every write path the
// app uses must stamp updatedAt, and on a worker's phone must drop money fields. This covers
// add, put, bulkAdd, bulkPut (new and existing keys), update, Collection.modify with an object
// and with a function, the farm-settings updates (health schedules, market rates), and the
// engine's markRemote escape hatch.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB, markRemote } from './db'
import type { Animal, Farm, Pen } from './types'
import { toLocal, toRemote } from '../sync/mapping'

let n = 0
const fresh = () => new FarmDB(`hooks-test-${Date.now()}-${++n}`)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const farm: Farm = {
  id: 'f',
  name: 'F',
  currency: 'INR',
  language: 'en',
  speciesWeights: {},
  createdAt: '2026-01-01T00:00:00.000Z',
}
const goat: Animal = {
  id: 'a',
  farmId: 'f',
  tagNo: 'G-1',
  species: 'goat',
  sex: 'female',
  entryDate: '2026-09-01',
  entryType: 'purchased',
  purchasePrice: 100,
  status: 'active',
}
const stamp = async (db: FarmDB, id: string) => (await db.pens.get(id))!.updatedAt!

describe('Dexie write hooks', () => {
  it('stamp updatedAt on add, put, bulkAdd, bulkPut, update and modify, and bump it on every rewrite', async () => {
    const db = fresh()
    await db.farms.add(farm)
    expect((await db.farms.get('f'))!.updatedAt).toBeTruthy()
    await db.pens.bulkAdd([
      { id: 'p1', farmId: 'f', name: 'A' },
      { id: 'p2', farmId: 'f', name: 'B' },
    ])
    await db.pens.put({ id: 'p3', farmId: 'f', name: 'C' })
    await db.pens.bulkPut([{ id: 'p4', farmId: 'f', name: 'D' }])
    for (const id of ['p1', 'p2', 'p3', 'p4']) expect(await stamp(db, id), id).toBeTruthy()

    const rewrites: [string, (db: FarmDB) => Promise<unknown>][] = [
      [
        'p1',
        (db) =>
          db.pens.bulkPut([
            { id: 'p1', farmId: 'f', name: 'A2' },
            { id: 'p5', farmId: 'f', name: 'E' },
          ]),
      ],
      ['p2', (db) => db.pens.update('p2', { name: 'B2' })],
      ['p3', (db) => db.pens.where('id').equals('p3').modify({ name: 'C2' })],
      [
        'p4',
        (db) =>
          db.pens
            .where('id')
            .equals('p4')
            .modify((p: Pen) => {
              p.name = 'D2'
            }),
      ],
      ['p5', (db) => db.pens.put({ id: 'p5', farmId: 'f', name: 'E2', updatedAt: '2000-01-01T00:00:00.000Z' })],
    ]
    for (const [id, write] of rewrites) {
      const before = await stamp(db, id)
      await sleep(3)
      await write(db)
      expect((await stamp(db, id)) > before, id).toBe(true)
    }
    expect(await db.pens.get('p5')).toMatchObject({ name: 'E2' })
    expect(db.dirty).toBe(true)
  })

  it('farms.update: healthSchedules [] means none and travels as [], undefined means defaults and travels as null', async () => {
    const db = fresh()
    await db.farms.add(farm)
    const t0 = (await db.farms.get('f'))!.updatedAt!
    await sleep(3)
    await db.farms.update('f', { healthSchedules: [] }) // HealthSchedules.tsx: every default row removed
    const none = (await db.farms.get('f'))!
    expect(none.healthSchedules).toEqual([])
    expect(none.updatedAt! > t0).toBe(true)
    expect(toRemote('farms', none as never, 'owner')!.health_schedules).toEqual([])

    await sleep(3)
    await db.farms.update('f', { healthSchedules: undefined }) // HealthSchedules.tsx: back to the built-in defaults
    const defaults = (await db.farms.get('f'))!
    expect(defaults.healthSchedules).toBeUndefined()
    expect(defaults.updatedAt! > none.updatedAt!).toBe(true)
    expect(toRemote('farms', defaults as never, 'owner')!.health_schedules).toBeNull()

    await sleep(3)
    await db.farms.update('f', { marketRates: { goat: { perKgLive: 45000, enteredOn: '2026-09-01' } } }) // SellSignal.tsx
    expect((await db.farms.get('f'))!.updatedAt! > defaults.updatedAt!).toBe(true)

    // Pulled back: null and absent both mean defaults (field absent); [] stays [].
    const meta = { created_by: null, updated_at: '2026-09-16T00:00:00+00:00', deleted_at: null }
    expect(
      toLocal('farms', { id: 'f', name: 'F', health_schedules: null, ...meta }, 'f', 'now').healthSchedules,
    ).toBeUndefined()
    expect(toLocal('farms', { id: 'f', name: 'F', ...meta }, 'f', 'now').healthSchedules).toBeUndefined()
    expect(toLocal('farms', { id: 'f', name: 'F', health_schedules: [], ...meta }, 'f', 'now').healthSchedules).toEqual(
      [],
    )
    // Same for a ration's columns.
    const feed = {
      id: 'r',
      name: 'Sprouted',
      unit: 'bucket',
      kind: 'ration',
      recipe: [],
      yield_wet_kg: null,
      unit_wet_kg: 3,
      ...meta,
    }
    expect(toLocal('feed_items', feed, 'f', 'now')).toMatchObject({ kind: 'ration', recipe: [], unitWetKg: 3 })
    expect('yieldWetKg' in toLocal('feed_items', feed, 'f', 'now')).toBe(false)
  })

  it('on a worker phone, money is dropped on add, bulkPut, update and modify', async () => {
    // The creating hook deletes the key; the updating hook stores it as undefined (structured
    // clone keeps such keys), which the mapping sends as null / omits and the UI reads as 0.
    const db = fresh()
    db.role = 'worker'
    await db.farms.add(farm)
    await db.animals.bulkPut([{ ...goat }])
    expect((await db.animals.get('a'))!.purchasePrice).toBeUndefined()
    await db.animals.update('a', { purchasePrice: 200, notes: 'n' })
    expect(await db.animals.get('a')).toMatchObject({ notes: 'n' })
    expect((await db.animals.get('a'))!.purchasePrice).toBeUndefined()
    await db.animals
      .where('id')
      .equals('a')
      .modify((a: Animal) => {
        a.purchasePrice = 300
        a.source = 'market'
      })
    const row = (await db.animals.get('a'))!
    expect(row.purchasePrice).toBeUndefined()
    expect(row.source).toBeUndefined()
    await db.animals.bulkPut([{ ...row, exitPrice: 400 }])
    expect((await db.animals.get('a'))!.exitPrice).toBeUndefined()
    await db.farms.update('f', { marketRates: { goat: { perKgLive: 1, enteredOn: '2026-09-01' } } })
    expect((await db.farms.get('f'))!.marketRates).toBeUndefined()
    // The creating hook edits the object it is given: callers must not reuse an input object expecting its price back.
    const input = { ...goat, id: 'b', purchasePrice: 5 }
    await db.animals.add(input)
    expect(input.purchasePrice).toBeUndefined()
  })

  it('a worker phone never stores a product price', async () => {
    const db = fresh()
    db.role = 'worker'
    await db.products.add({
      id: 'p',
      farmId: 'f',
      name: 'Paneer',
      unit: 'kg',
      rawType: 'milk',
      salePrice: 38000,
      rawPrice: 4500,
    })
    await db.productLogs.add({
      id: 'l',
      farmId: 'f',
      date: '2026-12-01',
      productId: 'p',
      type: 'made',
      qty: 7.5,
      inputs: [{ id: 'i1', kind: 'bought', qty: 10, unit: 'litre' }],
      inputCosts: { i1: 42000 },
    })
    expect(await db.products.get('p')).not.toHaveProperty('salePrice')
    expect(await db.products.get('p')).not.toHaveProperty('rawPrice')
    const log = await db.productLogs.get('l')
    expect(log).not.toHaveProperty('inputCosts')
    expect(log!.inputs).toHaveLength(1)
    await db.productLogs.add({
      id: 's',
      farmId: 'f',
      date: '2026-12-02',
      productId: 'p',
      type: 'sold',
      qty: 2,
      pricePerUnit: 38000,
    })
    const sale = await db.productLogs.get('s')
    expect(sale).toMatchObject({ type: 'sold', qty: 2 })
    expect(sale).not.toHaveProperty('pricePerUnit')
  })

  it('rows applied by the sync engine (markRemote) keep the stamp the engine chose and do not mark the phone dirty', async () => {
    const db = fresh()
    await db.transaction('rw', db.pens, async (tx) => {
      markRemote(tx)
      await db.pens.bulkPut([{ id: 'r', farmId: 'f', name: 'R', updatedAt: '2026-01-01T00:00:00.000Z' }])
    })
    expect((await db.pens.get('r'))!.updatedAt).toBe('2026-01-01T00:00:00.000Z')
    expect(db.dirty).toBe(false)
  })
})
