import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import {
  findDuplicateOutput,
  findDuplicateWeight,
  saveHealthLog,
  saveOutputLog,
  savePenMove,
  saveWeightLog,
} from '../db/logs'
import type { Snapshot } from '../calc/snapshot'
import {
  HEALTH_TYPES,
  type HealthLog,
  type OutputLog,
  type OutputType,
  type OutputUnit,
  type Disposition,
  type PenMove,
  type TargetType,
  type WeightLog,
} from '../db/types'
import { addDays } from '../calc/dates'
import { dateShort, fromPaise, num } from '../lib/format'
import { Field, Input, NumberInput, Select, Sheet } from './ui'
import { toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { OwnerOnly } from './OwnerOnly'

interface TargetRef {
  type: 'animal' | 'batch'
  id: string
}

/**
 * The buttons at the foot of every log form: Delete (when the entry may be deleted), Cancel and
 * Save. Save is disabled while the write runs (double-tap guard) and `note` explains a missing
 * Delete to a worker.
 */
export function SheetActions({
  busy,
  disabled,
  onCancel,
  onSave,
  onDelete,
  note,
  extra,
  saveLabel,
  danger,
}: {
  busy: boolean
  disabled?: boolean
  onCancel: () => void
  onSave: () => void
  onDelete?: () => void
  note?: string
  extra?: ReactNode
  saveLabel?: string
  danger?: boolean
}) {
  const { t } = useTranslation()
  return (
    <>
      {note && (
        <p className="hint" style={{ marginTop: 0, marginBottom: 10 }}>
          {note}
        </p>
      )}
      <div className="btn-row">
        {onDelete && (
          <button className="btn danger" disabled={busy} onClick={onDelete}>
            {t('common.delete')}
          </button>
        )}
        <button className="btn" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy || disabled} onClick={onSave}>
          {saveLabel ?? t('common.save')}
        </button>
        {extra}
      </div>
    </>
  )
}

/** Inline "already logged" prompt shown instead of the Save row: replace the existing entry or add another. */
export function DuplicatePrompt({
  text,
  busy,
  onReplace,
  onAdd,
}: {
  text: string
  busy: boolean
  onReplace: () => void
  onAdd: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="banner warn col" role="alert">
      <span>{text}</span>
      <div className="btn-row">
        <button className="btn" disabled={busy} onClick={onAdd}>
          {t('logs.addAnyway')}
        </button>
        <button className="btn primary" disabled={busy} onClick={onReplace}>
          {t('logs.replace')}
        </button>
      </div>
    </div>
  )
}

export function WeightSheet({
  s,
  target,
  open,
  onClose,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  target: TargetRef
  open: boolean
  onClose: () => void
  existing?: WeightLog
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [kg, setKg] = useState(existing ? String(existing.weightKg) : '')
  const [method, setMethod] = useState<'scale' | 'estimate'>(existing?.method ?? 'scale')
  const [sample, setSample] = useState(existing?.sampleSize ? String(existing.sampleSize) : '')
  const [dup, setDup] = useState<WeightLog | null>(null)
  const [busy, run] = useBusy()
  const w = parseFloat(kg)
  const write = (replaceId?: string) =>
    run(async () => {
      if (!(w > 0)) return
      await saveWeightLog(
        db,
        {
          farmId: s.farm.id,
          date,
          targetType: target.type,
          targetId: target.id,
          weightKg: w,
          method,
          sampleSize: target.type === 'batch' && sample ? parseInt(sample, 10) : undefined,
        },
        { replaceId },
      )
      toast(t(existing ? 'logs.updated' : 'log.saved'))
      setKg('')
      onClose()
    })
  const save = () => {
    if (!(w > 0)) return
    if (existing) return write(existing.id)
    const found = findDuplicateWeight(s.weightLogs, { targetType: target.type, targetId: target.id, date })
    if (found) {
      setDup(found)
      return
    }
    return write()
  }
  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('detail.logWeight')}>
      <div className="field-row">
        <Field label={t('common.date')}>
          <Input
            type="date"
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              setDup(null)
            }}
          />
        </Field>
        <Field label={target.type === 'batch' ? t('detail.avgWeight') + ' (kg)' : t('log.weight') + ' (kg)'}>
          <NumberInput
            value={kg}
            onChange={(e) => {
              setKg(e.target.value)
              setDup(null)
            }}
            autoFocus
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('log.method')}>
          <Select
            value={method}
            onChange={(e) => setMethod(e.target.value as 'scale' | 'estimate')}
            options={[
              { value: 'scale', label: t('log.scale') },
              { value: 'estimate', label: t('log.estimate') },
            ]}
          />
        </Field>
        {target.type === 'batch' && (
          <Field label={t('log.sampleSize')}>
            <NumberInput value={sample} onChange={(e) => setSample(e.target.value)} />
          </Field>
        )}
      </div>
      {dup ? (
        <DuplicatePrompt
          text={t('logs.duplicateWeight', { what: `${num(dup.weightKg)} kg` })}
          busy={busy}
          onReplace={() => write(dup.id)}
          onAdd={() => write()}
        />
      ) : (
        <SheetActions
          busy={busy}
          disabled={!(w > 0)}
          onCancel={onClose}
          onSave={save}
          onDelete={onDelete}
          note={note}
        />
      )}
    </Sheet>
  )
}

