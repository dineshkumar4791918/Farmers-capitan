import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { deleteAnimal, exitAnimal, findDuplicateTag, saveAnimal, statusForExit, type AnimalInput } from './animals'

let n = 0
const fresh = () => new FarmDB(`animals-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const input = (tagNo: string, extra: Partial<AnimalInput> = {}): AnimalInput => ({
  farmId: FARM,
  tagNo,
  species: 'goat',
  sex: 'female',
  entryDate: '2026-09-01',
  entryType: 'purchased',
  purchasePrice: 600000,
  ...extra,
})

describe('saveAnimal', () => {
  it('adds an active animal with trimmed text fields and empty optionals dropped; a born animal has no purchase price', async () => {
    const db = fresh()
    const r = await saveAnimal(
      db,
      input(' G-1 ', { breed: ' Boer ', notes: '  ', source: '', penId: '', motherId: '', dob: '' }),
    )
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = (await db.animals.get(r.id))!
    expect(row).toMatchObject({ tagNo: 'G-1', breed: 'Boer', status: 'active', purchasePrice: 600000 })
    for (const k of ['notes', 'source', 'penId', 'motherId', 'dob', 'exitDate', 'exitType'] as const)
      expect(row[k], k).toBeUndefined()
    const born = await saveAnimal(db, input('G-2', { entryType: 'born', purchasePrice: 5000, motherId: r.id }))
    if (!born.ok) throw new Error('setup')
    expect(await db.animals.get(born.id)).toMatchObject({ entryType: 'born', purchasePrice: 0, motherId: r.id })
  })

  it('requires a tag and an entry date; refuses a tag already on the farm (case-insensitive) unless it is the same animal', async () => {
    const db = fresh()
    expect(await saveAnimal(db, input('  '))).toEqual({ ok: false, reason: 'required' })
    expect(await saveAnimal(db, input('G-1', { entryDate: '' }))).toEqual({ ok: false, reason: 'required' })
    const a = await saveAnimal(db, input('G-1'))
    if (!a.ok) throw new Error('setup')
    expect(await saveAnimal(db, input('g-1'))).toEqual({ ok: false, reason: 'duplicate' })
    expect(await saveAnimal(db, input('g-1', { breed: 'Boer' }), { replaceId: a.id })).toEqual({ ok: true, id: a.id })
    expect(await db.animals.count()).toBe(1)
    expect(await db.animals.get(a.id)).toMatchObject({ tagNo: 'g-1', breed: 'Boer' })
    await db.animals.update(a.id, { deletedAt: '2026-09-16T00:00:00Z' })
    expect(await saveAnimal(db, input('G-1'))).toMatchObject({ ok: true })
    expect(findDuplicateTag([{ ...input('G-9'), id: 'x', status: 'active' }], 'g-9')?.id).toBe('x')
  })

  it('an edit keeps the stored status and exit fields; the exit sheet sets them once, on an active animal only', async () => {
    const db = fresh()
    const a = await saveAnimal(db, input('G-1'))
    if (!a.ok) throw new Error('setup')
    expect(await exitAnimal(db, a.id, { exitDate: '', exitType: 'meat' })).toEqual({ ok: false, reason: 'required' })
    expect(await exitAnimal(db, 'nope', { exitDate: '2026-09-16', exitType: 'meat' })).toEqual({
      ok: false,
      reason: 'missing',
    })
    const exit = {
      exitDate: '2026-09-16',
      exitType: 'meat' as const,
      exitWeightKg: 30,
      exitWeightBasis: 'live' as const,
      exitRatePerKg: 50000,
      exitPrice: 1500000,
      exitNotes: ' buyer X ',
    }
    expect(await exitAnimal(db, a.id, exit)).toEqual({ ok: true, id: a.id })
    expect(await db.animals.get(a.id)).toMatchObject({
      status: 'sold',
      exitDate: '2026-09-16',
      exitType: 'meat',
      exitPrice: 1500000,
      exitNotes: 'buyer X',
    })
    expect(await exitAnimal(db, a.id, { exitDate: '2026-09-17', exitType: 'dead' })).toEqual({
      ok: false,
      reason: 'not_active',
    })
    // The form rewrites the row without touching the exit block.
    expect(await saveAnimal(db, input('G-1', { breed: 'Boer', purchasePrice: 1 }), { replaceId: a.id })).toEqual({
      ok: true,
      id: a.id,
    })
    expect(await db.animals.get(a.id)).toMatchObject({
      breed: 'Boer',
      purchasePrice: 1,
      status: 'sold',
      exitType: 'meat',
      exitWeightKg: 30,
      exitPrice: 1500000,
    })
    expect(statusForExit('live')).toBe('sold')
    expect(statusForExit('dead')).toBe('dead')
    expect(statusForExit('transferred')).toBe('transferred')
  })

  it('two rapid saves of the same animal create one row; deleteAnimal soft-deletes once', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([saveAnimal(db, input('G-1')), saveAnimal(db, input('G-1'))])
    expect(a).toEqual(b)
    expect(await db.animals.count()).toBe(1)
    if (!a.ok) return
    expect(await deleteAnimal(db, a.id)).toEqual({ ok: true })
    expect((await db.animals.get(a.id))!.deletedAt).toBeTruthy()
    expect(await deleteAnimal(db, a.id)).toEqual({ ok: false, reason: 'missing' })
  })

  it("a worker's phone never stores the purchase price (the hooks strip it)", async () => {
    const db = fresh()
    db.role = 'worker'
    const r = await saveAnimal(db, input('G-1', { purchasePrice: 600000, source: 'Market' }))
    if (!r.ok) throw new Error('setup')
    const row = (await db.animals.get(r.id))!
    expect(row.purchasePrice).toBeUndefined()
    expect(row.source).toBeUndefined()
  })
})
