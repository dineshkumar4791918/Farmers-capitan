import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { deleteExpense, saveExpense, type ExpenseInput } from './expenses'

let n = 0
const fresh = () => new FarmDB(`expenses-test-${Date.now()}-${++n}`)
const FARM = 'farm-1'
const input: ExpenseInput = {
  farmId: FARM,
  targetType: 'farm',
  category: 'labour',
  amount: 500000,
  periodStart: '2026-08-18',
  periodEnd: '2026-09-16',
}

describe('saveExpense', () => {
  it('records a shared expense with trimmed notes; a direct one needs a target id; a farm one never keeps a target id', async () => {
    const db = fresh()
    const r = await saveExpense(db, { ...input, notes: ' August wages ', targetId: 'stale' })
    if (!r.ok) throw new Error('setup')
    const row = (await db.expenses.get(r.id))!
    expect(row).toMatchObject({ targetType: 'farm', category: 'labour', amount: 500000, notes: 'August wages' })
    expect(row.targetId).toBeUndefined()
    expect(await saveExpense(db, { ...input, targetType: 'pen' })).toEqual({ ok: false, reason: 'required' })
    const pen = await saveExpense(db, { ...input, targetType: 'pen', targetId: 'p1', notes: '' })
    if (!pen.ok) throw new Error('setup')
    const penRow = (await db.expenses.get(pen.id))!
    expect(penRow).toMatchObject({ targetType: 'pen', targetId: 'p1' })
    expect(penRow.notes).toBeUndefined()
  })

  it('requires a positive amount and both dates; refuses a period that ends before it starts; corrects with replaceId', async () => {
    const db = fresh()
    expect(await saveExpense(db, { ...input, amount: 0 })).toEqual({ ok: false, reason: 'required' })
    expect(await saveExpense(db, { ...input, amount: NaN })).toEqual({ ok: false, reason: 'required' })
    expect(await saveExpense(db, { ...input, periodEnd: '' })).toEqual({ ok: false, reason: 'required' })
    expect(await saveExpense(db, { ...input, periodStart: '2026-09-17' })).toEqual({ ok: false, reason: 'period' })
    const r = await saveExpense(db, input)
    if (!r.ok) throw new Error('setup')
    expect(await saveExpense(db, { ...input, amount: 1 }, { replaceId: r.id })).toEqual({ ok: true, id: r.id })
    expect(await db.expenses.toArray()).toMatchObject([{ id: r.id, amount: 1 }])
  })

  it('two rapid saves create one row; deleteExpense soft-deletes once', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([saveExpense(db, input), saveExpense(db, input)])
    expect(a).toEqual(b)
    expect(await db.expenses.count()).toBe(1)
    if (!a.ok) return
    expect(await deleteExpense(db, a.id)).toEqual({ ok: true })
    expect((await db.expenses.get(a.id))!.deletedAt).toBeTruthy()
    expect(await deleteExpense(db, a.id)).toEqual({ ok: false, reason: 'missing' })
  })
})
