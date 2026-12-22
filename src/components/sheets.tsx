import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { db } from '../db/db'
import { findDuplicateOutput, findDuplicateWeight, saveOutputLog, savePenMove, saveWeightLog } from '../db/logs'
import type { Snapshot } from '../calc/snapshot'
import {
  type HealthLog,
  type OutputLog,
  type OutputType,
  type OutputUnit,
  type Disposition,
  type PenMove,
  type TargetType,
  type WeightLog,
} from '../db/types'
import { fromPaise, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { Glyph } from './glyphs'
import { ChoiceField, DateField, Field, NumberInput, Select, Sheet } from './ui'
import { useHealthLogForm, type HealthPrefill } from './HealthFields'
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
            <Glyph name="trash" /> {t('common.delete')}
          </button>
        )}
        <button className="btn" disabled={busy} onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button
          className={'btn ' + (danger ? 'danger' : 'primary')}
          data-enter={danger ? undefined : true}
          disabled={busy || disabled}
          onClick={onSave}
        >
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
          <DateField
            value={date}
            max={s.today}
            onChange={(e) => {
              setDate(e.target.value)
              setDup(null)
            }}
          />
        </Field>
        <Field label={`${target.type === 'batch' ? t('detail.avgWeight') : t('log.weight')} (${t('units.kg')})`}>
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
      {/* Half a row only when the sample size shares it: on an animal the right half was empty
          and "Weighing scale" still had to truncate. */}
      <div className={target.type === 'batch' ? 'field-row' : undefined}>
        <ChoiceField
          label={t('log.method')}
          value={method}
          onChange={setMethod}
          options={[
            { value: 'scale', label: t('log.scale') },
            { value: 'estimate', label: t('log.estimate') },
          ]}
        />
        {target.type === 'batch' && (
          <Field label={t('log.sampleSize')}>
            <NumberInput value={sample} onChange={(e) => setSample(e.target.value)} />
          </Field>
        )}
      </div>
      {dup ? (
        <DuplicatePrompt
          text={t('logs.duplicateWeight', { what: `${num(dup.weightKg)} ${t('units.kg')}` })}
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
  harvest: 'kg', // a harvest carries its crop type's unit; the HarvestSheet passes it in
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
  // Kept to make a product from (item 22). Nothing is made from 'other', and an entry already kept
  // still says so after the farm stops making products.
  const forProducts = (!!s.farm.makesProducts && type !== 'other') || existing?.disposition === 'stored'
  const disposition: Disposition = disp === 'stored' && !forProducts ? 'sold' : disp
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
          disposition,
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
          <DateField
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
        <Field label={`${t('log.outputQty')} (${unitLabel(t, unit)})`}>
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
            value={disposition}
            onChange={(e) => setDisp(e.target.value as Disposition)}
            options={[
              { value: 'sold', label: t('log.sold') },
              { value: 'home', label: t('log.home') },
              { value: 'fed_back', label: t('log.fedBack') },
              ...(forProducts ? [{ value: 'stored', label: t('products.forProducts') }] : []),
            ]}
          />
        </Field>
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('log.pricePerUnit')} (${s.farm.currency})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} disabled={disposition !== 'sold'} />
          </Field>
        </OwnerOnly>
      </div>
      {dup ? (
        <DuplicatePrompt
          text={t('logs.duplicateOutput', {
            what: `${t(`log.${dup.type}`)} ${num(dup.qty)} ${unitLabel(t, dup.unit)}`,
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
          <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <SheetActions busy={busy} onCancel={onClose} onSave={save} onDelete={onDelete} note={note} />
    </Sheet>
  )
}

/**
 * Correcting a health entry that already exists, opened from the Log editor on a timeline row.
 * A *new* entry is a full-screen page (`/health/:targetType/:targetId`, item 12: six fields);
 * this stays a sheet because it is a correction opened on top of the list being read, and it
 * shares every field and the write itself with that page (HealthFields.tsx).
 */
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
  prefill?: HealthPrefill
  existing?: HealthLog
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const { fields, save, busy, canSave } = useHealthLogForm({ s, target, prefill, existing, onSaved: onClose })
  return (
    <Sheet open={open} onClose={onClose} title={existing ? t('logs.editTitle') : t('health.log')}>
      {fields}
      <SheetActions busy={busy} disabled={!canSave} onCancel={onClose} onSave={save} onDelete={onDelete} note={note} />
    </Sheet>
  )
}
