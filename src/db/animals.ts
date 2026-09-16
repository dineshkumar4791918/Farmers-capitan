// The write path of the animals table (backlog item 11). Rules: tag number and entry date are
// required; the tag is unique within the farm (case-insensitive); the animal form never changes
// status or exit fields (those come from exitAnimal, which only an active animal accepts).

import type { FarmDB } from './db'
import { newId } from './db'
import type { Animal, AnimalStatus, ExitType } from './types'
import {
  keyOf,
  live,
  markDeleted,
  sameName,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

/** The exit block of an animal, set by exitAnimal and kept by saveAnimal. */
export type AnimalExit = Pick<
  Animal,
  'status' | 'exitDate' | 'exitType' | 'exitWeightKg' | 'exitWeightBasis' | 'exitRatePerKg' | 'exitPrice' | 'exitNotes'
>
const EXIT_FIELDS: (keyof AnimalExit)[] = [
  'status',
  'exitDate',
  'exitType',
  'exitWeightKg',
  'exitWeightBasis',
  'exitRatePerKg',
  'exitPrice',
  'exitNotes',
]

/** What the animal form saves: everything but the exit block, which the form cannot set. */
export type AnimalInput = Omit<Input<Animal>, keyof AnimalExit>
export type AnimalSaveReason = 'required' | 'duplicate'
export type AnimalExitReason = 'required' | 'not_active' | 'missing'

/** A live animal with the same tag (ignoring `excludeId`), trimmed and case-insensitive. */
export function findDuplicateTag(animals: Animal[], tagNo: string, excludeId?: string): Animal | undefined {
  return live(animals).find((a) => a.id !== excludeId && sameName(a.tagNo, tagNo))
}

/**
 * Create an animal, or rewrite one when `replaceId` is given. A new animal starts active; an
 * existing one keeps its status and exit fields as stored. Optional text fields are stored
 * trimmed, and empty ones are dropped.
 */
export function saveAnimal(
  db: FarmDB,
  input: AnimalInput,
  opts: SaveOptions = {},
): Promise<SaveResult<AnimalSaveReason>> {
  const tagNo = input.tagNo.trim()
  return singleFlight(keyOf('animal', opts.replaceId, [input.farmId, tagNo, input.entryDate]), async () => {
    if (!tagNo || !input.entryDate) return { ok: false, reason: 'required' }
    const animals = await db.animals.where('farmId').equals(input.farmId).toArray()
    if (findDuplicateTag(animals, tagNo, opts.replaceId)) return { ok: false, reason: 'duplicate' }
    const stored = opts.replaceId ? animals.find((a) => a.id === opts.replaceId) : undefined
    const exit: AnimalExit = { status: 'active' }
    if (stored) for (const k of EXIT_FIELDS) Object.assign(exit, { [k]: stored[k] })
    const id = opts.replaceId ?? newId()
    const row: Animal = {
      ...input,
      id,
      tagNo,
      breed: text(input.breed),
      source: text(input.source),
      notes: text(input.notes),
      motherId: input.motherId || undefined,
      penId: input.penId || undefined,
      dob: input.dob || undefined,
      purchasePrice: input.entryType === 'born' ? 0 : input.purchasePrice,
      ...exit,
    }
    await db.animals.put(row)
    return { ok: true, id }
  })
}

const text = (v: string | undefined): string | undefined => v?.trim() || undefined

/** What the exit sheet records. `status` follows from the exit type. */
export type AnimalExitInput = {
  exitDate: string
  exitType: ExitType
  exitWeightKg?: number
  exitWeightBasis?: 'live' | 'carcass'
  exitRatePerKg?: number
  exitPrice?: number
  exitNotes?: string
}

export function statusForExit(exitType: ExitType): AnimalStatus {
  return exitType === 'dead' ? 'dead' : exitType === 'transferred' ? 'transferred' : 'sold'
}

/** Marks an active animal sold, dead or transferred with the exit details. */
export function exitAnimal(db: FarmDB, id: string, exit: AnimalExitInput): Promise<SaveResult<AnimalExitReason>> {
  return singleFlight(keyOf('animal-exit', id, [exit.exitType, exit.exitDate]), async () => {
    if (!exit.exitDate) return { ok: false, reason: 'required' }
    const a = await db.animals.get(id)
    if (!a || a.deletedAt) return { ok: false, reason: 'missing' }
    if (a.status !== 'active') return { ok: false, reason: 'not_active' }
    await db.animals.update(id, { ...exit, status: statusForExit(exit.exitType), exitNotes: text(exit.exitNotes) })
    return { ok: true, id }
  })
}

/** Soft-deletes the animal. */
export function deleteAnimal(db: FarmDB, id: string): Promise<DeleteResult<never>> {
  return singleFlight(keyOf('animal-delete', id, []), async () => {
    const a = await db.animals.get(id)
    if (!a || a.deletedAt) return { ok: false, reason: 'missing' }
    await markDeleted(db, 'animals', id)
    return { ok: true }
  })
}
