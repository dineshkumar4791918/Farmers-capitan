import { useState } from 'react'
import type { Translate } from '../i18n'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { DEFAULT_HEALTH_SCHEDULES, schedulesBySpecies, schedulesFor } from '../calc/healthSchedule'
import { db, newId } from '../db/db'
import { deleteHealthScheduleRow, resetHealthSchedules, saveHealthScheduleRow } from '../db/farm'
import {
  ANIMAL_SPECIES,
  BATCH_SPECIES,
  type HealthScheduleBasis,
  type HealthScheduleRow,
  type HealthScheduleType,
  type Species,
} from '../db/types'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { useRole } from '../sync/role'
import { Field, Input, NumberInput, Select, Sheet } from './ui'

const SPECIES_ORDER: readonly Species[] = [
  ...ANIMAL_SPECIES.filter((x) => x !== 'other'),
  ...BATCH_SPECIES.filter((x) => x !== 'other'),
  'other',
]
const TYPES: HealthScheduleType[] = ['vaccine', 'deworm', 'treatment']
const BASES: HealthScheduleBasis[] = ['birth', 'entry', 'age']

/** One-line description of a row: "Vaccine · first at day 120 from birth · every 365 days". */
export function describeRow(r: HealthScheduleRow, t: Translate): string {
  const from =
    r.basis === 'birth'
      ? t('schedule.fromBirth')
      : r.basis === 'entry'
        ? t('schedule.fromEntry')
        : t('schedule.fromAge')
  const rep = r.repeatDays && r.repeatDays > 0 ? t('schedule.every', { n: r.repeatDays }) : t('schedule.once')
  return `${t(`health.${r.type}`)} · ${t('schedule.firstAt', { n: r.firstDueDays })} ${from} · ${rep}`
}

/** Settings card: the farm's health schedule rows grouped by species, with add, edit, delete and reset. */
export function HealthSchedulesCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const toast = useToast()
  const role = useRole()
  const [editing, setEditing] = useState<HealthScheduleRow | null>(null)
  const rows = schedulesFor(s.farm)
  const groups = schedulesBySpecies(rows, SPECIES_ORDER)
  const edited = s.farm.healthSchedules !== undefined
  const reset = async () => {
    if (!confirm(t('schedule.resetConfirm'))) return
    await resetHealthSchedules(db, role, s.farm.id)
    toast(t('settings.saved'))
  }
  const blank = (): HealthScheduleRow => ({
    id: newId(),
    species: 'goat',
    type: 'vaccine',
    name: '',
    firstDueDays: 30,
    basis: 'birth',
    repeatDays: 0,
  })
  return (
    <div className="card pad0 sched-card">
      <div style={{ padding: '14px 14px 0' }}>
        <h2>{t('schedule.title')}</h2>
        <p className="muted small" style={{ margin: '0 0 6px' }}>
          {t('schedule.hint')}
        </p>
      </div>
      {rows.length === 0 && (
        <p className="muted small" style={{ padding: '0 14px 10px', margin: 0 }}>
          {t('schedule.noRows')}
        </p>
      )}
      <ul className="list">
        {groups.map(([sp, list]) => (
          <li key={sp} className="sched-group">
            <div className="grow">
              <div className="group-head">{t(`species.${sp}`)}</div>
              {list.map((r) => (
                <div key={r.id} className="row between sched-row">
                  <div className="grow">
                    <div className="title">{r.name}</div>
                    <div className="meta">{describeRow(r, t)}</div>
                  </div>
                  <button className="btn" style={{ minHeight: 36 }} onClick={() => setEditing(r)}>
                    {t('common.edit')}
                  </button>
                </div>
              ))}
            </div>
          </li>
        ))}
        <li>
          <div className="btn-row grow">
            <button className="btn" onClick={() => setEditing(blank())}>
              {t('schedule.add')}
            </button>
            {edited && (
              <button className="btn" onClick={reset}>
                {t('schedule.reset')}
              </button>
            )}
          </div>
        </li>
      </ul>
      {editing && (
        <ScheduleSheet
          s={s}
          row={editing}
          isNew={!rows.some((r) => r.id === editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function ScheduleSheet({
  s,
  row,
  isNew,
  onClose,
}: {
  s: Snapshot
  row: HealthScheduleRow
  isNew: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const role = useRole()
  const [species, setSpecies] = useState<Species>(row.species)
  const [type, setType] = useState<HealthScheduleType>(row.type)
  const [name, setName] = useState(row.name)
  const [first, setFirst] = useState(String(row.firstDueDays))
  const [basis, setBasis] = useState<HealthScheduleBasis>(row.basis)
  const [repeat, setRepeat] = useState(row.repeatDays ? String(row.repeatDays) : '')
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()

  const save = () =>
    run(async () => {
      // db/farm.ts trims the name, rounds the days and stores a repeat of 0 as "once"; a missing name or first day is refused.
      const r = await saveHealthScheduleRow(db, role, s.farm, {
        id: row.id,
        species,
        type,
        name,
        firstDueDays: parseFloat(first),
        basis,
        repeatDays: parseFloat(repeat),
      })
      if (!r.ok) {
        setErr(t('schedule.needName'))
        return
      }
      toast(t('settings.saved'))
      onClose()
    })
  const remove = () =>
    run(async () => {
      if (!confirm(t('common.confirm'))) return
      await deleteHealthScheduleRow(db, role, s.farm, row.id)
      toast(t('settings.saved'))
      onClose()
    })

  return (
    <Sheet open onClose={onClose} title={isNew ? t('schedule.add') : t('schedule.edit')}>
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
          onChange={(e) => setName(e.target.value)}
          autoFocus
          placeholder={DEFAULT_HEALTH_SCHEDULES[0].name}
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
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" disabled={busy} onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  )
}
