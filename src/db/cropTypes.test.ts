// The crop types write path (item 15): names are unique, blank calendar rows are dropped, a
// type a crop is growing under cannot be deleted, and the built-ins are seeded once and once only.

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { BUILTIN_CROP_TYPES, cleanSchedules, deleteCropType, saveCropType, seedCropTypes } from './cropTypes'

const farmId = 'farm-1'
let db: FarmDB
let n = 0

beforeEach(async () => {
  db = new FarmDB(`crop-types-${++n}`)
  await db.open()
})

const base = { farmId, shape: 'season' as const, unit: 'kg' }

describe('saving a crop type', () => {
  it('needs a name and a unit, and trims them', async () => {
    expect(await saveCropType(db, { ...base, name: '  ' })).toEqual({ ok: false, reason: 'required' })
    expect(await saveCropType(db, { ...base, name: 'Ragi', unit: '  ' })).toEqual({ ok: false, reason: 'required' })
    const r = await saveCropType(db, { ...base, name: '  Ragi  ', nameTa: '  கேழ்வரகு  ' })
    expect(r.ok).toBe(true)
    const row = (await db.cropTypes.toArray())[0]
    expect(row).toMatchObject({ name: 'Ragi', nameTa: 'கேழ்வரகு', unit: 'kg', shape: 'season' })
  })

  it('refuses a second crop of the same name, however it is capitalised', async () => {
    await saveCropType(db, { ...base, name: 'Ragi' })
    expect(await saveCropType(db, { ...base, name: ' ragi ' })).toEqual({ ok: false, reason: 'duplicate' })
    // Editing the one that exists is not a duplicate of itself.
    const id = (await db.cropTypes.toArray())[0].id
    expect((await saveCropType(db, { ...base, name: 'Ragi', unit: 'bag' }, { replaceId: id })).ok).toBe(true)
    expect((await db.cropTypes.get(id))!.unit).toBe('bag')
  })

  it('keeps a free unit the farmer typed', async () => {
    await saveCropType(db, { ...base, name: 'Betel', unit: 'kottai' })
    expect((await db.cropTypes.toArray())[0].unit).toBe('kottai')
  })
})

describe('a crop type calendar', () => {
  it('drops blank rows, rounds the days, reads a repeat of 0 as once and sorts by day', () => {
    expect(
      cleanSchedules([
        { id: 'b', kind: 'harvest', name: 'Harvest', firstDueDays: 104.6, repeatDays: 0 },
        { id: 'x', kind: 'apply', category: 'fertilizer', name: '   ', firstDueDays: 10 },
        {
          id: 'a',
          kind: 'apply',
          category: 'fertilizer',
          name: ' Top dressing ',
          firstDueDays: 25.4,
          repeatDays: 30.2,
        },
      ]),
    ).toEqual([
      { id: 'a', kind: 'apply', category: 'fertilizer', name: 'Top dressing', firstDueDays: 25, repeatDays: 30 },
      { id: 'b', kind: 'harvest', name: 'Harvest', firstDueDays: 105 },
    ])
  })

  it('never stores a category on a harvest row', () => {
    const rows = cleanSchedules([{ id: 'h', kind: 'harvest', category: 'fertilizer', name: 'Pick', firstDueDays: 70 }])
    expect(rows[0]).not.toHaveProperty('category')
  })
})

describe('deleting a crop type', () => {
  it('is refused while a crop is growing under it', async () => {
    const r = await saveCropType(db, { ...base, name: 'Groundnut' })
    const id = r.ok ? r.id : ''
    await db.batches.add({
      id: 'lot-1',
      farmId,
      name: 'Groundnut 2026',
      species: 'crop',
      kind: 'crop',
      cropTypeId: id,
      entryDate: '2026-06-05',
      initialCount: 1,
      purchasePrice: 0,
      status: 'active',
    })
    expect(await deleteCropType(db, id)).toEqual({ ok: false, reason: 'in_use' })
    await db.batches.update('lot-1', { deletedAt: new Date().toISOString() })
    expect(await deleteCropType(db, id)).toEqual({ ok: true })
    // Soft delete: the row stays so the deletion reaches the other phones.
    expect((await db.cropTypes.get(id))!.deletedAt).toBeTruthy()
  })
})

describe('the built-in crops', () => {
  it('seeds twelve crops with a Tamil name each, and only the first time', async () => {
    expect(BUILTIN_CROP_TYPES).toHaveLength(12)
    expect(BUILTIN_CROP_TYPES.every((c) => !!c.nameTa && !!c.unit)).toBe(true)
    expect(BUILTIN_CROP_TYPES.find((c) => c.name === 'Coconut')!.nameTa).toBe('தென்னை')
    expect(new Set(BUILTIN_CROP_TYPES.map((c) => c.name)).size).toBe(12)

    expect(await seedCropTypes(db, farmId)).toBe(12)
    expect(await seedCropTypes(db, farmId)).toBe(0)
    expect(await db.cropTypes.count()).toBe(12)

    // A farmer who deletes one does not get it back on the next visit to Settings.
    const cane = (await db.cropTypes.toArray()).find((c) => c.name === 'Sugarcane')!
    await deleteCropType(db, cane.id)
    expect(await seedCropTypes(db, farmId)).toBe(0)
  })

  it('gives every calendar row a day and a name the engine will accept', () => {
    for (const c of BUILTIN_CROP_TYPES) {
      expect(cleanSchedules(c.schedules), c.name).toEqual(c.schedules)
      for (const r of c.schedules ?? []) {
        if (r.kind === 'apply') expect(r.category, `${c.name}/${r.name}`).toBeTruthy()
      }
    }
  })
})
