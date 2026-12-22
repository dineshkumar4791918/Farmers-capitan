import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { addDays } from '../calc/dates'
import { db } from '../db/db'
import { deleteExpense, saveExpense } from '../db/expenses'
import { isCropLot, type Expense, type ExpenseCategory } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { fromPaise, toPaise } from '../lib/format'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { isPlot } from '../calc/plots'

export const CATS: ExpenseCategory[] = ['labour', 'electricity', 'rent', 'water', 'other']

/**
 * Add or correct a shared or charged expense (item 12: six fields — category, amount, from, to,
 * charge-to and notes — so a page with a sticky Save bar, not a sheet). The refusals from
 * db/expenses.ts map to the existing messages: 'required' to Required, 'period' to the
 * end-before-start line under the To field.
 */
export default function ExpenseForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id } = useParams()
  const existing = id ? s.expenses.find((e) => e.id === id) : undefined
  const [cat, setCat] = useState<ExpenseCategory>(existing?.category ?? 'labour')
  const [amount, setAmount] = useState(existing ? fromPaise(existing.amount) : '')
  const [from, setFrom] = useState(existing?.periodStart ?? addDays(s.today, -29))
  const [to, setTo] = useState(existing?.periodEnd ?? s.today)
  const [charge, setCharge] = useState(
    existing && existing.targetType !== 'farm' ? `${existing.targetType}:${existing.targetId}` : 'farm',
  )
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()
  const close = () => nav('/more/expenses')

  const chargeOptions = [
    { value: 'farm', label: t('expenses.wholeFarm') },
    ...s.pens.map((p) => ({
      value: `pen:${p.id}`,
      label: `${isPlot(p) ? t('pens.plot') : t('common.pen')}: ${p.name}`,
    })),
    // A crop lot is a batch underneath, but the farmer charging ploughing to their groundnut
    // should read "Crop", not "Batch" (item 15).
    ...s.batches
      .filter((b) => b.status === 'active')
      .map((b) => ({
        value: `batch:${b.id}`,
        label: `${isCropLot(b) ? t('crops.cropType') : t('common.batch')}: ${b.name}`,
      })),
    ...s.animals
      .filter((a) => a.status === 'active')
      .map((a) => ({ value: `animal:${a.id}`, label: `${t('common.animal')}: ${a.tagNo}` })),
  ]
  const valid = parseFloat(amount) > 0 && to >= from

  const save = () =>
    run(async () => {
      if (!valid) return
      const [tt, tid] = charge === 'farm' ? ['farm', undefined] : charge.split(':')
      const r = await saveExpense(
        db,
        {
          farmId: s.farm.id,
          targetType: tt as Expense['targetType'],
          targetId: tid,
          category: cat,
          amount: toPaise(amount),
          periodStart: from,
          periodEnd: to,
          notes: notes.trim() || undefined,
        },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(r.reason === 'period' ? t('expenses.badPeriod') : t('common.required'))
        return
      }
      toast(t('log.saved'))
      close()
    })
  const remove = () =>
    run(async () => {
      if (!existing || !confirm(t('common.confirm'))) return
      await deleteExpense(db, existing.id)
      toast(t('log.saved'))
      close()
    })

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('expenses.edit') : t('expenses.add')} back />
      <div className="field-row">
        <Field label={t('expenses.category')}>
          <Select
            value={cat}
            onChange={(e) => setCat(e.target.value as ExpenseCategory)}
            options={CATS.map((c) => ({ value: c, label: t(`expenses.${c}`) }))}
          />
        </Field>
        <Field label={`${t('expenses.amount')} (${s.farm.currency})`} error={err}>
          <NumberInput
            value={amount}
            onChange={(e) => {
              setErr(undefined)
              setAmount(e.target.value)
            }}
            autoFocus
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('expenses.from')}>
          <DateField value={from} max={s.today} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label={t('expenses.to')} error={to < from ? t('expenses.badPeriod') : undefined}>
          <DateField value={to} max={s.today} onChange={(e) => setTo(e.target.value)} />
        </Field>
      </div>
      <Field label={t('expenses.chargeTo')}>
        <Select value={charge} onChange={(e) => setCharge(e.target.value)} options={chargeOptions} />
      </Field>
      <Field label={t('common.notes')}>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      {existing && (
        <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
          {t('expenses.delete')}
        </button>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={busy || !valid} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
