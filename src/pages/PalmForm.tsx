import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { saveTree } from '../db/animals'
import { cropTypeName } from '../calc/crop'
import { plotsOf } from '../calc/plots'
import type { Animal } from '../db/types'
import { DateField, Field, Input, PageHead, Select } from '../components/ui'

/**
 * Tagging one tree (item 16). Five fields, because a tagged palm is opt-in and the farmer is
 * already standing under it: its number, its crop, its variety, the day it went in and the day
 * it started bearing. Everything else a palm needs it shares with the grove it stands in.
 */
export default function PalmForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  const [params] = useSearchParams()
  const existing = id && id !== 'new' ? s.animals.find((a) => a.id === id && a.kind === 'tree') : undefined
  // Tagging from a grove's page carries the grove's crop and plot across, so the farmer fills in
  // the number and nothing else.
  const from = params.get('grove') ? s.batches.find((b) => b.id === params.get('grove')) : undefined
  const standing = s.cropTypes.filter((c) => c.shape === 'standing' || c.id === existing?.cropTypeId)
  const [v, setV] = useState<Partial<Animal>>(
    existing ?? {
      entryDate: from?.entryDate ?? s.today,
      cropTypeId: from?.cropTypeId ?? standing[0]?.id,
      penId: from?.penId ?? plotsOf(s)[0]?.id,
      bearingFrom: from?.bearingFrom,
    },
  )
  const [err, setErr] = useState<string>()
  const set = <K extends keyof Animal>(k: K, val: Animal[K]) => setV((o) => ({ ...o, [k]: val }))

  const save = async () => {
    const r = await saveTree(
      db,
      {
        farmId: s.farm.id,
        tagNo: v.tagNo ?? '',
        cropTypeId: v.cropTypeId ?? '',
        breed: v.breed?.trim() || undefined,
        entryDate: v.entryDate ?? '',
        bearingFrom: v.bearingFrom || undefined,
        purchasePrice: 0,
        penId: v.penId || undefined,
        notes: v.notes?.trim() || undefined,
      },
      { replaceId: existing?.id },
    )
    if (!r.ok) {
      setErr(r.reason === 'duplicate' ? t('animals.tagExists') : t('common.required'))
      return
    }
    if (existing) nav(-1)
    else nav(`/palms/${r.id}`, { replace: true })
  }

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('common.edit') : t('crops.tagPalm')} back />
      <div className="field-row">
        <Field label={t('crops.palmTag')} error={err}>
          <Input
            value={v.tagNo ?? ''}
            onChange={(e) => {
              setErr(undefined)
              set('tagNo', e.target.value)
            }}
            autoFocus
          />
        </Field>
        <Field label={t('crops.cropType')}>
          <Select
            value={v.cropTypeId ?? ''}
            onChange={(e) => set('cropTypeId', e.target.value)}
            options={standing.map((c) => ({ value: c.id, label: cropTypeName(c, s.farm.language) }))}
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('crops.planted')}>
          <DateField value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} />
        </Field>
        <Field label={t('crops.bearingFrom')} hint={v.bearingFrom ? undefined : t('crops.bearingHint')}>
          <DateField value={v.bearingFrom ?? ''} max={s.today} onChange={(e) => set('bearingFrom', e.target.value)} />
        </Field>
      </div>
      <Field label={t('crops.variety')}>
        <Input value={v.breed ?? ''} onChange={(e) => set('breed', e.target.value)} />
      </Field>
      <Field label={t('crops.plot')}>
        <Select
          value={v.penId ?? ''}
          onChange={(e) => set('penId', e.target.value)}
          options={[{ value: '', label: t('common.none') }, ...plotsOf(s).map((p) => ({ value: p.id, label: p.name }))]}
        />
      </Field>
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={() => nav(-1)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
