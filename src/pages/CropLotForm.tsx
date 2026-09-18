import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { saveCropLot } from '../db/batches'
import { cropTypeName } from '../calc/crop'
import { AREA_UNITS, type AreaUnit, type Batch } from '../db/types'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { unitLabel } from '../lib/units'
import { fromPaise, toPaise } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'
import { plotsOf } from '../calc/plots'
import { ensureFodderFeedItem } from '../db/fodder'
import { isFodderType } from '../calc/fodder'

/**
 * Planting a season (item 15): which crop, on which plot, when, how much of it, and what the
 * seed cost. A fodder crop (item 17) is planted here too, as a season of grass on a plot; a
 * standing grove has its own form (item 16). Planting fodder makes sure the crop has a feed item
 * for its cuttings to go into, so the first cutting fed back has somewhere to land.
 */
export default function CropLotForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  const existing = id ? s.batches.find((b) => b.id === id && b.kind === 'crop') : undefined
  const seasonTypes = s.cropTypes.filter(
    (c) => c.shape === 'season' || c.shape === 'fodder' || c.id === existing?.cropTypeId,
  )
  const [v, setV] = useState<Partial<Batch>>(
    existing ?? {
      entryDate: s.today,
      cropTypeId: seasonTypes[0]?.id,
      penId: plotsOf(s)[0]?.id,
      areaUnit: 'acre',
    },
  )
  const [area, setArea] = useState(existing?.areaPlanted !== undefined ? String(existing.areaPlanted) : '')
  const [plants, setPlants] = useState(existing && existing.initialCount > 1 ? String(existing.initialCount) : '')
  const [price, setPrice] = useState(fromPaise(existing?.purchasePrice))
  const [err, setErr] = useState<string>()
  const set = <K extends keyof Batch>(k: K, val: Batch[K]) => setV((o) => ({ ...o, [k]: val }))
  const type = s.cropTypes.find((c) => c.id === v.cropTypeId)
  const plots = plotsOf(s)
  const feedsInto = type?.feedItemId ? s.feedItems.find((f) => f.id === type.feedItemId) : undefined

  const save = async () => {
    if (type) await ensureFodderFeedItem(db, s.farm.id, type)
    const r = await saveCropLot(
      db,
      {
        farmId: s.farm.id,
        name: v.name ?? '',
        cropTypeId: v.cropTypeId ?? '',
        entryDate: v.entryDate ?? '',
        initialCount: parseInt(plants, 10) > 0 ? parseInt(plants, 10) : undefined,
        purchasePrice: toPaise(price),
        penId: v.penId || undefined,
        notes: v.notes?.trim() || undefined,
        areaPlanted: parseFloat(area) > 0 ? parseFloat(area) : undefined,
        areaUnit: parseFloat(area) > 0 ? ((v.areaUnit as AreaUnit) ?? 'acre') : undefined,
        stageDates: existing?.stageDates,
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
      <PageHead title={existing ? t('crops.editLot') : t('crops.addLot')} back />
      <Field label={t('common.name')} error={err}>
        <Input
          value={v.name ?? ''}
          onChange={(e) => set('name', e.target.value)}
          autoFocus
          placeholder={t('crops.lotNameEg')}
        />
      </Field>
      <div className="field-row">
        <Field label={t('crops.cropType')} hint={s.cropTypes.length === 0 ? t('crops.noTypes') : undefined}>
          <Select
            value={v.cropTypeId ?? ''}
            onChange={(e) => set('cropTypeId', e.target.value)}
            options={seasonTypes.map((c) => ({ value: c.id, label: cropTypeName(c, s.farm.language) }))}
          />
        </Field>
        <Field label={t('crops.planted')}>
          <DateField value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('crops.areaPlanted')}>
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
      <div className="field-row">
        <Field label={t('crops.plants')} hint={t('crops.plantsHint')}>
          <NumberInput step="1" value={plants} onChange={(e) => setPlants(e.target.value)} />
        </Field>
        <OwnerOnly fallback={<div />}>
          <Field label={`${t('crops.plantingCost')} (${s.farm.currency})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
        </OwnerOnly>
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
      {type && type.shape === 'standing' && (
        <p className="hint" style={{ marginTop: 0 }}>
          {t('crops.shapeHint')}
        </p>
      )}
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
