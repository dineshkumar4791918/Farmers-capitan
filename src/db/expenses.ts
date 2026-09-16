// The write path of the expenses table (backlog item 11). Rules: an expense needs a positive
// amount and a period whose end is not before its start; a target other than the whole farm
// needs a target id. The table is whole-table money: a worker's phone never holds it.

import type { FarmDB } from './db'
import { newId } from './db'
import { omit } from '../lib/omit'
import type { Expense } from './types'
import {
  keyOf,
  markDeleted,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

export type ExpenseInput = Input<Expense>
export type ExpenseSaveReason = 'required' | 'period'

/** Record an expense, or correct one when `replaceId` is given. Notes are trimmed; empty notes are dropped. */
export function saveExpense(
  db: FarmDB,
  input: ExpenseInput,
  opts: SaveOptions = {},
): Promise<SaveResult<ExpenseSaveReason>> {
  return singleFlight(
    keyOf('expense', opts.replaceId, [
      input.targetType,
      input.targetId,
      input.category,
      input.amount,
      input.periodStart,
      input.periodEnd,
    ]),
    async () => {
      if (!(input.amount > 0) || !input.periodStart || !input.periodEnd) return { ok: false, reason: 'required' }
      if (input.targetType !== 'farm' && !input.targetId) return { ok: false, reason: 'required' }
      if (input.periodEnd < input.periodStart) return { ok: false, reason: 'period' }
      const row = {
        ...input,
        targetId: input.targetType === 'farm' ? undefined : input.targetId,
        notes: input.notes?.trim() || undefined,
      }
      if (opts.replaceId) {
        const changes = omit(row, 'farmId')
        await db.expenses.update(opts.replaceId, changes)
        return { ok: true, id: opts.replaceId }
      }
      const id = newId()
      await db.expenses.add({ id, ...row })
      return { ok: true, id }
    },
  )
}

/** Soft-deletes the expense. */
export function deleteExpense(db: FarmDB, id: string): Promise<DeleteResult<never>> {
  return singleFlight(keyOf('expense-delete', id, []), async () => {
    const row = await db.expenses.get(id)
    if (!row || row.deletedAt) return { ok: false, reason: 'missing' }
    await markDeleted(db, 'expenses', id)
    return { ok: true }
  })
}
