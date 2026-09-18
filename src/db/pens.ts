// The write path of the pens table (backlog item 11). Rules: a pen needs a name, the name is
// unique within the farm (case-insensitive), and a pen with animals or batches in it cannot be
// deleted.
//
// A plot (item 15) is a pen with `kind: 'plot'` and an area: a field or a grove is the same
// thing as a shed, a place whose costs are shared by whoever is standing on it.

import type { FarmDB } from './db'
import { newId } from './db'
import type { Pen } from './types'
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

export type PenInput = Input<Pen>
export type PenSaveReason = 'required' | 'duplicate'
export type PenDeleteReason = 'in_use'

/** A live pen of the same name (ignoring `excludeId`), trimmed and case-insensitive. */
export function findDuplicatePen(pens: Pen[], name: string, excludeId?: string): Pen | undefined {
  return live(pens).find((p) => p.id !== excludeId && sameName(p.name, name))
}

/** Create a pen or a plot, or rewrite one when `replaceId` is given. The name is trimmed here. */
export function savePen(db: FarmDB, input: PenInput, opts: SaveOptions = {}): Promise<SaveResult<PenSaveReason>> {
  const name = input.name.trim()
  return singleFlight(keyOf('pen', opts.replaceId, [input.farmId, name, input.kind, input.area]), async () => {
    if (!name) return { ok: false, reason: 'required' }
    const pens = await db.pens.where('farmId').equals(input.farmId).toArray()
    if (findDuplicatePen(pens, name, opts.replaceId)) return { ok: false, reason: 'duplicate' }
    // An area belongs to a plot; a pen that is edited back into a shed drops the one it had.
    const plot = input.kind === 'plot'
    const fields = {
      name,
      notes: input.notes?.trim() || undefined,
      kind: input.kind,
      area: plot && input.area && input.area > 0 ? input.area : undefined,
      areaUnit: plot && input.area && input.area > 0 ? (input.areaUnit ?? 'acre') : undefined,
    }
    if (opts.replaceId) {
      await db.pens.update(opts.replaceId, fields)
      return { ok: true, id: opts.replaceId }
    }
    const id = newId()
    await db.pens.add({ id, farmId: input.farmId, ...fields })
    return { ok: true, id }
  })
}

/** Live active animals and batches whose current pen is `penId`. */
export async function penOccupants(db: FarmDB, penId: string): Promise<number> {
  const [animals, batches] = await Promise.all([
    db.animals.where('penId').equals(penId).toArray(),
    db.batches.where('penId').equals(penId).toArray(),
  ])
  return (
    live(animals).filter((a) => a.status === 'active').length +
    live(batches).filter((b) => b.status === 'active').length
  )
}

/** Soft-deletes the pen; refused while an active animal or batch is in it. */
export function deletePen(db: FarmDB, id: string): Promise<DeleteResult<PenDeleteReason>> {
  return singleFlight(keyOf('pen-delete', id, []), async () => {
    const pen = await db.pens.get(id)
    if (!pen || pen.deletedAt) return { ok: false, reason: 'missing' }
    if ((await penOccupants(db, id)) > 0) return { ok: false, reason: 'in_use' }
    await markDeleted(db, 'pens', id)
    return { ok: true }
  })
}
