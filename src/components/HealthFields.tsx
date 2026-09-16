import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { addDays } from '../calc/dates'
import type { Snapshot } from '../calc/snapshot'
import { db } from '../db/db'
import { saveHealthLog } from '../db/logs'
import { HEALTH_TYPES, type HealthLog, type TargetType } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { dateShort, fromPaise, toPaise } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'
import { DateField, Field, Input, NumberInput, Select } from './ui'

/** What Home's "Done", a Health plan "Log" and the Log screen's Health tab carry into the form. */
export interface HealthPrefill {
  type: HealthLog['type']
  name: string
  repeatDays?: number
}

/**
 * Where an entry point sends the farmer to log a treatment: the full-screen page (item 12).
 * It lives here, not in the page, so an entry point can link without pulling the page's chunk
 * into the cold open. The prefill travels as router state: `nav(healthLogPath(target),
 * { state: { prefill } })`.
 */
export function healthLogPath(target: { type: TargetType; id: string }): string {
  return `/health/${target.type}/${target.id}`
}

const REPEAT_OPTIONS = [0, 7, 14, 21, 30, 60, 90, 180, 365]

export function repeatDaysOf(log: HealthLog): number {
  if (!log.nextDueDate) return 0
  return Math.max(0, Math.round((new Date(log.nextDueDate).getTime() - new Date(log.date).getTime()) / 86400000))
}

/**
 * The six fields of a health entry (type, date, medicine, cost, repeat, notes) and the write
 * behind them, shared by the full-screen page (`/health/:targetType/:targetId`, which is what
 * every entry point opens: item 12 makes a form of more than four fields a page) and by the
 * correction sheet the Log editor opens on an entry that already exists.
 */
export function useHealthLogForm({
  s,
  target,
  prefill,
  existing,
  onSaved,
}: {
  s: Snapshot
  target: { type: TargetType; id: string }
  prefill?: HealthPrefill
  existing?: HealthLog
  onSaved: () => void
}): { fields: ReactNode; save: () => void; busy: boolean; canSave: boolean } {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [type, setType] = useState<HealthLog['type']>(existing?.type ?? prefill?.type ?? 'deworm')
  const [name, setName] = useState(existing?.name ?? prefill?.name ?? '')
  const [cost, setCost] = useState(existing?.cost ? fromPaise(existing.cost) : '')
  const [repeat, setRepeat] = useState<number>(existing ? repeatDaysOf(existing) : (prefill?.repeatDays ?? 0))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [busy, run] = useBusy()
  const nextDue = repeat > 0 ? addDays(date, repeat) : undefined

  const save = () =>
    run(async () => {
      if (!name.trim()) return
      await saveHealthLog(
        db,
        {
          farmId: s.farm.id,
          date,
          targetType: target.type,
          targetId: target.id,
          type,
          name: name.trim(),
          cost: toPaise(cost || 0),
          nextDueDate: nextDue,
          notes: notes.trim() || undefined,
        },
        { replaceId: existing?.id },
      )
      toast(t(existing ? 'logs.updated' : 'log.saved'))
      onSaved()
    })

  const fields = (
    <>
      <div className="field-row">
        <Field label={t('health.type')}>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as HealthLog['type'])}
            options={HEALTH_TYPES.map((x) => ({ value: x, label: t(`health.${x}`) }))}
          />
        </Field>
        <Field label={t('common.date')}>
          <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label={t('health.name')}>
        <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder={t('health.nameEg')} />
      </Field>
      <div className="field-row">
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('health.cost')} (${s.farm.currency})`}>
            <NumberInput value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
        </OwnerOnly>
        <Field
          label={t('health.repeatIn')}
          hint={nextDue ? `${t('health.nextDue')}: ${dateShort(nextDue)}` : undefined}
        >
          <Select
            value={String(repeat)}
            onChange={(e) => setRepeat(parseInt(e.target.value, 10))}
            options={(REPEAT_OPTIONS.includes(repeat)
              ? REPEAT_OPTIONS
              : [...REPEAT_OPTIONS, repeat].sort((a, b) => a - b)
            ).map((d) => ({ value: String(d), label: d === 0 ? t('health.none') : `${d} ${t('health.days')}` }))}
          />
        </Field>
      </div>
      <Field label={t('common.notes')}>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
    </>
  )
  return { fields, save, busy, canSave: !!name.trim() }
}
