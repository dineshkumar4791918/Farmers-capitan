import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { saveBatch } from '../db/batches'
import { BATCH_SPECIES, type Batch, type BatchSpecies } from '../db/types'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { fromPaise, toPaise } from '../lib/format'
import { curveIdFor, curveName, curvesFor, NO_CURVE_ID } from '../calc/growthCurve'
import { OwnerOnly } from '../components/OwnerOnly'

export default function BatchForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  const existing = id ? s.batches.find((b) => b.id === id) : undefined
  const [v, setV] = useState<Partial<Batch>>(
    existing ?? {
      species: 'chicken',
      entryDate: s.today,
      initialCount: 0,
      purchasePrice: 0,
      status: 'active',
      penId: s.pens[0]?.id,
    },
  )
  const [price, setPrice] = useState(fromPaise(existing?.purchasePrice))
  const [count, setCount] = useState(existing ? String(existing.initialCount) : '')
  const [age, setAge] = useState(existing?.ageAtArrivalDays !== undefined ? String(existing.ageAtArrivalDays) : '')
  const [err, setErr] = useState<string>()
  const set = <K extends keyof Batch>(k: K, val: Batch[K]) => setV((o) => ({ ...o, [k]: val }))

  const save = async () => {
    // Required fields are checked in db/batches.ts; status and closed date stay as stored.
    const r = await saveBatch(
      db,
      {
        farmId: s.farm.id,
        name: v.name ?? '',
        species: v.species as BatchSpecies,
        entryDate: v.entryDate ?? '',
        initialCount: parseInt(count, 10),
        purchasePrice: toPaise(price),
        penId: v.penId || undefined,
        notes: v.notes?.trim() || undefined,
        ageAtArrivalDays: parseInt(age, 10) >= 0 ? parseInt(age, 10) : undefined,
        growthCurveId: v.growthCurveId,
        kind: v.kind === 'layer' ? 'layer' : undefined,
      },
      { replaceId: existing?.id },
    )
    if (!r.ok) {
      setErr(t('common.required'))
      return
    }
    if (existing) nav(-1)
    else nav(`/batches/${r.id}`, { replace: true })
  }

  return (
    <div className="page form-page">
      <PageHead title={existing ? t('common.edit') : t('animals.addBatch')} back />
      <Field label={t('common.name')} error={err}>
        <Input
          value={v.name ?? ''}
          onChange={(e) => set('name', e.target.value)}
          autoFocus
          placeholder={t('animals.batchNameEg')}
        />
      </Field>
      <div className="field-row">
        <Field label={t('animals.species')}>
          <Select
            value={v.species}
            onChange={(e) => set('species', e.target.value as BatchSpecies)}
            options={BATCH_SPECIES.map((x) => ({ value: x, label: t(`species.${x}`) }))}
          />
        </Field>
        <Field label={t('animals.entryDate')}>
          <DateField value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('animals.initialCount')}>
          <NumberInput step="1" value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('animals.totalPrice')} (${s.farm.currency})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
        </OwnerOnly>
      </div>
      {/* Meat or eggs decides how the flock is read: a broiler lot against a growth curve, a
          laying flock on eggs against feed (Deferred: the layers shape). */}
      <div className="field-row">
        <Field label={t('animals.keptFor')}>
          <Select
            value={v.kind === 'layer' ? 'layer' : 'flock'}
            onChange={(e) => set('kind', e.target.value === 'layer' ? 'layer' : undefined)}
            options={[
              { value: 'flock', label: t('animals.forMeat') },
              { value: 'layer', label: t('animals.forEggs') },
            ]}
          />
        </Field>
        <Field label={t('onTrack.ageAtArrival')} hint={t('onTrack.ageHint')}>
          <NumberInput step="1" value={age} onChange={(e) => setAge(e.target.value)} />
        </Field>
      </div>
      {v.kind !== 'layer' && (
        <Field label={t('onTrack.curve')}>
          <Select
            value={curveIdFor({ species: v.species as BatchSpecies, growthCurveId: v.growthCurveId, kind: v.kind })}
            onChange={(e) => set('growthCurveId', e.target.value)}
            options={[
              { value: NO_CURVE_ID, label: t('common.none') },
              ...curvesFor(s.farm).map((c) => ({ value: c.id, label: curveName(c) })),
            ]}
          />
        </Field>
      )}
      <Field label={t('common.pen')}>
        <Select
          value={v.penId ?? ''}
          onChange={(e) => set('penId', e.target.value)}
          options={[{ value: '', label: t('common.none') }, ...s.pens.map((p) => ({ value: p.id, label: p.name }))]}
        />
      </Field>
      <Field label={t('common.notes')}>
        <textarea value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
      </Field>
      {/* Sticky Save bar inside .shell-main, like the other form pages (item 12): this is the
          longest form in the app, and Save was only reachable at the very bottom of the scroll. */}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={() => nav(-1)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
