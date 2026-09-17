import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { DEFAULT_HEALTH_SCHEDULES, healthScheduleName, schedulesFor } from '../calc/healthSchedule'
import { db, newId } from '../db/db'
import { deleteHealthScheduleRow, saveHealthScheduleRow } from '../db/farm'
import {
  ANIMAL_SPECIES,
  BATCH_SPECIES,
  type HealthScheduleBasis,
  type HealthScheduleType,
  type Species,
} from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { useRole } from '../sync/role'
import { Field, Input, NumberInput, PageHead, Select } from '../components/ui'

export const SPECIES_ORDER: readonly Species[] = [
  ...ANIMAL_SPECIES.filter((x) => x !== 'other'),
  ...BATCH_SPECIES.filter((x) => x !== 'other'),
  'other',
]
const TYPES: HealthScheduleType[] = ['vaccine', 'deworm', 'treatment']
const BASES: HealthScheduleBasis[] = ['birth', 'entry', 'age']

/**
 * One row of the farm's health schedule (item 8), as a full-screen page with a sticky Save bar
 * (item 12: six fields plus Delete). Reached from the Settings card's Add and Edit buttons; the
 * card keeps the list. Saving goes through db/farm.ts, which trims the name, rounds the days and
 * stores a repeat of 0 as "once", and refuses a row with no name or no first day.
 */
export default function ScheduleForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const role = useRole()
  const { id } = useParams()
  const row = id ? schedulesFor(s.farm).find((r) => r.id === id) : undefined
  const isNew = !row
  const [rowId] = useState(() => row?.id ?? newId())
  const [species, setSpecies] = useState<Species>(row?.species ?? 'goat')
  const [type, setType] = useState<HealthScheduleType>(row?.type ?? 'vaccine')
  // The box shows the name the Settings card showed, translated for a built-in row. Leaving it
  // alone keeps the stored name, so correcting a day in Tamil does not rewrite the name on the farm.
  const shownName = row ? healthScheduleName(row.name) : ''
  const [name, setName] = useState(shownName)
  const [first, setFirst] = useState(row ? String(row.firstDueDays) : '30')
  const [basis, setBasis] = useState<HealthScheduleBasis>(row?.basis ?? 'birth')
  const [repeat, setRepeat] = useState(row?.repeatDays ? String(row.repeatDays) : '')
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()
  const close = () => nav('/more/settings')

  const save = () =>
    run(async () => {
      const r = await saveHealthScheduleRow(db, role, s.farm, {
        id: rowId,
        species,
        type,
        name: name.trim() === shownName.trim() && row ? row.name : name,
        firstDueDays: parseFloat(first),
        basis,
        repeatDays: parseFloat(repeat),
      })
      if (!r.ok) {
        setErr(t('schedule.needName'))
        return
      }
      toast(t('settings.saved'))
      close()
    })
  const remove = () =>
    run(async () => {
      if (!confirm(t('common.confirm'))) return
      await deleteHealthScheduleRow(db, role, s.farm, rowId)
      toast(t('settings.saved'))
      close()
    })

  return (
    <div className="page form-page">
      <PageHead title={isNew ? t('schedule.add') : t('schedule.edit')} back />
      <div className="field-row">
        <Field label={t('schedule.species')}>
          <Select
            value={species}
            onChange={(e) => setSpecies(e.target.value as Species)}
            options={SPECIES_ORDER.map((x) => ({ value: x, label: t(`species.${x}`) }))}
          />
        </Field>
        <Field label={t('schedule.type')}>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as HealthScheduleType)}
            options={TYPES.map((x) => ({ value: x, label: t(`health.${x}`) }))}
          />
        </Field>
      </div>
      <Field label={t('schedule.name')} error={err}>
        <Input
          value={name}
          onChange={(e) => {
            setErr(undefined)
            setName(e.target.value)
          }}
          autoFocus
          placeholder={healthScheduleName(DEFAULT_HEALTH_SCHEDULES[0].name)}
        />
      </Field>
      <div className="field-row">
        <Field label={t('schedule.firstDue')}>
          <NumberInput value={first} onChange={(e) => setFirst(e.target.value)} />
        </Field>
        <Field label={t('schedule.repeat')} hint={!(parseFloat(repeat) > 0) ? t('schedule.once') : undefined}>
          <NumberInput value={repeat} placeholder="0" onChange={(e) => setRepeat(e.target.value)} />
        </Field>
      </div>
      <Field label={t('schedule.basis')}>
        <Select
          value={basis}
          onChange={(e) => setBasis(e.target.value as HealthScheduleBasis)}
          options={BASES.map((x) => ({ value: x, label: t(`schedule.${x}`) }))}
        />
      </Field>
      {!isNew && (
        <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
          {t('schedule.delete')}
        </button>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
