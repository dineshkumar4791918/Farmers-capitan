import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { saveGrove } from '../db/batches'
import { cropTypeName } from '../calc/crop'
import { plotsOf } from '../calc/plots'
import { AREA_UNITS, type AreaUnit, type Batch } from '../db/types'
import { unitLabel } from '../lib/units'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { fromPaise, toPaise } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'
import { ensureFodderFeedItem } from '../db/fodder'
import { isFodderType } from '../calc/fodder'

/**
 * Planting or recording a grove (item 16): which crop, on which plot, how many trees, when they
 * went in and when they started bearing.
 *
 * Most groves are older than the app. The bearing date is what makes the yield figure mean
 * something, and it is separate from the planting date because a coconut takes six years to
 * start — counting young palms among the bearing ones would halve the grove's yield for no
 * reason. A stand that has not started carries no bearing date and says so instead.
 *
 * A fodder crop can be a stand too (item 17): a grass that is cut for years is closer to a grove
 * than to a season, and its cuttings feed back the same way either form is used.
 */
export default function GroveForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  const existing = id ? s.batches.find((b) => b.id === id && b.kind === 'grove') : undefined
  const standing = s.cropTypes.filter(
    (c) => c.shape === 'standing' || c.shape === 'fodder' || c.id === existing?.cropTypeId,
  )
  const [v, setV] = useState<Partial<Batch>>(
    existing ?? { entryDate: s.today, cropTypeId: standing[0]?.id, penId: plotsOf(s)[0]?.id },
  )
  const [count, setCount] = useState(existing ? String(existing.initialCount) : '')
  const [bearing, setBearing] = useState(existing?.bearingFrom ?? '')
  const [area, setArea] = useState(existing?.areaPlanted !== undefined ? String(existing.areaPlanted) : '')
  const [price, setPrice] = useState(fromPaise(existing?.purchasePrice))
  const [err, setErr] = useState<string>()
  const set = <K extends keyof Batch>(k: K, val: Batch[K]) => setV((o) => ({ ...o, [k]: val }))
  const plots = plotsOf(s)
  const type = s.cropTypes.find((c) => c.id === v.cropTypeId)
  const feedsInto = type?.feedItemId ? s.feedItems.find((f) => f.id === type.feedItemId) : undefined

  const save = async () => {
    if (type) await ensureFodderFeedItem(db, s.farm.id, type)
    const r = await saveGrove(
      db,
      {
        farmId: s.farm.id,
        name: v.name ?? '',
        cropTypeId: v.cropTypeId ?? '',
        entryDate: v.entryDate ?? '',
        initialCount: parseInt(count, 10),
        purchasePrice: toPaise(price),
        penId: v.penId || undefined,
        notes: v.notes?.trim() || undefined,
        bearingFrom: bearing || undefined,
        areaPlanted: parseFloat(area) > 0 ? parseFloat(area) : undefined,
        areaUnit: parseFloat(area) > 0 ? ((v.areaUnit as AreaUnit) ?? 'acre') : undefined,
      },
      { replaceId: existing?.id },
    )
    if (!r.ok) {
      setErr(t('common.required'))
      return
    }
    if (existing) nav(-1)
    else nav(`/crops/${r.id}`, { replace: true })
  }

  return (
    <div className="page form-page">
      <PageHead title={existing ? t('crops.editGrove') : t('crops.addGrove')} back />
      <Field label={t('common.name')} error={err}>
        <Input
          value={v.name ?? ''}
          onChange={(e) => set('name', e.target.value)}
          autoFocus
          placeholder={t('crops.groveNameEg')}
        />
      </Field>
      <div className="field-row">
        <Field label={t('crops.cropType')} hint={standing.length === 0 ? t('crops.standingOnly') : undefined}>
          <Select
            value={v.cropTypeId ?? ''}
            onChange={(e) => set('cropTypeId', e.target.value)}
            options={standing.map((c) => ({ value: c.id, label: cropTypeName(c, s.farm.language) }))}
          />
        </Field>
        <Field label={t('crops.palmCount')}>
          <NumberInput step="1" value={count} onChange={(e) => setCount(e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('crops.planted')}>
          <DateField value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} />
        </Field>
        <Field label={t('crops.bearingFrom')} hint={bearing ? undefined : t('crops.bearingHint')}>
          <DateField value={bearing} max={s.today} onChange={(e) => setBearing(e.target.value)} />
        </Field>
      </div>
      {/* Optional. A grove with an area shares a plot's costs by land, the way a season does,
          which is what a banana or fodder planting under the palms needs (Deferred: intercropping). */}
      <div className="field-row">
        <Field label={t('crops.areaPlanted')} hint={t('crops.groveAreaHint')}>
          <NumberInput value={area} onChange={(e) => setArea(e.target.value)} />
        </Field>
        <Field label={t('crops.areaUnit')}>
          <Select
            value={v.areaUnit ?? 'acre'}
            onChange={(e) => set('areaUnit', e.target.value as AreaUnit)}
            options={AREA_UNITS.map((u) => ({ value: u, label: unitLabel(t, u) }))}
          />
        </Field>
      </div>
      <Field label={t('crops.plot')} hint={plots.length === 0 ? t('pens.plotsEmpty') : undefined}>
        <Select
          value={v.penId ?? ''}
          onChange={(e) => set('penId', e.target.value)}
          options={[{ value: '', label: t('common.none') }, ...plots.map((p) => ({ value: p.id, label: p.name }))]}
        />
      </Field>
      {type && isFodderType(type) && (
        <p className="hint" style={{ marginTop: 0 }}>
          {feedsInto ? t('crops.fodderHint', { item: feedsInto.name }) : t('crops.fodderNewItem', { name: type.name })}
        </p>
      )}
      <OwnerOnly>
        <Field label={`${t('crops.establishCost')} (${s.farm.currency})`} hint={t('crops.establishHint')}>
          <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </OwnerOnly>
      <Field label={t('common.notes')}>
        <textarea value={v.notes ?? ''} onChange={(e) => set('notes', e.target.value)} />
      </Field>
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
