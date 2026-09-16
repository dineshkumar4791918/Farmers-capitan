import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db, newId } from '../db/db'
import { BATCH_SPECIES, type Batch, type BatchSpecies } from '../db/types'
import { Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { fromPaise, toPaise } from '../lib/format'
import { curveIdFor, curvesFor, NO_CURVE_ID } from '../calc/growthCurve'
import { OwnerOnly } from '../components/OwnerOnly'

export default function BatchForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  const existing = id ? s.batches.find((b) => b.id === id) : undefined
  const [v, setV] = useState<Partial<Batch>>(existing ?? { species: 'chicken', entryDate: s.today, initialCount: 0, purchasePrice: 0, status: 'active', penId: s.pens[0]?.id })
  const [price, setPrice] = useState(fromPaise(existing?.purchasePrice ?? 0))
  const [count, setCount] = useState(existing ? String(existing.initialCount) : '')
  const [age, setAge] = useState(existing?.ageAtArrivalDays !== undefined ? String(existing.ageAtArrivalDays) : '')
  const [err, setErr] = useState<string>()
  const set = <K extends keyof Batch>(k: K, val: Batch[K]) => setV((o) => ({ ...o, [k]: val }))

  const save = async () => {
    const name = (v.name ?? '').trim()
    const n = parseInt(count, 10)
    if (!name || !(n > 0) || !v.entryDate) { setErr(t('common.required')); return }
    const row: Batch = {
      id: existing?.id ?? newId(), farmId: s.farm.id, name, species: v.species as BatchSpecies, entryDate: v.entryDate, initialCount: n,
      purchasePrice: toPaise(price), penId: v.penId || undefined, status: existing?.status ?? 'active', closedDate: existing?.closedDate, notes: v.notes?.trim() || undefined,
      ageAtArrivalDays: parseInt(age, 10) >= 0 ? parseInt(age, 10) : undefined, growthCurveId: v.growthCurveId,
    }
    await db.batches.put(row)
    if (existing) nav(-1)
    else nav(`/batches/${row.id}`, { replace: true })
  }

  return (
    <div className="page">
      <PageHead title={existing ? t('common.edit') : t('animals.addBatch')} back />
      <Field label={t('common.name')} error={err}><Input value={v.name ?? ''} onChange={(e) => set('name', e.target.value)} autoFocus placeholder="Broiler lot 1" /></Field>
      <div className="field-row">
        <Field label={t('animals.species')}><Select value={v.species} onChange={(e) => set('species', e.target.value as BatchSpecies)} options={BATCH_SPECIES.map((x) => ({ value: x, label: t(`species.${x}`) }))} /></Field>
        <Field label={t('animals.entryDate')}><Input type="date" value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} /></Field>
      </div>
      <div className="field-row">
        <Field label={t('animals.initialCount')}><NumberInput step="1" value={count} onChange={(e) => setCount(e.target.value)} /></Field>
        <OwnerOnly fallback={<div />}><Field label={`${t('animals.totalPrice')} (${s.farm.currency})`}><NumberInput value={price} onChange={(e) => setPrice(e.target.value)} /></Field></OwnerOnly>
      </div>
      <div className="field-row">
        <Field label={t('onTrack.ageAtArrival')} hint={t('onTrack.ageHint')}><NumberInput step="1" value={age} placeholder="0" onChange={(e) => setAge(e.target.value)} /></Field>
        <Field label={t('onTrack.curve')}>
          <Select value={curveIdFor({ species: v.species as BatchSpecies, growthCurveId: v.growthCurveId })} onChange={(e) => set('growthCurveId', e.target.value)}
            options={[{ value: NO_CURVE_ID, label: t('common.none') }, ...curvesFor(s.farm).map((c) => ({ value: c.id, label: c.name }))]} />
        </Field>
      </div>
      <Field label={t('common.pen')}><Select value={v.penId ?? ''} onChange={(e) => set('penId', e.target.value)} options={[{ value: '', label: t('common.none') }, ...s.pens.map((p) => ({ value: p.id, label: p.name }))]} /></Field>
      <Field label={t('common.notes')}><textarea value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value)} /></Field>
      <div className="btn-row"><button className="btn" onClick={() => nav(-1)}>{t('common.cancel')}</button><button className="btn primary" onClick={save}>{t('common.save')}</button></div>
    </div>
  )
}