const OUTPUT_DEFAULT_UNIT: Record<OutputType, OutputUnit> = {
  milk: 'litre',
  eggs: 'count',
  manure: 'kg',
  other: 'count',
}

export function OutputSheet({
  s,
  target,
  open,
  onClose,
  onSaved,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  target: TargetRef
  open: boolean
  onClose: () => void
  onSaved?: () => void
  existing?: OutputLog
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const isBatch = target.type === 'batch'
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [type, setType] = useState<OutputType>(existing?.type ?? (isBatch ? 'eggs' : 'milk'))
  const [session, setSession] = useState<'morning' | 'evening'>(
    existing?.session ?? (new Date().getHours() < 12 ? 'morning' : 'evening'),
  )
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [price, setPrice] = useState(fromPaise(existing?.pricePerUnit))
  const [disp, setDisp] = useState<Disposition>(existing?.disposition ?? 'sold')
  const [dup, setDup] = useState<OutputLog | null>(null)
  const [busy, run] = useBusy()
  const unit = OUTPUT_DEFAULT_UNIT[type]
  const q = parseFloat(qty)
  const write = (replaceId?: string) =>
    run(async () => {
      if (!(q > 0)) return
      await saveOutputLog(
        db,
        {
          farmId: s.farm.id,
          date,
          session: type === 'milk' ? session : undefined,
          targetType: target.type,
          targetId: target.id,
          type,
          qty: q,
          unit,
          pricePerUnit: price ? toPaise(price) : undefined,
          disposition: disp,
        },
        { replaceId },
      )
      toast(t(existing ? 'logs.updated' : 'log.saved'))
      setQty('')
      onSaved?.()
      onClose()
    })
  const save = () => {
    if (!(q > 0)) return
    if (existing) return write(existing.id)
    const found = findDuplicateOutput(s.outputLogs, {
      targetType: target.type,
      targetId: target.id,
      date,
      type,
      session: type === 'milk' ? session : undefined,
    })
    if (found) {
      setDup(found)
      return
    }
    return write()
  }
  const clearDup = () => setDup(null)
  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('log.output')}>
      <div className="field-row">
        <Field label={t('common.date')}>
          <Input
            type="date"
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              clearDup()
            }}
          />
        </Field>
        <Field label={t('log.outputType')}>
          <Select
            value={type}
            onChange={(e) => {
              setType(e.target.value as OutputType)
              clearDup()
            }}
            options={(['milk', 'eggs', 'manure', 'other'] as OutputType[]).map((o) => ({
              value: o,
              label: t(`log.${o}`),
            }))}
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label={`${t('log.outputQty')} (${t(`units.${unit}`)})`}>
          <NumberInput
            value={qty}
            onChange={(e) => {
              setQty(e.target.value)
              clearDup()
            }}
            autoFocus
          />
        </Field>
        {type === 'milk' ? (
          <Field label={t('log.session')}>
            <Select
              value={session}
              onChange={(e) => {
                setSession(e.target.value as 'morning' | 'evening')
                clearDup()
              }}
              options={[
                { value: 'morning', label: t('session.morning') },
                { value: 'evening', label: t('session.evening') },
              ]}
            />
          </Field>
        ) : (
          <div />
        )}
      </div>
      <div className="field-row">
        <Field label={t('log.disposition')}>
          <Select
            value={disp}
            onChange={(e) => setDisp(e.target.value as Disposition)}
            options={[
              { value: 'sold', label: t('log.sold') },
              { value: 'home', label: t('log.home') },
              { value: 'fed_back', label: t('log.fedBack') },
            ]}
          />
        </Field>
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('log.pricePerUnit')} (${s.farm.currency})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} disabled={disp !== 'sold'} />
          </Field>
        </OwnerOnly>
      </div>
      {dup ? (
        <DuplicatePrompt
          text={t('logs.duplicateOutput', {
            what: `${t(`log.${dup.type}`)} ${num(dup.qty)} ${t(`units.${dup.unit}`)}`,
          })}
          busy={busy}
          onReplace={() => write(dup.id)}
          onAdd={() => write()}
        />
      ) : (
        <SheetActions
          busy={busy}
          disabled={!(q > 0)}
          onCancel={onClose}
          onSave={save}
          onDelete={onDelete}
          note={note}
        />
      )}
    </Sheet>
  )
}

