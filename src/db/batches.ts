// The write path of the batches table (backlog item 11). Rules: name, a positive initial count
// and an entry date are required; the batch form never changes status or the closed date (a
// closed batch stays closed until reopenBatch, and closeBatch only closes an active one).

import type { FarmDB } from './db'
import { newId } from './db'
import type { Batch } from './types'
import {
  keyOf,
  markDeleted,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

/** What the batch form saves: everything but the status block, which only closeBatch / reopenBatch change. */
export type BatchInput = Omit<Input<Batch>, 'status' | 'closedDate'>
export type BatchSaveReason = 'required'
export type BatchStatusReason = 'missing' | 'closed' | 'active'

/**
 * Create a batch, or rewrite one when `replaceId` is given. A new batch starts active; an
 * existing one keeps its status and closed date as stored. Name and notes are trimmed.
 */
export function saveBatch(db: FarmDB, input: BatchInput, opts: SaveOptions = {}): Promise<SaveResult<BatchSaveReason>> {
  const name = input.name.trim()
  return singleFlight(
    keyOf('batch', opts.replaceId, [input.farmId, name, input.entryDate, input.initialCount]),
    async () => {
      if (!name || !(input.initialCount > 0) || !input.entryDate) return { ok: false, reason: 'required' }
      const stored = opts.replaceId ? await db.batches.get(opts.replaceId) : undefined
      const id = opts.replaceId ?? newId()
      const row: Batch = {
        ...input,
        id,
        name,
        notes: input.notes?.trim() || undefined,
        penId: input.penId || undefined,
        status: stored?.status ?? 'active',
        closedDate: stored?.closedDate,
      }
      await db.batches.put(row)
      return { ok: true, id }
    },
  )
}

/** Closes an active batch on `closedDate`; a closed batch is left as it is. */
export function closeBatch(db: FarmDB, id: string, closedDate: string): Promise<SaveResult<BatchStatusReason>> {
  return singleFlight(keyOf('batch-close', id, [closedDate]), async () => {
    const b = await db.batches.get(id)
    if (!b || b.deletedAt) return { ok: false, reason: 'missing' }
    if (b.status === 'closed') return { ok: false, reason: 'closed' }
    await db.batches.update(id, { status: 'closed', closedDate })
    return { ok: true, id }
  })
}

/** Reopens a closed batch, clearing its closed date. */
export function reopenBatch(db: FarmDB, id: string): Promise<SaveResult<BatchStatusReason>> {
  return singleFlight(keyOf('batch-reopen', id, []), async () => {
    const b = await db.batches.get(id)
    if (!b || b.deletedAt) return { ok: false, reason: 'missing' }
    if (b.status === 'active') return { ok: false, reason: 'active' }
    await db.batches.update(id, { status: 'active', closedDate: undefined })
    return { ok: true, id }
  })
}

/**
 * What the crop form saves (item 15): a season of one crop type on a plot. It goes through
 * `saveBatch`, because a crop lot is a batch — the species is 'crop', the entry date is the
 * planting date, the pen is the plot, and the purchase price is the seed and the planting. A
 * lot counted by area rather than by plant carries a count of one, so the day it was planted
 * still counts it as standing on the plot.
 */
export type CropLotInput = Omit<BatchInput, 'species' | 'kind' | 'initialCount'> & {
  initialCount?: number
  cropTypeId: string
}

export function saveCropLot(
  db: FarmDB,
  input: CropLotInput,
  opts: SaveOptions = {},
): Promise<SaveResult<BatchSaveReason>> {
  if (!input.cropTypeId) return Promise.resolve({ ok: false, reason: 'required' })
  return saveBatch(
    db,
    {
      ...input,
      species: 'crop',
      kind: 'crop',
      initialCount: input.initialCount && input.initialCount > 0 ? input.initialCount : 1,
    },
    opts,
  )
}

/**
 * What the grove form saves (item 16): a stand of trees on a plot. A grove is a batch — the
 * species is 'crop', the entry date is the planting date, the pen is the plot, the initial count
 * is the trees and the purchase price is what the stand cost to establish. `bearingFrom` is the
 * day it started bearing; a young stand that has not started carries none, and its yield figure
 * is withheld rather than divided by nothing.
 */
export type GroveInput = Omit<BatchInput, 'species' | 'kind'> & { cropTypeId: string }

export function saveGrove(db: FarmDB, input: GroveInput, opts: SaveOptions = {}): Promise<SaveResult<BatchSaveReason>> {
  if (!input.cropTypeId) return Promise.resolve({ ok: false, reason: 'required' })
  return saveBatch(db, { ...input, species: 'crop', kind: 'grove' }, opts)
}

/** Soft-deletes the batch. */
export function deleteBatch(db: FarmDB, id: string): Promise<DeleteResult<never>> {
  return singleFlight(keyOf('batch-delete', id, []), async () => {
    const b = await db.batches.get(id)
    if (!b || b.deletedAt) return { ok: false, reason: 'missing' }
    await markDeleted(db, 'batches', id)
    return { ok: true }
  })
}
