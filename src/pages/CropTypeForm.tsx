import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db, newId } from '../db/db'
import { deleteCropType, saveCropType } from '../db/cropTypes'
import {
  CROP_SHAPES,
  HARVEST_UNITS,
  INPUT_CATEGORIES,
  type CropGrade,
  type CropScheduleRow,
  type CropShape,
  type InputCategory,
} from '../db/types'
import { unitLabel } from '../lib/units'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { ChoiceField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { ensureFodderFeedItem } from '../db/fodder'
import { isRation } from '../calc/ration'

const OTHER = '__other'
/** The "Feeds into" choice that makes a feed item named after the crop on save (item 17). */
const NEW_ITEM = '__new'

/**
 * A crop the farm grows (item 15): its name in both languages, its shape, the unit its harvest
 * is measured in, its stages, and the calendar that puts work on the morning screen. A page, not
 * a sheet (item 12), because it is far more than six fields once the calendar is open.
 *
 * The unit is a picklist of the eight a Tamil Nadu farmer measures in, plus "Other…" for a word
 * of their own — betel is sold by the kottai and no list will ever have that in it.
 *
 * A fodder crop also names the feed item its cuttings go into (item 17): one of the farm's kg
 * feed items, or a new one named after the crop, made on save.
 */
export default function CropTypeForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id } = useParams()
  const existing = id ? s.cropTypes.find((c) => c.id === id) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [nameTa, setNameTa] = useState(existing?.nameTa ?? '')
  const [shape, setShape] = useState<CropShape>(existing?.shape ?? 'season')
  const known = existing ? (HARVEST_UNITS as readonly string[]).includes(existing.unit) : true
  const [unitPick, setUnitPick] = useState(existing ? (known ? existing.unit : OTHER) : 'kg')
  const [unitFree, setUnitFree] = useState(existing && !known ? existing.unit : '')
  const [stages, setStages] = useState((existing?.stages ?? []).join(', '))
  const [rows, setRows] = useState<CropScheduleRow[]>(existing?.schedules ?? [])
  const [grades, setGrades] = useState<CropGrade[]>(existing?.grades ?? [])
  const kgItems = s.feedItems.filter((f) => f.unit === 'kg' && !isRation(f))
  // A link to an item that has gone reads as "new", and saving makes a fresh one.
  const [feedsInto, setFeedsInto] = useState(
    existing?.feedItemId && kgItems.some((f) => f.id === existing.feedItemId) ? existing.feedItemId : NEW_ITEM,
  )
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()
  const unit = unitPick === OTHER ? unitFree : unitPick
  const close = () => nav('/more/settings')

  const setRow = (i: number, patch: Partial<CropScheduleRow>) =>
    setRows((list) => list.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const addRow = () =>
    setRows((list) => [...list, { id: newId(), kind: 'apply', category: 'fertilizer', name: '', firstDueDays: 30 }])
  const setGrade = (i: number, patch: Partial<CropGrade>) =>
    setGrades((list) => list.map((g, k) => (k === i ? { ...g, ...patch } : g)))
  const addGrade = () => setGrades((list) => [...list, { id: newId(), name: '', unit }])

  const save = () =>
    run(async () => {
      const r = await saveCropType(
        db,
        {
          farmId: s.farm.id,
          name,
          nameTa,
          shape,
          unit,
          stages: stages
            .split(',')
            .map((x) => x.trim())
            .filter(Boolean),
          schedules: rows,
          grades: grades.filter((g) => g.name.trim() && g.unit.trim()),
          feedItemId: shape === 'fodder' && feedsInto !== NEW_ITEM ? feedsInto : undefined,
          notes: existing?.notes,
        },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(r.reason === 'duplicate' ? t('animals.tagExists') : t('crops.needName'))
        return
      }
      // A fodder crop with no feed item picked gets one named after it, so its cuttings have
      // somewhere to go from the first planting.
      if (shape === 'fodder' && feedsInto === NEW_ITEM)
        await ensureFodderFeedItem(db, s.farm.id, { id: r.id, name, shape })
      toast(t('settings.saved'))
      close()
    })
  const remove = () =>
    run(async () => {
      if (!existing || !confirm(t('common.confirm'))) return
      const r = await deleteCropType(db, existing.id)
      if (!r.ok) {
        setErr(t('crops.typeInUse'))
        return
      }
      toast(t('settings.saved'))
      close()
    })

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('crops.editType') : t('crops.addType')} back />
      <div className="field-row">
        <Field label={t('crops.typeName')} error={err}>
          <Input
            value={name}
            onChange={(e) => {
              setErr(undefined)
              setName(e.target.value)
            }}
            autoFocus
          />
        </Field>
        <Field label={t('crops.typeNameTa')}>
          <Input value={nameTa} onChange={(e) => setNameTa(e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <ChoiceField
          label={t('crops.shape')}
          hint={shape === 'season' ? undefined : t('crops.shapeHint')}
          value={shape}
          onChange={setShape}
          options={CROP_SHAPES.map((x) => ({ value: x, label: t(`crops.${x}`) }))}
        />
        <Field label={t('crops.unit')}>
          <Select
            value={unitPick}
            onChange={(e) => setUnitPick(e.target.value)}
            options={[
              ...HARVEST_UNITS.map((u) => ({ value: u as string, label: unitLabel(t, u) })),
              { value: OTHER, label: t('crops.otherUnit') },
            ]}
          />
        </Field>
      </div>
      {unitPick === OTHER && (
        <Field label={t('crops.unitName')}>
          <Input value={unitFree} onChange={(e) => setUnitFree(e.target.value)} />
        </Field>
      )}
      <Field label={t('crops.stages')} hint={t('crops.stagesHint')}>
        <Input value={stages} onChange={(e) => setStages(e.target.value)} />
      </Field>
      {shape === 'fodder' && (
        <Field
          label={t('crops.feedsInto')}
          hint={t('crops.fodderHint', { item: kgItems.find((f) => f.id === feedsInto)?.name ?? (name.trim() || '…') })}
        >
          <Select
            value={feedsInto}
            onChange={(e) => setFeedsInto(e.target.value)}
            options={[
              { value: NEW_ITEM, label: t('crops.newFeedItem') },
              ...kgItems.map((f) => ({ value: f.id, label: f.name })),
            ]}
          />
        </Field>
      )}

      {/* The ways a crop leaves the farm (item 16). Most crops have one and leave this empty; a
          coconut has three, in two units, at three prices. */}
      <h2 className="form-section">{t('crops.grades')}</h2>
      <p className="muted small" style={{ margin: '0 0 12px' }}>
        {t('crops.gradesHint')}
      </p>
      {grades.map((g, i) => (
        <div key={g.id} className="crop-row">
          <div className="row between crop-row-head">
            <span className="section-label">{t('crops.gradeN', { n: i + 1 })}</span>
            <button className="btn ghost" onClick={() => setGrades((list) => list.filter((_, k) => k !== i))}>
              {t('crops.removeRow')}
            </button>
          </div>
          <div className="field-row">
            <Field label={t('crops.gradeName')}>
              <Input value={g.name} onChange={(e) => setGrade(i, { name: e.target.value })} />
            </Field>
            <Field label={t('crops.gradeNameTa')}>
              <Input value={g.nameTa ?? ''} onChange={(e) => setGrade(i, { nameTa: e.target.value })} />
            </Field>
          </div>
          <div className="field-row">
            <Field label={t('crops.gradeUnit')}>
              <Select
                value={(HARVEST_UNITS as readonly string[]).includes(g.unit) ? g.unit : HARVEST_UNITS[0]}
                onChange={(e) => setGrade(i, { unit: e.target.value })}
                options={HARVEST_UNITS.map((u) => ({ value: u as string, label: unitLabel(t, u) }))}
              />
            </Field>
            {/* A grade in another unit may say what one of it is worth in the crop's unit, so the
                grove page can add it into the yield (Deferred: unit conversions between grades). */}
            {g.unit !== unit ? (
              <Field
                label={t('crops.gradePerUnit', { gradeUnit: unitLabel(t, g.unit), unit: unitLabel(t, unit) })}
                hint={t('crops.gradePerUnitHint')}
              >
                <NumberInput
                  value={g.perUnit ? String(g.perUnit) : ''}
                  onChange={(e) =>
                    setGrade(i, { perUnit: parseFloat(e.target.value) > 0 ? parseFloat(e.target.value) : undefined })
                  }
                />
              </Field>
            ) : (
              <div />
            )}
          </div>
        </div>
      ))}
      <button className="btn block" style={{ marginBottom: 12 }} onClick={addGrade}>
        {t('crops.addGrade')}
      </button>

      <h2 className="form-section">{t('crops.calendar')}</h2>
      <p className="muted small" style={{ margin: '0 0 12px' }}>
        {t('crops.calendarHint')}
      </p>
      {rows.map((r, i) => (
        <div key={r.id} className="crop-row">
          <div className="row between crop-row-head">
            <span className="section-label">{t('crops.rowN', { n: i + 1 })}</span>
            <button className="btn ghost" onClick={() => setRows((list) => list.filter((_, k) => k !== i))}>
              {t('crops.removeRow')}
            </button>
          </div>
          <div className="field-row">
            <Field label={t('crops.rowWhat')}>
              <Select
                value={r.kind === 'harvest' ? 'harvest' : (r.category ?? 'fertilizer')}
                onChange={(e) =>
                  setRow(
                    i,
                    e.target.value === 'harvest'
                      ? { kind: 'harvest', category: undefined }
                      : { kind: 'apply', category: e.target.value as InputCategory },
                  )
                }
                options={[
                  { value: 'harvest', label: t('crops.harvest') },
                  ...INPUT_CATEGORIES.map((c) => ({ value: c as string, label: t(`crops.${c}`) })),
                ]}
              />
            </Field>
            <Field label={t('common.name')}>
              <Input value={r.name} onChange={(e) => setRow(i, { name: e.target.value })} />
            </Field>
          </div>
          <div className="field-row">
            <Field label={t('crops.firstDue')}>
              <NumberInput
                value={String(r.firstDueDays)}
                onChange={(e) => setRow(i, { firstDueDays: parseFloat(e.target.value) })}
              />
            </Field>
            <Field
              label={t('crops.repeat')}
              hint={!(r.repeatDays && r.repeatDays > 0) ? t('schedule.once') : undefined}
            >
              <NumberInput
                value={r.repeatDays ? String(r.repeatDays) : ''}
                placeholder="0"
                onChange={(e) => setRow(i, { repeatDays: parseFloat(e.target.value) })}
              />
            </Field>
          </div>
        </div>
      ))}
      <button className="btn block" style={{ marginBottom: 12 }} onClick={addRow}>
        {t('crops.addRow')}
      </button>

      {existing && (
        <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
          {t('crops.deleteType')}
        </button>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={busy || !name.trim() || !unit.trim()} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