export function MovePenSheet({
  s,
  target,
  current,
  open,
  onClose,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  target: TargetRef
  current?: string
  open: boolean
  onClose: () => void
  existing?: PenMove
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const from = existing ? existing.fromPenId : current
  const [penId, setPenId] = useState(existing ? (existing.penId ?? '') : (current ?? ''))
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [busy, run] = useBusy()
  const save = () =>
    run(async () => {
      const v = penId || undefined
      if (!existing && v === current) {
        onClose()
        return
      }
      await savePenMove(
        db,
        { farmId: s.farm.id, targetType: target.type, targetId: target.id, date, fromPenId: from, penId: v },
        s.penMoves,
        { replaceId: existing?.id },
      )
      if (existing) toast(t('logs.updated'))
      onClose()
    })
  const curName = s.pens.find((p) => p.id === from)?.name ?? t('common.none')
  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('detail.movePen')}>
      <div className="field-row">
        <Field label={`${t('penMove.to')} (${t('penMove.from')}: ${curName})`}>
          <Select
            value={penId}
            onChange={(e) => setPenId(e.target.value)}
            options={[{ value: '', label: t('common.none') }, ...s.pens.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </Field>
        <Field label={t('penMove.date')}>
          <Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <SheetActions busy={busy} onCancel={onClose} onSave={save} onDelete={onDelete} note={note} />
    </Sheet>
  )
}

const REPEAT_OPTIONS = [0, 7, 14, 21, 30, 60, 90, 180, 365]

function repeatDaysOf(log: HealthLog): number {
  if (!log.nextDueDate) return 0
  return Math.max(0, Math.round((new Date(log.nextDueDate).getTime() - new Date(log.date).getTime()) / 86400000))
}

export function HealthSheet({
  s,
  target,
  open,
  onClose,
  prefill,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  target: { type: TargetType; id: string }
  open: boolean
  onClose: () => void
  prefill?: { type: HealthLog['type']; name: string; repeatDays?: number }
  existing?: HealthLog
  onDelete?: () => void
  note?: string
}) {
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
      onClose()
    })
  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('health.log')}>
      <div className="field-row">
        <Field label={t('health.type')}>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as HealthLog['type'])}
            options={HEALTH_TYPES.map((x) => ({ value: x, label: t(`health.${x}`) }))}
          />
        </Field>
        <Field label={t('common.date')}>
          <Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <Field label={t('health.name')}>
        <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="PPR, Albendazole…" />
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
      <SheetActions
        busy={busy}
        disabled={!name.trim()}
        onCancel={onClose}
        onSave={save}
        onDelete={onDelete}
        note={note}
      />
    </Sheet>
  )
}
