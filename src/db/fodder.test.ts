// The feed item a fodder crop feeds into (item 17): made once, named after the crop, found
// again by name when the link was lost, and never made for a crop that is not fodder.

import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { saveCropType } from './cropTypes'
import { ensureFodderFeedItem } from './fodder'

const farmId = 'farm-1'
let db: FarmDB
let n = 0

beforeEach(async () => {
  db = new FarmDB(`fodder-${++n}`)
  await db.open()
})

const crop = async (shape: 'fodder' | 'season', name = 'CO-4 grass') => {
  const r = await saveCropType(db, { farmId, name, shape, unit: 'kg' })
  if (!r.ok) throw new Error(r.reason)
  return (await db.cropTypes.get(r.id))!
}

describe('ensureFodderFeedItem', () => {
  it('makes a kg feed item named after the crop and links it, once', async () => {
    const c = await crop('fodder')
    const id = await ensureFodderFeedItem(db, farmId, c)
    expect(id).toBeTruthy()
    expect(await db.feedItems.get(id!)).toMatchObject({ farmId, name: 'CO-4 grass', unit: 'kg', category: 'feed' })
    expect((await db.cropTypes.get(c.id))!.feedItemId).toBe(id)
    // A second planting finds the link and makes nothing.
    expect(await ensureFodderFeedItem(db, farmId, (await db.cropTypes.get(c.id))!)).toBe(id)
    expect(await db.feedItems.count()).toBe(1)
  })

  it('keeps a link the owner chose, and relinks by name when the item has gone', async () => {
    await db.feedItems.add({ id: 'grass', farmId, name: 'Green grass', unit: 'kg', category: 'feed' })
    const c = await crop('fodder')
    await db.cropTypes.update(c.id, { feedItemId: 'grass' })
    expect(await ensureFodderFeedItem(db, farmId, (await db.cropTypes.get(c.id))!)).toBe('grass')
    expect(await db.feedItems.count()).toBe(1)
    // The item is deleted: an item of the crop's own name is used before a new one is made.
    await db.feedItems.update('grass', { deletedAt: '2026-09-18T00:00:00Z' })
    await db.feedItems.add({ id: 'co4', farmId, name: 'co-4 grass', unit: 'kg', category: 'feed' })
    expect(await ensureFodderFeedItem(db, farmId, (await db.cropTypes.get(c.id))!)).toBe('co4')
    expect((await db.cropTypes.get(c.id))!.feedItemId).toBe('co4')
  })

  it('does nothing for a crop that is not fodder', async () => {
    const c = await crop('season', 'Maize')
    expect(await ensureFodderFeedItem(db, farmId, c)).toBeUndefined()
    expect(await db.feedItems.count()).toBe(0)
    expect((await db.cropTypes.get(c.id))!.feedItemId).toBeUndefined()
  })
})
