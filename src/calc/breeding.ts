import type { Snapshot } from './snapshot'
import type { Animal, Breeding } from '../db/types'
import { GESTATION_DAYS } from '../db/types'
import { addDays, daysBetween } from './dates'

export function expectedDateFor(species: string, matingDate: string): string {
  return addDays(matingDate, GESTATION_DAYS[species] ?? 150)
}

export interface ExpectedBirth {
  breeding: Breeding
  mother: Animal
  daysLeft: number
}

/** Pregnancies expected to deliver within `horizonDays`, or already past due. */
export function expectedBirths(s: Snapshot, horizonDays = 14): ExpectedBirth[] {
  const out: ExpectedBirth[] = []
  for (const b of s.breedings) {
    if (b.status !== 'expecting' || !b.expectedDate) continue
    const mother = s.animals.find((a) => a.id === b.motherId)
    if (!mother || mother.status !== 'active') continue
    const daysLeft = daysBetween(s.today, b.expectedDate)
    if (daysLeft > horizonDays) continue
    out.push({ breeding: b, mother, daysLeft })
  }
  return out.sort((a, b) => a.daysLeft - b.daysLeft)
}

export function offspringOf(s: Snapshot, motherId: string): Animal[] {
  return s.animals
    .filter((a) => a.motherId === motherId)
    .sort((a, b) => (b.dob ?? b.entryDate).localeCompare(a.dob ?? a.entryDate))
}

export interface NewbornSpec {
  tagNo: string
  sex: 'male' | 'female'
}

/** Build the animal rows for a litter. Pure, so it can be tested; ids are supplied by the caller. */
export function buildOffspring(mother: Animal, birthDate: string, kids: NewbornSpec[], ids: string[]): Animal[] {
  return kids.map((k, i) => ({
    id: ids[i],
    farmId: mother.farmId,
    tagNo: k.tagNo.trim(),
    species: mother.species,
    breed: mother.breed,
    sex: k.sex,
    dob: birthDate,
    entryDate: birthDate,
    entryType: 'born',
    purchasePrice: 0,
    motherId: mother.id,
    penId: mother.penId,
    status: 'active',
  }))
}

/** Suggest tags for a litter: MOTHER-K1, MOTHER-K2 … skipping tags already taken. */
export function suggestKidTags(motherTag: string, count: number, existing: Set<string>): string[] {
  const out: string[] = []
  let n = 1
  while (out.length < count) {
    const tag = `${motherTag}-K${n}`
    if (!existing.has(tag.toLowerCase())) out.push(tag)
    n += 1
  }
  return out
}
