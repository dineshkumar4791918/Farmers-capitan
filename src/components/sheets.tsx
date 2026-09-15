import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { db, newId } from '../db/db'
import type { Snapshot } from '../calc/snapshot'
import type { OutputType, OutputUnit, Disposition } from '../db/types'
import { Field, Input, NumberInput, Select, Sheet } from './ui'
import { toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'

interface TargetRef { type: 'animal' | 'batch'; id: string }

export function WeightSheet({ s, target, open, onClose }: { s: Snapshot; target: TargetRef; open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const [date, setDate] = useState(s.today)
  const [kg, setKg] = useState('')
  const [method, setMethod] = useState<'scale' | 'estimate'>('scale')
  const [sample, setSample] = useState('')
  const save = async () => {
    const w = parseFloat(kg)
    if (!(w > 0)) return
    await db.weightLogs.add({
      id: newId(), farmId: s.farm.id, date, targetType: target.type, targetId: target.id, weightKg: w, method,
      sampleSize: target.type === 'batch' && sample ? parseInt(sample, 10) : undefined,
    })
    toast(t('log.saved')); setKg(''); onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('detail.logWeight')}>
      <div className="field-row">
        <Field label={t('common.date')}><Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={target.type === 'batch' ? t('detail.avgWeight') + ' (kg)' : t('log.weight') + ' (kg)'}><NumberInput value={kg} onChange={(e) => setKg(e.target.value)} autoFocus /></Field>
      </div>
      <div className="field-row">
        <Field label={t('log.method')}>
          <Select value={method} onChange={(e) => setMethod(e.target.value as 'scale' | 'estimate')} options={[{ value: 'scale', label: t('log.scale') }, { value: 'estimate', label: t('log.estimate') }]} />
        </Field>
        {target.type === 'batch' && <Field label={t('log.sampleSize')}><NumberInput value={sample} onChange={(e) => setSample(e.target.value)} /></Field>}
      </div>
      <div className="btn-row"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn primary" onClick={save} disabled={!(parseFloat(kg) > 0)}>{t('common.save')}</button></div>
    </Sheet>
  )
}

const OUTPUT_DEFAULT_UNIT: Record<OutputType, OutputUnit> = { milk: 'litre', eggs: 'count', manure: 'kg', other: 'count' }

export function OutputSheet({ s, target, open, onClose, onSaved }: { s: Snapshot; target: TargetRef; open: boolean; onClose: () => void; onSaved?: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const isBatch = target.type === 'batch'
  const [date, setDate] = useState(s.today)
  const [type, setType] = useState<OutputType>(isBatch ? 'eggs' : 'milk')
  const [session, setSession] = useState<'morning' | 'evening'>(new Date().getHours() < 12 ? 'morning' : 'evening')
  const [qty, setQty] = useState('')
  const [price, setPrice] = useState('')
  const [disp, setDisp] = useState<Disposition>('sold')
  const unit = OUTPUT_DEFAULT_UNIT[type]
  const save = async () => {
    const q = parseFloat(qty)
    if (!(q > 0)) return
    await db.outputLogs.add({
      id: newId(), farmId: s.farm.id, date, session: type === 'milk' ? session : undefined, targetType: target.type, targetId: target.id,
      type, qty: q, unit, pricePerUnit: price ? toPaise(price) : undefined, disposition: disp,
    })
    toast(t('log.saved')); setQty(''); onSaved?.(); onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('log.output')}>
      <div className="field-row">
        <Field label={t('common.date')}><Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label={t('log.outputType')}>
          <Select value={type} onChange={(e) => setType(e.target.value as OutputType)} options={(['milk', 'eggs', 'manure', 'other'] as OutputType[]).map((o) => ({ value: o, label: t(`log.${o}`) }))} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={`${t('log.outputQty')} (${t(`units.${unit}`)})`}><NumberInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
        {type === 'milk'
          ? <Field label={t('log.session')}><Select value={session} onChange={(e) => setSession(e.target.value as 'morning' | 'evening')} options={[{ value: 'morning', label: t('session.morning') }, { value: 'evening', label: t('session.evening') }]} /></Field>
          : <div />}
      </div>
      <div className="field-row">
        <Field label={t('log.disposition')}>
          <Select value={disp} onChange={(e) => setDisp(e.target.value as Disposition)} options={[{ value: 'sold', label: t('log.sold') }, { value: 'home', label: t('log.home') }, { value: 'fed_back', label: t('log.fedBack') }]} />
        </Field>
        <Field label={`${t('log.pricePerUnit')} (${s.farm.currency})`}><NumberInput value={price} onChange={(e) => setPrice(e.target.value)} disabled={disp !== 'sold'} /></Field>
      </div>
      <div className="btn-row"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn primary" onClick={save} disabled={!(parseFloat(qty) > 0)}>{t('common.save')}</button></div>
    </Sheet>
  )
}

export function MovePenSheet({ s, target, current, open, onClose }: { s: Snapshot; target: TargetRef; current?: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const [penId, setPenId] = useState(current ?? '')
  const save = async () => {
    const v = penId || undefined
    if (target.type === 'animal') await db.animals.update(target.id, { penId: v })
    else await db.batches.update(target.id, { penId: v })
    onClose()
  }
  return (
    <Sheet open={open} onClose={onClose} title={t('detail.movePen')}>
      <Field label={t('common.pen')}>
        <Select value={penId} onChange={(e) => setPenId(e.target.value)} options={[{ value: '', label: t('common.none') }, ...s.pens.map((p) => ({ value: p.id, label: p.name }))]} />
      </Field>
      <div className="btn-row"><button className="btn" onClick={onClose}>{t('common.cancel')}</button><button className="btn primary" onClick={save}>{t('common.save')}</button></div>
    </Sheet>
  )
}
