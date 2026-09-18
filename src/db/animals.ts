// The write path of the animals table (backlog item 11). Rules: tag number and entry date are
// required; the tag is unique within the farm (case-insensitive); the animal form never changes
// status or exit fields (those come from exitAnimal, which only an active animal accepts).

import type { FarmDB } from './db'
import { newId } from './db'
import type { Animal, AnimalStatus, ExitType, WeightLog } from './types'
import { saveWeightLog } from './logs'
import { omit } from '../lib/omit'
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

/**
 * What the animal form saves: everything but the exit block, which the form cannot set, plus
 * the optional entry weight, which is not a field of the row but a weight log written with it.
 */
export type AnimalInput = Omit<Input<Animal>, keyof AnimalExit> & {
  /**
   * Optional weight at entry (kg, backlog item 12). Filling it writes the animal's first weight
   * log, dated the entry date — or the date of birth for an animal born here with one — so daily
   * gain, feed cost per kilo and the sell signal work from the first day. Re-saving an animal
   * that already has exactly one weight log at that date updates that log instead of adding a
   * second; later weight logs are never touched. Leaving it out changes no weight log.
   */
  entryWeightKg?: number
}
/**
 * What tagging a tree saves (item 16): one palm watched on its own. It goes through
 * `saveAnimal`, because a tagged tree is an animal — its species is 'tree', its tag is its
 * number on the trunk, its entry date is the day it was planted and its breed is the variety.
 * Felling it is exiting it, which `exitAnimal` already does.
 */
export type TreeInput = Omit<AnimalInput, 'species' | 'kind' | 'sex' | 'entryType' | 'entryWeightKg'> & {
  cropTypeId: string
}

export function saveTree(db: FarmDB, input: TreeInput, opts: SaveOptions = {}): Promise<SaveResult<AnimalSaveReason>> {
  if (!input.cropTypeId) return Promise.resolve({ ok: false, reason: 'required' })
  return saveAnimal(
    db,
    // A tree has no sex and was not born here; the fields exist on the row and are given the
    // only values that mean anything, so nothing downstream has to special-case a missing one.
    { ...input, species: 'tree', kind: 'tree', sex: 'female', entryType: 'purchased' },
    opts,
  )
}

export type AnimalSaveReason = 'required' | 'duplicate' | 'bad_weight'
export type AnimalExitReason = 'required' | 'not_active' | 'missing'

/** The heaviest weight an animal of any species on this farm could plausibly be (kg). */
export const MAX_WEIGHT_KG = 2000

/** An entry weight is optional, but when given it must be a plausible live weight. */
export function isValidEntryWeight(kg: number | undefined): boolean {
  return kg === undefined || (Number.isFinite(kg) && kg > 0 && kg <= MAX_WEIGHT_KG)
}

/** The date the entry weight is logged on: the date of birth of an animal born here, else the entry date. */
export function entryWeightDate(a: Pick<Animal, 'entryType' | 'entryDate' | 'dob'>): string {
  return a.entryType === 'born' && a.dob ? a.dob : a.entryDate
}

/**
 * The animal's entry weight log, when there is exactly one live weight log on its entry-weight
 * date. Two logs on that date are an ambiguity the form leaves alone rather than overwriting.
 */
export function findEntryWeightLog(
  logs: WeightLog[],
  a: Pick<Animal, 'id' | 'entryType' | 'entryDate' | 'dob'>,
): WeightLog | undefined {
  const date = entryWeightDate(a)
  const at = live(logs).filter((l) => l.targetType === 'animal' && l.targetId === a.id && l.date === date)
  return at.length === 1 ? at[0] : undefined
}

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
    if (!isValidEntryWeight(input.entryWeightKg)) return { ok: false, reason: 'bad_weight' }
    const animals = await db.animals.where('farmId').equals(input.farmId).toArray()
    if (findDuplicateTag(animals, tagNo, opts.replaceId)) return { ok: false, reason: 'duplicate' }
    const stored = opts.replaceId ? animals.find((a) => a.id === opts.replaceId) : undefined
    const exit: AnimalExit = { status: 'active' }
    if (stored) for (const k of EXIT_FIELDS) Object.assign(exit, { [k]: stored[k] })
    const id = opts.replaceId ?? newId()
    const row: Animal = {
      ...omit(input, 'entryWeightKg'),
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
    // One transaction, so an animal is never stored without the entry weight it was saved with.
    await db.transaction('rw', db.animals, db.weightLogs, async () => {
      await db.animals.put(row)
      if (input.entryWeightKg === undefined) return
      // On an edit, reuse the log the form showed (found on the stored row's date, which is what
      // the form read), so changing the weight — or the entry date — corrects it instead of
      // adding a second one. Later weight logs are left alone.
      const logs = stored ? await db.weightLogs.where('[targetType+targetId]').equals(['animal', id]).toArray() : []
      const existing = stored ? findEntryWeightLog(logs, stored) : undefined
      await saveWeightLog(
        db,
        {
          farmId: row.farmId,
          date: entryWeightDate(row),
          targetType: 'animal',
          targetId: id,
          weightKg: input.entryWeightKg,
          method: 'scale',
        },
        existing ? { replaceId: existing.id } : {},
      )
    })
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
