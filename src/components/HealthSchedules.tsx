import type { Translate } from '../i18n'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { healthScheduleName, schedulesBySpecies, schedulesFor } from '../calc/healthSchedule'
import { db } from '../db/db'
import { resetHealthSchedules } from '../db/farm'
import { ANIMAL_SPECIES, BATCH_SPECIES, type HealthScheduleRow, type Species } from '../db/types'
import { useToast } from '../hooks/useToast'
import { useRole } from '../sync/role'

const SPECIES_ORDER: readonly Species[] = [
  ...ANIMAL_SPECIES.filter((x) => x !== 'other'),
  ...BATCH_SPECIES.filter((x) => x !== 'other'),
  'other',
]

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

/**
 * Settings card: the farm's health schedule rows grouped by species, with add, edit and reset.
 * The row editor is a full-screen page (`/more/settings/schedule/new` and `…/:id`, item 12);
 * Add and Edit keep their place and their names and navigate there, and Delete lives on it.
 */
export function HealthSchedulesCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const role = useRole()
  const rows = schedulesFor(s.farm)
  const groups = schedulesBySpecies(rows, SPECIES_ORDER)
  const edited = s.farm.healthSchedules !== undefined
  const reset = async () => {
    if (!confirm(t('schedule.resetConfirm'))) return
    await resetHealthSchedules(db, role, s.farm.id)
    toast(t('settings.saved'))
  }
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
                    {/* A built-in name reads Tamil here; a row the farmer typed shows what they typed. */}
                    <div className="title">{healthScheduleName(r.name)}</div>
                    <div className="meta">{describeRow(r, t)}</div>
                  </div>
                  <button
                    className="btn"
                    style={{ minHeight: 36 }}
                    onClick={() => nav(`/more/settings/schedule/${r.id}`)}
                  >
                    {t('common.edit')}
                  </button>
                </div>
              ))}
            </div>
          </li>
        ))}
        <li>
          <div className="btn-row grow">
            <button className="btn" onClick={() => nav('/more/settings/schedule/new')}>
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
    </div>
  )
}
