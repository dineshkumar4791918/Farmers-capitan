// The write path of the feedPurchases table (backlog item 11). Rules: a purchase needs a feed
// item, a date and a positive quantity. The table is whole-table money: a worker's phone never
// holds it, and the Feed page hides the sheet from workers.

import type { FarmDB } from './db'
import { newId } from './db'
import { omit } from '../lib/omit'
import type { FeedPurchase } from './types'
import {
  keyOf,
  markDeleted,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

export type FeedPurchaseInput = Input<FeedPurchase>
export type FeedPurchaseSaveReason = 'required'

/** Record a purchase, or correct one when `replaceId` is given. */
export function saveFeedPurchase(
  db: FarmDB,
  input: FeedPurchaseInput,
  opts: SaveOptions = {},
): Promise<SaveResult<FeedPurchaseSaveReason>> {
  return singleFlight(
    keyOf('purchase', opts.replaceId, [input.feedItemId, input.date, input.qty, input.totalCost]),
    async () => {
      if (!input.feedItemId || !input.date || !(input.qty > 0)) return { ok: false, reason: 'required' }
      if (opts.replaceId) {
        const changes = omit(input, 'farmId')
        await db.feedPurchases.update(opts.replaceId, changes)
        return { ok: true, id: opts.replaceId }
      }
      const id = newId()
      await db.feedPurchases.add({ id, ...input })
      return { ok: true, id }
    },
  )
}

/** Soft-deletes the purchase. */
export function deleteFeedPurchase(db: FarmDB, id: string): Promise<DeleteResult<never>> {
  return singleFlight(keyOf('purchase-delete', id, []), async () => {
    const row = await db.feedPurchases.get(id)
    if (!row || row.deletedAt) return { ok: false, reason: 'missing' }
    await markDeleted(db, 'feedPurchases', id)
    return { ok: true }
  })
}
