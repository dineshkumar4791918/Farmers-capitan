import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { findEntryWeightLog, saveAnimal } from '../db/animals'
import { ANIMAL_SPECIES, type Animal, type AnimalSpecies } from '../db/types'
import { DateField, Field, Input, NumberInput, PageHead, PhotoField, Select } from '../components/ui'
import { fromPaise, toPaise } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'

/** Shrinks a picked photo to fit IndexedDB. An image the browser cannot decode is kept as it is. */
async function shrinkPhoto(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file).catch(() => undefined)
  if (!bmp) return file
  const max = 480
  const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * scale)
  c.height = Math.round(bmp.height * scale)
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b ?? file), 'image/jpeg', 0.8))
}

export default function AnimalForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id } = useParams()
  // The animals list offers "Add G-07" when a search finds no such tag (docs/REDESIGN.md, 6f).
  const prefill = (useLocation().state as { tagNo?: string } | null)?.tagNo
  const existing = id ? s.animals.find((a) => a.id === id) : undefined
  const [v, setV] = useState<Partial<Animal>>(
    existing ?? {
      tagNo: prefill,
      species: 'goat',
      sex: 'female',
      entryDate: s.today,
      entryType: 'purchased',
      purchasePrice: 0,
      status: 'active',
      penId: s.pens[0]?.id,
    },
  )
  const [price, setPrice] = useState(fromPaise(existing?.purchasePrice))
  // The entry weight is a weight log, not a field of the row: show the one dated the entry date
  // (or the date of birth) when there is exactly one, so editing corrects it instead of adding.
  const [entryWeight, setEntryWeight] = useState(() => {
    const log = existing ? findEntryWeightLog(s.weightLogs, existing) : undefined
    return log ? String(log.weightKg) : ''
  })
  const [targetWeight, setTargetWeight] = useState(
    existing?.targetWeightKg !== undefined ? String(existing.targetWeightKg) : '',
  )
  const [err, setErr] = useState<string>()
  // Set or cleared on this phone: the row says when, and the engine sends the photo itself.
  const [photoDirty, setPhotoDirty] = useState(false)
  const set = <K extends keyof Animal>(k: K, val: Animal[K]) => setV((o) => ({ ...o, [k]: val }))

  /** A typed number field: undefined when left empty, so an optional field stays optional. */
  const numOf = (raw: string): number | undefined => {
    const n = parseFloat(raw)
    return raw.trim() !== '' && Number.isFinite(n) ? n : undefined
  }

  const save = async () => {
    // Required fields and tag uniqueness are checked in db/animals.ts; status and exit fields stay as stored.
    const r = await saveAnimal(
      db,
      {
        farmId: s.farm.id,
        tagNo: v.tagNo ?? '',
        species: v.species as AnimalSpecies,
        breed: v.breed?.trim() || undefined,
        sex: v.sex ?? 'female',
        dob: v.dob || undefined,
        entryDate: v.entryDate ?? '',
        entryType: v.entryType ?? 'purchased',
        purchasePrice: v.entryType === 'born' ? 0 : toPaise(price),
        source: v.source?.trim() || undefined,
        motherId: v.motherId || undefined,
        penId: v.penId || undefined,
        photo: v.photo,
        photoAt: photoDirty ? new Date().toISOString() : existing?.photoAt,
        photoSynced: photoDirty ? undefined : existing?.photoSynced,
        photoPending: photoDirty ? true : existing?.photoPending,
        notes: v.notes?.trim() || undefined,
        targetWeightKg: numOf(targetWeight),
        entryWeightKg: numOf(entryWeight),
      },
      { replaceId: existing?.id },
    )
    if (!r.ok) {
      setErr(
        r.reason === 'duplicate'
          ? t('animals.tagExists')
          : r.reason === 'bad_weight'
            ? t('animals.badWeight')
            : t('common.required'),
      )
      return
    }
    if (existing) nav(-1)
    else nav(`/animals/${r.id}`, { replace: true })
  }

  const mothers = s.animals.filter((a) => a.sex === 'female' && a.id !== id)

  return (
    <div className="page form-page">
      <PageHead title={existing ? t('common.edit') : t('animals.addAnimal')} back />
      <Field label={t('animals.tag')} error={err}>
        <Input value={v.tagNo ?? ''} onChange={(e) => set('tagNo', e.target.value)} autoFocus />
      </Field>
      <div className="field-row">
        <Field label={t('animals.species')}>
          <Select
            value={v.species}
            onChange={(e) => set('species', e.target.value as AnimalSpecies)}
            options={ANIMAL_SPECIES.map((x) => ({ value: x, label: t(`species.${x}`) }))}
          />
        </Field>
        <Field label={t('animals.sex')}>
          <Select
            value={v.sex}
            onChange={(e) => set('sex', e.target.value as 'male' | 'female')}
            options={[
              { value: 'female', label: t('sex.female') },
              { value: 'male', label: t('sex.male') },
            ]}
          />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('animals.breed')}>
          <Input value={v.breed ?? ''} onChange={(e) => set('breed', e.target.value)} />
        </Field>
        <Field label={t('animals.dob')}>
          <DateField value={v.dob ?? ''} max={s.today} onChange={(e) => set('dob', e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('animals.entryType')}>
          <Select
            value={v.entryType}
            onChange={(e) => set('entryType', e.target.value as Animal['entryType'])}
            options={[
              { value: 'purchased', label: t('animals.purchased') },
              { value: 'born', label: t('animals.born') },
              { value: 'transferred', label: t('animals.transferred') },
            ]}
          />
        </Field>
        <Field label={t('animals.entryDate')}>
          <DateField value={v.entryDate ?? ''} max={s.today} onChange={(e) => set('entryDate', e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={v.entryType === 'born' ? t('animals.birthWeight') : t('animals.entryWeight')}>
          <NumberInput value={entryWeight} onChange={(e) => setEntryWeight(e.target.value)} />
        </Field>
        <Field label={t('animals.targetWeight')}>
          <NumberInput value={targetWeight} onChange={(e) => setTargetWeight(e.target.value)} />
        </Field>
      </div>
      <OwnerOnly>
        {v.entryType !== 'born' && (
          <div className="field-row">
            <Field label={`${t('animals.purchasePrice')} (${s.farm.currency})`}>
              <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
            </Field>
            <Field label={t('animals.source')}>
              <Input value={v.source ?? ''} onChange={(e) => set('source', e.target.value)} />
            </Field>
          </div>
        )}
      </OwnerOnly>
      {v.entryType === 'born' && mothers.length > 0 && (
        <Field label={t('animals.mother')}>
          <Select
            value={v.motherId ?? ''}
            onChange={(e) => set('motherId', e.target.value)}
            options={[{ value: '', label: t('common.none') }, ...mothers.map((m) => ({ value: m.id, label: m.tagNo }))]}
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
      <PhotoField
        label={`${t('animals.photo')} (${t('common.optional')})`}
        value={v.photo}
        onPick={async (f) => {
          set('photo', await shrinkPhoto(f))
          setPhotoDirty(true)
        }}
        onClear={() => {
          set('photo', undefined)
          setPhotoDirty(true)
        }}
      />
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
