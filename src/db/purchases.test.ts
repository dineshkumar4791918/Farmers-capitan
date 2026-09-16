import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { deleteFeedPurchase, saveFeedPurchase } from './purchases'

let n = 0
const fresh = () => new FarmDB(`purchases-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const input = { farmId: FARM, feedItemId: 'maize', date: '2026-09-16', qty: 50, totalCost: 120000 }

describe('saveFeedPurchase', () => {
  it('records a purchase; requires a feed item, a date and a positive quantity; corrects one with replaceId', async () => {
    const db = fresh()
    expect(await saveFeedPurchase(db, { ...input, qty: 0 })).toEqual({ ok: false, reason: 'required' })
    expect(await saveFeedPurchase(db, { ...input, qty: NaN })).toEqual({ ok: false, reason: 'required' })
    expect(await saveFeedPurchase(db, { ...input, date: '' })).toEqual({ ok: false, reason: 'required' })
    expect(await saveFeedPurchase(db, { ...input, feedItemId: '' })).toEqual({ ok: false, reason: 'required' })
    const r = await saveFeedPurchase(db, input)
    if (!r.ok) throw new Error('setup')
    expect(await db.feedPurchases.get(r.id)).toMatchObject(input)
    expect(await saveFeedPurchase(db, { ...input, qty: 40, totalCost: 100000 }, { replaceId: r.id })).toEqual({
      ok: true,
      id: r.id,
    })
    expect(await db.feedPurchases.toArray()).toMatchObject([{ id: r.id, qty: 40, totalCost: 100000 }])
  })

  it('two rapid saves create one row; deleteFeedPurchase soft-deletes once', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([saveFeedPurchase(db, input), saveFeedPurchase(db, input)])
    expect(a).toEqual(b)
    expect(await db.feedPurchases.count()).toBe(1)
    if (!a.ok) return
    expect(await deleteFeedPurchase(db, a.id)).toEqual({ ok: true })
    expect((await db.feedPurchases.get(a.id))!.deletedAt).toBeTruthy()
    expect(await deleteFeedPurchase(db, a.id)).toEqual({ ok: false, reason: 'missing' })
  })
})
