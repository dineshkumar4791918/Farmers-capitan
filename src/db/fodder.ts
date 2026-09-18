// The feed item a fodder crop's cuttings go into (docs/PRODUCT_PLAN.md item 17).
//
// A fodder crop is only feed once it has somewhere to go: a kg feed item that a goat's feed log
// can name. The owner picks one on the crop type form, or leaves it and gets one made here the
// day the crop is first planted, named after the crop. Made once: a second lot of the same crop
// finds the link already set, and a crop that was unlinked by deleting its feed item is relinked
// to a live item of the same name before a new one is made.
//
// Owner only, like planting itself: a worker cannot write crop types or feed items (sync
// contract), and the forms that call this are owner-only pages.

import type { FarmDB } from './db'
import { newId } from './db'
import type { CropType, FeedItem } from './types'
import { findDuplicateFeedItem } from './feedItems'

type FodderRef = Pick<CropType, 'id' | 'name' | 'shape' | 'feedItemId'>

/**
 * The feed item this fodder crop feeds into, made if it has none. Returns its id, or undefined
 * for a crop that is not fodder. Runs in one transaction so two taps cannot make two items.
 */
export async function ensureFodderFeedItem(db: FarmDB, farmId: string, crop: FodderRef): Promise<string | undefined> {
  if (crop.shape !== 'fodder') return undefined
  return db.transaction('rw', db.feedItems, db.cropTypes, async () => {
    const items = await db.feedItems.where('farmId').equals(farmId).toArray()
    const linked = crop.feedItemId ? items.find((f) => f.id === crop.feedItemId && !f.deletedAt) : undefined
    if (linked) return linked.id
    let id = findDuplicateFeedItem(items, crop.name)?.id
    if (!id) {
      id = newId()
      const item: FeedItem = { id, farmId, name: crop.name.trim(), unit: 'kg', category: 'feed' }
      await db.feedItems.add(item)
    }
    await db.cropTypes.update(crop.id, { feedItemId: id })
    return id
  })
}
