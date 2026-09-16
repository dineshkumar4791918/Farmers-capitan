import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { expectingOf, findDuplicateKid, markBreedingFailed, recordBirth, saveMating } from './breedings'
import type { Animal } from './types'

let n = 0
const fresh = () => new FarmDB(`breedings-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const mother: Animal = {
  id: 'm',
  farmId: FARM,
  tagNo: 'G-1',
  species: 'goat',
  breed: 'Boer',
  sex: 'female',
  entryDate: '2026-01-01',
  entryType: 'purchased',
  purchasePrice: 0,
  status: 'active',
  penId: 'p1',
}

describe('saveMating', () => {
  it('records an expecting pregnancy once per mother; a second mating while expecting is refused', async () => {
    const db = fresh()
    expect(await saveMating(db, { farmId: FARM, motherId: '', matingDate: '2026-09-01' })).toEqual({
      ok: false,
      reason: 'required',
    })
    const r = await saveMating(db, {
      farmId: FARM,
      motherId: 'm',
      sireId: '',
      sireNote: ' Neighbour buck ',
      matingDate: '2026-09-01',
      expectedDate: '2027-01-29',
    })
    if (!r.ok) throw new Error('setup')
    const row = (await db.breedings.get(r.id))!
    expect(row).toMatchObject({
      motherId: 'm',
      status: 'expecting',
      sireNote: 'Neighbour buck',
      expectedDate: '2027-01-29',
    })
    expect(row.sireId).toBeUndefined()
    expect(await saveMating(db, { farmId: FARM, motherId: 'm', matingDate: '2026-09-02' })).toEqual({
      ok: false,
      reason: 'already_expecting',
    })
    expect(expectingOf(await db.breedings.toArray(), 'm')?.id).toBe(r.id)
    expect(await markBreedingFailed(db, r.id)).toEqual({ ok: true, id: r.id })
    expect(await markBreedingFailed(db, r.id)).toEqual({ ok: false, reason: 'not_expecting' })
    expect(await markBreedingFailed(db, 'nope')).toEqual({ ok: false, reason: 'missing' })
    expect(await saveMating(db, { farmId: FARM, motherId: 'm', matingDate: '2026-09-02' })).toMatchObject({ ok: true })
  })
})

describe('recordBirth', () => {
  it('creates the kids as born animals and delivers the pregnancy in one go; a new record when there was no pregnancy', async () => {
    const db = fresh()
    await db.animals.add(mother)
    const preg = await saveMating(db, { farmId: FARM, motherId: 'm', matingDate: '2026-04-01' })
    if (!preg.ok) throw new Error('setup')
    const r = await recordBirth(db, {
      mother,
      birthDate: '2026-09-16',
      kids: [
        { tagNo: 'G-1a', sex: 'female' },
        { tagNo: 'G-1b', sex: 'male' },
      ],
      stillborn: 1,
      breeding: (await db.breedings.get(preg.id))!,
    })
    expect(r).toMatchObject({ ok: true, id: preg.id })
    if (!r.ok || !('animalIds' in r)) throw new Error('expected animal ids')
    expect(r.animalIds).toHaveLength(2)
    expect(await db.breedings.get(preg.id)).toMatchObject({
      status: 'delivered',
      birthDate: '2026-09-16',
      bornAlive: 2,
      stillborn: 1,
    })
    const kids = await db.animals.filter((a) => a.motherId === 'm').toArray()
    expect(kids.map((k) => k.tagNo).sort()).toEqual(['G-1a', 'G-1b'])
    expect(kids[0]).toMatchObject({
      entryType: 'born',
      dob: '2026-09-16',
      entryDate: '2026-09-16',
      purchasePrice: 0,
      species: 'goat',
      breed: 'Boer',
      penId: 'p1',
      status: 'active',
    })
    const again = await recordBirth(db, { mother, birthDate: '2026-09-16', kids: [], stillborn: 2 })
    expect(again.ok).toBe(true)
    expect(await db.breedings.count()).toBe(2)
    expect(await db.breedings.filter((b) => b.bornAlive === 0 && b.stillborn === 2).count()).toBe(1)
  })

  it('refuses an empty tag, a tag already on the farm and a tag repeated in the litter, writing nothing', async () => {
    const db = fresh()
    await db.animals.add(mother)
    for (const kids of [
      [{ tagNo: ' ', sex: 'female' as const }],
      [{ tagNo: 'g-1', sex: 'female' as const }],
      [
        { tagNo: 'K1', sex: 'female' as const },
        { tagNo: 'k1 ', sex: 'male' as const },
      ],
    ]) {
      expect(await recordBirth(db, { mother, birthDate: '2026-09-16', kids, stillborn: 0 })).toEqual({
        ok: false,
        reason: 'duplicate',
      })
    }
    expect(
      await recordBirth(db, { mother, birthDate: '', kids: [{ tagNo: 'K1', sex: 'female' }], stillborn: 0 }),
    ).toEqual({ ok: false, reason: 'required' })
    expect(await db.animals.count()).toBe(1)
    expect(await db.breedings.count()).toBe(0)
    expect(findDuplicateKid([mother], [{ tagNo: 'K1', sex: 'female' }])).toBeUndefined()
  })

  it('two rapid saves of the same birth create one litter', async () => {
    const db = fresh()
    await db.animals.add(mother)
    const birth = () =>
      recordBirth(db, { mother, birthDate: '2026-09-16', kids: [{ tagNo: 'K1', sex: 'female' }], stillborn: 0 })
    const [a, b] = await Promise.all([birth(), birth()])
    expect(a).toEqual(b)
    expect(await db.animals.count()).toBe(2)
    expect(await db.breedings.count()).toBe(1)
  })
})
