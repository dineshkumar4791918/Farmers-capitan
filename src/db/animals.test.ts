import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import {
  deleteAnimal,
  entryWeightDate,
  exitAnimal,
  findDuplicateTag,
  findEntryWeightLog,
  saveAnimal,
  statusForExit,
  type AnimalInput,
} from './animals'
import { saveWeightLog } from './logs'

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

describe('entry weight and target weight (item 12)', () => {
  const weightsOf = async (db: FarmDB, id: string) =>
    (await db.weightLogs.toArray())
      .filter((w) => w.targetId === id && !w.deletedAt)
      .sort((a, b) => a.date.localeCompare(b.date))

  it('writes one weight log dated the entry date, and nothing when the field is left empty', async () => {
    const db = fresh()
    const r = await saveAnimal(db, input('G-1', { entryWeightKg: 22 }))
    if (!r.ok) throw new Error('setup')
    expect(await weightsOf(db, r.id)).toMatchObject([
      { date: '2026-09-01', targetType: 'animal', targetId: r.id, weightKg: 22, method: 'scale', farmId: FARM },
    ])
    const none = await saveAnimal(db, input('G-2'))
    if (!none.ok) throw new Error('setup')
    expect(await weightsOf(db, none.id)).toEqual([])
  })

  it("dates a born animal's birth weight at its date of birth, and at the entry date when it has none", async () => {
    const db = fresh()
    const kid = await saveAnimal(db, input('K-1', { entryType: 'born', dob: '2026-08-20', entryWeightKg: 3.2 }))
    if (!kid.ok) throw new Error('setup')
    expect(await weightsOf(db, kid.id)).toMatchObject([{ date: '2026-08-20', weightKg: 3.2 }])
    const noDob = await saveAnimal(db, input('K-2', { entryType: 'born', entryWeightKg: 3 }))
    if (!noDob.ok) throw new Error('setup')
    expect(await weightsOf(db, noDob.id)).toMatchObject([{ date: '2026-09-01', weightKg: 3 }])
    expect(entryWeightDate({ entryType: 'born', entryDate: '2026-09-01', dob: '2026-08-20' })).toBe('2026-08-20')
    expect(entryWeightDate({ entryType: 'purchased', entryDate: '2026-09-01', dob: '2026-08-20' })).toBe('2026-09-01')
  })

  it('editing the entry weight updates the same log and leaves later weight logs alone', async () => {
    const db = fresh()
    const r = await saveAnimal(db, input('G-1', { entryWeightKg: 22 }))
    if (!r.ok) throw new Error('setup')
    await saveWeightLog(db, {
      farmId: FARM,
      date: '2026-09-08',
      targetType: 'animal',
      targetId: r.id,
      weightKg: 24,
      method: 'scale',
    })
    expect(await saveAnimal(db, input('G-1', { entryWeightKg: 23 }), { replaceId: r.id })).toEqual({
      ok: true,
      id: r.id,
    })
    const after = await weightsOf(db, r.id)
    expect(after).toHaveLength(2)
    expect(after).toMatchObject([
      { date: '2026-09-01', weightKg: 23 },
      { date: '2026-09-08', weightKg: 24 },
    ])
    // The entry log kept its id: it was corrected, not replaced.
    expect(findEntryWeightLog(after, { ...input('G-1'), id: r.id })?.id).toBe((await weightsOf(db, r.id))[0].id)
  })

  it('refuses zero, a negative and an absurd weight, and writes nothing at all', async () => {
    const db = fresh()
    for (const kg of [0, -5, 2001]) {
      expect(await saveAnimal(db, input('G-1', { entryWeightKg: kg }))).toEqual({ ok: false, reason: 'bad_weight' })
      expect(await db.animals.count()).toBe(0)
      expect(await db.weightLogs.count()).toBe(0)
    }
    expect(await saveAnimal(db, input('G-1', { entryWeightKg: 2000 }))).toMatchObject({ ok: true })
  })

  it('round-trips the target sale weight on the row', async () => {
    const db = fresh()
    const r = await saveAnimal(db, input('G-1', { targetWeightKg: 35 }))
    if (!r.ok) throw new Error('setup')
    expect((await db.animals.get(r.id))!.targetWeightKg).toBe(35)
    await saveAnimal(db, input('G-1', { targetWeightKg: 40 }), { replaceId: r.id })
    expect((await db.animals.get(r.id))!.targetWeightKg).toBe(40)
    await saveAnimal(db, input('G-1'), { replaceId: r.id })
    expect((await db.animals.get(r.id))!.targetWeightKg).toBeUndefined()
  })
})
