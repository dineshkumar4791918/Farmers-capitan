import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Empty, Field, Input, NumberInput, PageHead, RowBody, Select, Sheet } from '../components/ui'
import { db } from '../db/db'
import { deleteExpense, saveExpense } from '../db/expenses'
import type { Expense, ExpenseCategory } from '../db/types'
import { addDays } from '../calc/dates'
import { dateShort, money, toPaise } from '../lib/format'
import { useBusy } from '../hooks/useBusy'

const CATS: ExpenseCategory[] = ['labour', 'electricity', 'rent', 'water', 'other']

export default function Expenses({ s }: PageProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [cat, setCat] = useState<ExpenseCategory>('labour')
  const [amount, setAmount] = useState('')
  const [from, setFrom] = useState(addDays(s.today, -29))
  const [to, setTo] = useState(s.today)
  const [charge, setCharge] = useState('farm')
  const [notes, setNotes] = useState('')

  const chargeOptions = [
    { value: 'farm', label: t('expenses.wholeFarm') },
    ...s.pens.map((p) => ({ value: `pen:${p.id}`, label: `${t('common.pen')}: ${p.name}` })),
    ...s.batches
      .filter((b) => b.status === 'active')
      .map((b) => ({ value: `batch:${b.id}`, label: `${t('common.batch')}: ${b.name}` })),
    ...s.animals
      .filter((a) => a.status === 'active')
      .map((a) => ({ value: `animal:${a.id}`, label: `${t('common.animal')}: ${a.tagNo}` })),
  ]
  const label = (e: Expense) => {
    if (e.targetType === 'farm') return t('expenses.wholeFarm')
    if (e.targetType === 'pen') return s.pens.find((p) => p.id === e.targetId)?.name ?? '?'
    if (e.targetType === 'batch') return s.batches.find((b) => b.id === e.targetId)?.name ?? '?'
    return s.animals.find((a) => a.id === e.targetId)?.tagNo ?? '?'
  }
  const [busy, run] = useBusy()
  const save = () =>
    run(async () => {
      if (!(parseFloat(amount) > 0) || to < from) return
      const [tt, tid] = charge === 'farm' ? ['farm', undefined] : charge.split(':')
      const r = await saveExpense(db, {
        farmId: s.farm.id,
        targetType: tt as Expense['targetType'],
        targetId: tid,
        category: cat,
        amount: toPaise(amount),
        periodStart: from,
        periodEnd: to,
        notes: notes.trim() || undefined,
      })
      if (!r.ok) return
      setAmount('')
      setNotes('')
      setOpen(false)
    })
  const remove = async (id: string) => {
    if (confirm(t('common.confirm'))) await deleteExpense(db, id)
  }
  const rows = [...s.expenses].sort((a, b) => b.periodStart.localeCompare(a.periodStart))

  return (
    <div className="page stack">
      <PageHead
        title={t('expenses.title')}
        back
        right={
          <button className="btn" onClick={() => setOpen(true)}>
            {t('expenses.add')}
          </button>
        }
      />
      <p className="muted small" style={{ margin: 0 }}>
        {t('expenses.hint')}
      </p>
      {rows.length === 0 ? (
        <Empty text={t('expenses.empty')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {rows.map((e) => (
              <li key={e.id} className="clickable">
                <RowBody onClick={() => remove(e.id)}>
                  <div className="grow">
                    <div className="title">
                      {t(`expenses.${e.category}`)} · {label(e)}
                    </div>
                    <div className="meta">
                      {dateShort(e.periodStart)} – {dateShort(e.periodEnd)}
                      {e.notes ? ` · ${e.notes}` : ''}
                    </div>
                  </div>
                  <div className="amt">{money(e.amount)}</div>
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Sheet open={open} onClose={() => setOpen(false)} title={t('expenses.add')}>
        <div className="field-row">
          <Field label={t('expenses.category')}>
            <Select
              value={cat}
              onChange={(e) => setCat(e.target.value as ExpenseCategory)}
              options={CATS.map((c) => ({ value: c, label: t(`expenses.${c}`) }))}
            />
          </Field>
          <Field label={`${t('expenses.amount')} (${s.farm.currency})`}>
            <NumberInput value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
          </Field>
        </div>
        <div className="field-row">
          <Field label={t('expenses.from')}>
            <Input type="date" value={from} max={s.today} onChange={(e) => setFrom(e.target.value)} />
          </Field>
          <Field label={t('expenses.to')}>
            <Input type="date" value={to} max={s.today} onChange={(e) => setTo(e.target.value)} />
          </Field>
        </div>
        <Field label={t('expenses.chargeTo')}>
          <Select value={charge} onChange={(e) => setCharge(e.target.value)} options={chargeOptions} />
        </Field>
        <Field label={t('common.notes')}>
          <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        <div className="btn-row">
          <button className="btn" onClick={() => setOpen(false)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !(parseFloat(amount) > 0) || to < from} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>
    </div>
  )
}
