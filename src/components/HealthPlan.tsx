import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import type { DueItem } from '../calc/health'
import { healthPlanFor, schedulesFor } from '../calc/healthSchedule'
import type { TargetType } from '../db/types'
import type { Translate } from '../i18n'
import { dateShort } from '../lib/format'
import { healthLogPath } from './HealthFields'

/**
 * "28 days late", "Today" or "in 3 days": the figure that decides whether the farmer acts today.
 * Shared with Home's due card (item 13) so the two lists read the same.
 */
export function dueText(t: Translate, d: DueItem): string {
  return d.status === 'overdue'
    ? `${-d.daysLeft} ${t('health.daysLate')}`
    : d.status === 'today'
      ? t('health.today')
      : `${t('health.inDays')} ${d.daysLeft} ${t('common.days')}`
}

/**
 * "Health plan" card on an animal or batch page: what the species schedule and manual reminders
 * say is due in the next 60 days, overdue first, each with a Log button that opens the health
 * sheet prefilled. Hidden for exited targets and for species without any schedule row.
 */
export function HealthPlanCard({ s, target }: { s: Snapshot; target: { type: 'animal' | 'batch'; id: string } }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const row =
    target.type === 'animal' ? s.animals.find((a) => a.id === target.id) : s.batches.find((b) => b.id === target.id)
  const active = row?.status === 'active'
  const items = useMemo(
    () => (active ? healthPlanFor(s, { type: target.type, id: target.id }) : []),
    [s, target.type, target.id, active],
  )
  if (!row || !active) return null
  const hasRows = schedulesFor(s.farm).some((r) => r.species === row.species)
  if (!hasRows && items.length === 0) return null
  const logTarget: { type: TargetType; id: string } = target
  return (
    <div className="card pad0 plan-card">
      <div className="row between" style={{ padding: '10px 14px 0' }}>
        <h2 style={{ margin: 0 }}>{t('schedule.plan')}</h2>
        <span className="muted small">{t('schedule.planHint')}</span>
      </div>
      {items.length === 0 ? (
        <p className="muted small" style={{ padding: '6px 14px 12px', margin: 0 }}>
          {t('schedule.planEmpty')}
        </p>
      ) : (
        <ul className="list">
          {items.map((d) => (
            <li key={d.log.id}>
              <div className="grow">
                <div className="title">{d.log.name}</div>
                {/* Same two-line shape as Home's Health due card. */}
                <div className="meta two-line">
                  <span className={'lead' + (d.status === 'soon' ? '' : ' neg')}>{dueText(t, d)}</span>
                  <span className="rest">
                    {t(`health.${d.log.type}`)} · {dateShort(d.dueDate)}
                    {d.source === 'log' && <span className="plan-src">{t('schedule.reminder')}</span>}
                  </span>
                </div>
              </div>
              {/* Log opens the full-screen health page (item 12) prefilled from this row. */}
              <button
                className="btn"
                style={{ minHeight: 36 }}
                onClick={() =>
                  nav(healthLogPath(logTarget), {
                    state: { prefill: { type: d.log.type, name: d.log.name, repeatDays: d.repeatDays } },
                  })
                }
              >
                {t('schedule.log')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
