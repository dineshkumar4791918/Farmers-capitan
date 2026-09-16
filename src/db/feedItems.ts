// The write path of the feedItems table (backlog item 11). Rules: a feed item needs a name,
// unique within the farm (case-insensitive); a ration also needs at least one ingredient, the
// wet kg one batch yields and the wet kg of its trough unit; an item used by a ration recipe,
// a feed log or a purchase cannot be deleted.

import type { FarmDB } from './db'
import { newId } from './db'
import { omit } from '../lib/omit'
import type { FeedItem } from './types'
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

export type FeedItemInput = Input<FeedItem>
export type FeedItemSaveReason = 'required' | 'duplicate'
export type FeedItemDeleteReason = 'in_use'

/** A live feed item with the same name (ignoring `excludeId`), trimmed and case-insensitive. */
export function findDuplicateFeedItem(items: FeedItem[], name: string, excludeId?: string): FeedItem | undefined {
  return live(items).find((f) => f.id !== excludeId && sameName(f.name, name))
}

/** A ration is complete when it has an ingredient, a batch yield and a unit weight (calc/ration.ts needs all three). */
export function rationComplete(input: Pick<FeedItem, 'kind' | 'recipe' | 'yieldWetKg' | 'unitWetKg'>): boolean {
  if (input.kind !== 'ration') return true
  return (input.recipe?.length ?? 0) > 0 && (input.yieldWetKg ?? 0) > 0 && (input.unitWetKg ?? 0) > 0
}

/** Create a feed item or ration, or update one when `replaceId` is given. The name is trimmed here. */
export function saveFeedItem(
  db: FarmDB,
  input: FeedItemInput,
  opts: SaveOptions = {},
): Promise<SaveResult<FeedItemSaveReason>> {
  const name = input.name.trim()
  return singleFlight(keyOf('feedItem', opts.replaceId, [input.farmId, name, input.unit, input.kind]), async () => {
    if (!name || !rationComplete(input)) return { ok: false, reason: 'required' }
    const items = await db.feedItems.where('farmId').equals(input.farmId).toArray()
    if (findDuplicateFeedItem(items, name, opts.replaceId)) return { ok: false, reason: 'duplicate' }
    if (opts.replaceId) {
      const fields = omit(input, 'farmId')
      await db.feedItems.update(opts.replaceId, { ...fields, name })
      return { ok: true, id: opts.replaceId }
    }
    const id = newId()
    await db.feedItems.add({ id, ...input, name })
    return { ok: true, id }
  })
}

/** Where a feed item is still referenced: a live ration's recipe, a live feed log or a live purchase. */
export async function feedItemInUse(db: FarmDB, id: string): Promise<boolean> {
  const [items, logs, purchases] = await Promise.all([
    db.feedItems.toArray(),
    db.feedLogs.filter((l) => l.feedItemId === id).toArray(),
    db.feedPurchases.where('feedItemId').equals(id).toArray(),
  ])
  if (live(items).some((f) => f.kind === 'ration' && (f.recipe ?? []).some((r) => r.feedItemId === id))) return true
  return live(logs).length > 0 || live(purchases).length > 0
}

/** Soft-deletes the feed item; refused while a ration recipe, a feed log or a purchase uses it. */
export function deleteFeedItem(db: FarmDB, id: string): Promise<DeleteResult<FeedItemDeleteReason>> {
  return singleFlight(keyOf('feedItem-delete', id, []), async () => {
    const item = await db.feedItems.get(id)
    if (!item || item.deletedAt) return { ok: false, reason: 'missing' }
    if (await feedItemInUse(db, id)) return { ok: false, reason: 'in_use' }
    await markDeleted(db, 'feedItems', id)
    return { ok: true }
  })
}
