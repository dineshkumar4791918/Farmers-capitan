import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { closeBatch, deleteBatch, reopenBatch, saveBatch, type BatchInput } from './batches'

let n = 0
const fresh = () => new FarmDB(`batches-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const input = (extra: Partial<BatchInput> = {}): BatchInput => ({
  farmId: FARM,
  name: 'Broiler lot 1',
  species: 'chicken',
  entryDate: '2026-09-01',
  initialCount: 100,
  purchasePrice: 400000,
  ...extra,
})

describe('saveBatch', () => {
  it('adds an active batch with the name and notes trimmed; requires name, a positive count and an entry date', async () => {
    const db = fresh()
    const r = await saveBatch(db, input({ name: ' Lot 1 ', notes: ' ', penId: '' }))
    expect(r.ok).toBe(true)
    if (!r.ok) return
    const row = (await db.batches.get(r.id))!
    expect(row).toMatchObject({ name: 'Lot 1', status: 'active', initialCount: 100 })
    expect(row.notes).toBeUndefined()
    expect(row.penId).toBeUndefined()
    expect(row.closedDate).toBeUndefined()
    expect(await saveBatch(db, input({ name: '  ' }))).toEqual({ ok: false, reason: 'required' })
    expect(await saveBatch(db, input({ initialCount: 0 }))).toEqual({ ok: false, reason: 'required' })
    expect(await saveBatch(db, input({ initialCount: NaN }))).toEqual({ ok: false, reason: 'required' })
    expect(await saveBatch(db, input({ entryDate: '' }))).toEqual({ ok: false, reason: 'required' })
    expect(await db.batches.count()).toBe(1)
  })

  it('closed batch immutability: the form cannot change status or closed date; closeBatch and reopenBatch are the only transitions', async () => {
    const db = fresh()
    const r = await saveBatch(db, input())
    if (!r.ok) throw new Error('setup')
    expect(await reopenBatch(db, r.id)).toEqual({ ok: false, reason: 'active' })
    expect(await closeBatch(db, r.id, '2026-09-16')).toEqual({ ok: true, id: r.id })
    expect(await db.batches.get(r.id)).toMatchObject({ status: 'closed', closedDate: '2026-09-16' })
    expect(await closeBatch(db, r.id, '2026-09-17')).toEqual({ ok: false, reason: 'closed' })
    // An edit of a closed batch keeps it closed on the same date, whatever the form sends.
    expect(
      await saveBatch(db, { ...input({ name: 'Renamed' }), status: 'active', closedDate: undefined } as BatchInput, {
        replaceId: r.id,
      }),
    ).toEqual({ ok: true, id: r.id })
    expect(await db.batches.get(r.id)).toMatchObject({ name: 'Renamed', status: 'closed', closedDate: '2026-09-16' })
    expect(await reopenBatch(db, r.id)).toEqual({ ok: true, id: r.id })
    const reopened = (await db.batches.get(r.id))!
    expect(reopened.status).toBe('active')
    expect(reopened.closedDate).toBeUndefined()
    expect(await closeBatch(db, 'nope', '2026-09-16')).toEqual({ ok: false, reason: 'missing' })
  })

  it('two rapid saves create one row; deleteBatch soft-deletes once', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([saveBatch(db, input()), saveBatch(db, input())])
    expect(a).toEqual(b)
    expect(await db.batches.count()).toBe(1)
    if (!a.ok) return
    expect(await deleteBatch(db, a.id)).toEqual({ ok: true })
    expect(await deleteBatch(db, a.id)).toEqual({ ok: false, reason: 'missing' })
  })
})
