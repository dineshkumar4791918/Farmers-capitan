// The write path of the breedings table (backlog item 11): a mating, a birth (which also
// creates the kids as animals, in one transaction) and a failed pregnancy. Rules: a mother has
// at most one expecting pregnancy; every kid needs a tag that is unique within the farm and
// within the litter; only an expecting pregnancy can be marked failed.

import type { FarmDB } from './db'
import { newId } from './db'
import type { Animal, Breeding } from './types'
import { buildOffspring, type NewbornSpec } from '../calc/breeding'
import { findDuplicateTag } from './animals'
import { keyOf, live, sameName, singleFlight, type Input, type SaveResult, type Saved } from './writePath'

export type MatingInput = Omit<Input<Breeding>, 'status' | 'birthDate' | 'bornAlive' | 'stillborn'>
export type MatingReason = 'required' | 'already_expecting'
export type BirthReason = 'required' | 'duplicate'
export type BreedingStatusReason = 'missing' | 'not_expecting'

/** The expecting pregnancy of a mother, if any (live rows only). */
export function expectingOf(breedings: Breeding[], motherId: string): Breeding | undefined {
  return live(breedings).find((b) => b.motherId === motherId && b.status === 'expecting')
}

/** Records a mating: a new expecting pregnancy for the mother. */
export function saveMating(db: FarmDB, input: MatingInput): Promise<SaveResult<MatingReason>> {
  return singleFlight(keyOf('mating', undefined, [input.motherId, input.matingDate]), async () => {
    if (!input.motherId) return { ok: false, reason: 'required' }
    const rows = await db.breedings.where('motherId').equals(input.motherId).toArray()
    if (expectingOf(rows, input.motherId)) return { ok: false, reason: 'already_expecting' }
    const id = newId()
    await db.breedings.add({
      id,
      ...input,
      sireId: input.sireId || undefined,
      sireNote: input.sireNote?.trim() || undefined,
      status: 'expecting',
    })
    return { ok: true, id }
  })
}

export interface BirthInput {
  mother: Animal
  birthDate: string
  kids: NewbornSpec[]
  stillborn: number
  /** The pregnancy being delivered, when one was recorded; otherwise a delivered record is created. */
  breeding?: Breeding
}

/** A kid tag that is empty, already on the farm, or repeated within the litter. */
export function findDuplicateKid(animals: Animal[], kids: NewbornSpec[]): NewbornSpec | undefined {
  return kids.find(
    (k, i) =>
      !k.tagNo.trim() || findDuplicateTag(animals, k.tagNo) || kids.findIndex((o) => sameName(o.tagNo, k.tagNo)) !== i,
  )
}

/**
 * Records a birth: the kids become animals born on the farm (entryType 'born', motherId set)
 * and the pregnancy, or a new record, is marked delivered. One transaction, so a duplicate
 * tag or a failed write leaves nothing behind. Returns the breeding id and the new animal ids.
 */
export function recordBirth(
  db: FarmDB,
  input: BirthInput,
): Promise<SaveResult<BirthReason> | (Saved & { animalIds: string[] })> {
  const { mother, birthDate, kids } = input
  return singleFlight(
    keyOf('birth', input.breeding?.id, [mother.id, birthDate, kids.map((k) => k.tagNo).join(',')]),
    async () => {
      if (!birthDate) return { ok: false, reason: 'required' }
      const animals = await db.animals.where('farmId').equals(mother.farmId).toArray()
      if (findDuplicateKid(animals, kids)) return { ok: false, reason: 'duplicate' }
      const animalIds = kids.map(() => newId())
      const rows = buildOffspring(mother, birthDate, kids, animalIds)
      const stillborn = Number.isFinite(input.stillborn) ? input.stillborn : 0
      const rec: Breeding = input.breeding
        ? { ...input.breeding, status: 'delivered', birthDate, bornAlive: rows.length, stillborn }
        : {
            id: newId(),
            farmId: mother.farmId,
            motherId: mother.id,
            status: 'delivered',
            birthDate,
            bornAlive: rows.length,
            stillborn,
          }
      await db.transaction('rw', db.animals, db.breedings, async () => {
        if (rows.length) await db.animals.bulkAdd(rows)
        await db.breedings.put(rec)
      })
      return { ok: true, id: rec.id, animalIds }
    },
  )
}

/** Marks an expecting pregnancy as failed. */
export function markBreedingFailed(db: FarmDB, id: string): Promise<SaveResult<BreedingStatusReason>> {
  return singleFlight(keyOf('breeding-failed', id, []), async () => {
    const b = await db.breedings.get(id)
    if (!b || b.deletedAt) return { ok: false, reason: 'missing' }
    if (b.status !== 'expecting') return { ok: false, reason: 'not_expecting' }
    await db.breedings.update(id, { status: 'failed' })
    return { ok: true, id }
  })
}
