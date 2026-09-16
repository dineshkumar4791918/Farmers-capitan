import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { deleteFeedItem, feedItemInUse, findDuplicateFeedItem, rationComplete, saveFeedItem } from './feedItems'

let n = 0
const fresh = () => new FarmDB(`feedItems-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'

describe('saveFeedItem', () => {
  it('adds a plain item with the trimmed name; requires a name; refuses a name already in the farm (case-insensitive) unless it is the same item', async () => {
    const db = fresh()
    expect(await saveFeedItem(db, { farmId: FARM, name: ' ', unit: 'kg' })).toEqual({ ok: false, reason: 'required' })
    const a = await saveFeedItem(db, { farmId: FARM, name: ' Maize ', unit: 'kg' })
    if (!a.ok) throw new Error('setup')
    expect(await db.feedItems.get(a.id)).toEqual(expect.objectContaining({ farmId: FARM, name: 'Maize', unit: 'kg' }))
    expect(await saveFeedItem(db, { farmId: FARM, name: 'maize', unit: 'bundle' })).toEqual({
      ok: false,
      reason: 'duplicate',
    })
    expect(await saveFeedItem(db, { farmId: 'other', name: 'maize', unit: 'kg' })).toMatchObject({ ok: true })
    expect(await saveFeedItem(db, { farmId: FARM, name: 'MAIZE', unit: 'kg' }, { replaceId: a.id })).toEqual({
      ok: true,
      id: a.id,
    })
    expect(await db.feedItems.get(a.id)).toMatchObject({ name: 'MAIZE', farmId: FARM })
    await db.feedItems.update(a.id, { deletedAt: '2026-09-16T00:00:00Z' })
    expect(await saveFeedItem(db, { farmId: FARM, name: 'Maize', unit: 'kg' })).toMatchObject({ ok: true })
    expect(findDuplicateFeedItem([{ id: 'x', farmId: FARM, name: 'Hay' }] as never, 'hay ')?.id).toBe('x')
  })

  it('a ration needs an ingredient, a batch yield and a unit weight; an edit updates the recipe in place', async () => {
    const db = fresh()
    const maize = await saveFeedItem(db, { farmId: FARM, name: 'Maize', unit: 'kg' })
    if (!maize.ok) throw new Error('setup')
    const base = {
      farmId: FARM,
      name: 'Sprouted grain',
      unit: 'bucket' as const,
      kind: 'ration' as const,
      recipe: [{ feedItemId: maize.id, dryKg: 10 }],
      yieldWetKg: 25,
      unitWetKg: 5,
    }
    expect(rationComplete({ kind: undefined })).toBe(true)
    expect(await saveFeedItem(db, { ...base, recipe: [] })).toEqual({ ok: false, reason: 'required' })
    expect(await saveFeedItem(db, { ...base, yieldWetKg: undefined })).toEqual({ ok: false, reason: 'required' })
    expect(await saveFeedItem(db, { ...base, unitWetKg: 0 })).toEqual({ ok: false, reason: 'required' })
    const r = await saveFeedItem(db, base)
    if (!r.ok) throw new Error('setup')
    expect(await db.feedItems.get(r.id)).toMatchObject(base)
    expect(await saveFeedItem(db, { ...base, unit: 'kg', unitWetKg: 1, yieldWetKg: 30 }, { replaceId: r.id })).toEqual({
      ok: true,
      id: r.id,
    })
    expect(await db.feedItems.get(r.id)).toMatchObject({
      unit: 'kg',
      unitWetKg: 1,
      yieldWetKg: 30,
      recipe: base.recipe,
    })
    expect(await db.feedItems.count()).toBe(2)
  })

  it('two rapid saves create one row', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([
      saveFeedItem(db, { farmId: FARM, name: 'Hay', unit: 'bundle' }),
      saveFeedItem(db, { farmId: FARM, name: 'Hay', unit: 'bundle' }),
    ])
    expect(a).toEqual(b)
    expect(await db.feedItems.count()).toBe(1)
  })
})

describe('deleteFeedItem', () => {
  it('refuses an item used by a ration recipe, a feed log or a purchase; soft-deletes an unused one', async () => {
    const db = fresh()
    await db.feedItems.bulkAdd([
      { id: 'maize', farmId: FARM, name: 'Maize', unit: 'kg' },
      { id: 'hay', farmId: FARM, name: 'Hay', unit: 'bundle' },
      { id: 'salt', farmId: FARM, name: 'Salt', unit: 'kg' },
      { id: 'old', farmId: FARM, name: 'Old', unit: 'kg' },
      {
        id: 'ration',
        farmId: FARM,
        name: 'Sprouted',
        unit: 'bucket',
        kind: 'ration',
        recipe: [{ feedItemId: 'maize', dryKg: 10 }],
        yieldWetKg: 25,
        unitWetKg: 5,
      },
      {
        id: 'gone',
        farmId: FARM,
        name: 'Gone ration',
        unit: 'bucket',
        kind: 'ration',
        recipe: [{ feedItemId: 'old', dryKg: 1 }],
        yieldWetKg: 2,
        unitWetKg: 1,
        deletedAt: '2026-09-16T00:00:00Z',
      },
    ])
    await db.feedLogs.add({
      id: 'l1',
      farmId: FARM,
      date: '2026-09-16',
      session: 'morning',
      feedItemId: 'hay',
      qty: 2,
      targetType: 'pen',
      targetId: 'p1',
    })
    await db.feedPurchases.add({
      id: 'pu1',
      farmId: FARM,
      feedItemId: 'salt',
      date: '2026-09-16',
      qty: 5,
      totalCost: 10000,
    })
    expect(await feedItemInUse(db, 'maize')).toBe(true)
    expect(await deleteFeedItem(db, 'maize')).toEqual({ ok: false, reason: 'in_use' })
    expect(await deleteFeedItem(db, 'hay')).toEqual({ ok: false, reason: 'in_use' })
    expect(await deleteFeedItem(db, 'salt')).toEqual({ ok: false, reason: 'in_use' })
    expect(await deleteFeedItem(db, 'old')).toEqual({ ok: true }) // only a deleted ration used it
    expect(await deleteFeedItem(db, 'ration')).toEqual({ ok: true })
    expect((await db.feedItems.get('ration'))!.deletedAt).toBeTruthy()
    expect(await deleteFeedItem(db, 'maize')).toEqual({ ok: true }) // the ration that used it is gone now
    expect(await deleteFeedItem(db, 'maize')).toEqual({ ok: false, reason: 'missing' })
  })
})
