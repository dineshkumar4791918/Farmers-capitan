import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { deletePen, findDuplicatePen, penOccupants, savePen } from './pens'
import type { Animal, Batch } from './types'

let n = 0
const fresh = () => new FarmDB(`pens-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const goat = (id: string, penId: string | undefined, status: Animal['status'] = 'active'): Animal => ({
  id,
  farmId: FARM,
  tagNo: id,
  species: 'goat',
  sex: 'female',
  entryDate: '2026-09-01',
  entryType: 'purchased',
  purchasePrice: 0,
  status,
  penId,
})
const batch = (id: string, penId: string | undefined, status: Batch['status'] = 'active'): Batch => ({
  id,
  farmId: FARM,
  name: id,
  species: 'chicken',
  entryDate: '2026-09-01',
  initialCount: 10,
  purchasePrice: 0,
  status,
  penId,
})

describe('savePen', () => {
  it('adds a pen with the trimmed name, and renames one with replaceId', async () => {
    const db = fresh()
    const r = await savePen(db, { farmId: FARM, name: '  Shed A ' })
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(await db.pens.get(r.id)).toMatchObject({ farmId: FARM, name: 'Shed A' })
    expect(await savePen(db, { farmId: FARM, name: 'Shed B' }, { replaceId: r.id })).toEqual({ ok: true, id: r.id })
    expect(await db.pens.toArray()).toMatchObject([{ id: r.id, name: 'Shed B' }])
  })

  it("refuses an empty name and a name already used in the farm (case-insensitive), but not the pen's own name on edit or a deleted pen's", async () => {
    const db = fresh()
    expect(await savePen(db, { farmId: FARM, name: '   ' })).toEqual({ ok: false, reason: 'required' })
    const a = await savePen(db, { farmId: FARM, name: 'Shed A' })
    if (!a.ok) throw new Error('setup')
    expect(await savePen(db, { farmId: FARM, name: 'shed a ' })).toEqual({ ok: false, reason: 'duplicate' })
    expect(await savePen(db, { farmId: 'other-farm', name: 'Shed A' })).toMatchObject({ ok: true })
    expect(await savePen(db, { farmId: FARM, name: 'SHED A' }, { replaceId: a.id })).toEqual({ ok: true, id: a.id })
    await db.pens.update(a.id, { deletedAt: '2026-09-16T00:00:00Z' })
    expect(await savePen(db, { farmId: FARM, name: 'Shed A' })).toMatchObject({ ok: true })
    expect(findDuplicatePen([{ id: 'x', farmId: FARM, name: 'Shed A' }], 'shed a', 'x')).toBeUndefined()
  })

  it('two rapid saves of the same pen create one row', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([
      savePen(db, { farmId: FARM, name: 'Shed A' }),
      savePen(db, { farmId: FARM, name: 'Shed A' }),
    ])
    expect(a).toEqual(b)
    expect(await db.pens.count()).toBe(1)
  })
})

describe('deletePen', () => {
  it('soft-deletes an empty pen; refuses one with an active animal or batch in it; ignores exited animals and closed batches', async () => {
    const db = fresh()
    await db.pens.bulkAdd([
      { id: 'p1', farmId: FARM, name: 'A' },
      { id: 'p2', farmId: FARM, name: 'B' },
      { id: 'p3', farmId: FARM, name: 'C' },
    ])
    await db.animals.bulkAdd([
      goat('g1', 'p1'),
      goat('g2', 'p2', 'sold'),
      { ...goat('g3', 'p2'), deletedAt: '2026-09-16T00:00:00Z' },
    ])
    await db.batches.bulkAdd([batch('b1', 'p3'), batch('b2', 'p2', 'closed')])
    expect(await penOccupants(db, 'p1')).toBe(1)
    expect(await penOccupants(db, 'p2')).toBe(0)
    expect(await penOccupants(db, 'p3')).toBe(1)
    expect(await deletePen(db, 'p1')).toEqual({ ok: false, reason: 'in_use' })
    expect(await deletePen(db, 'p3')).toEqual({ ok: false, reason: 'in_use' })
    expect(await deletePen(db, 'p2')).toEqual({ ok: true })
    expect((await db.pens.get('p2'))!.deletedAt).toBeTruthy()
    expect((await db.pens.get('p1'))!.deletedAt).toBeUndefined()
    expect(await deletePen(db, 'p2')).toEqual({ ok: false, reason: 'missing' })
    expect(await deletePen(db, 'nope')).toEqual({ ok: false, reason: 'missing' })
  })
})
