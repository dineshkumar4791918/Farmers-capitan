import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import type { DueItem } from '../calc/health'
import { healthPlanFor, schedulesFor } from '../calc/healthSchedule'
import type { TargetType } from '../db/types'
import { dateShort } from '../lib/format'
import { HealthSheet } from './sheets'

/**
 * "Health plan" card on an animal or batch page: what the species schedule and manual reminders
 * say is due in the next 60 days, overdue first, each with a Log button that opens the health
 * sheet prefilled. Hidden for exited targets and for species without any schedule row.
 */
export function HealthPlanCard({ s, target }: { s: Snapshot; target: { type: 'animal' | 'batch'; id: string } }) {
  const { t } = useTranslation()
  const [doing, setDoing] = useState<DueItem | null>(null)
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
  const dueText = (d: DueItem) =>
    d.status === 'overdue'
      ? `${-d.daysLeft} ${t('health.daysLate')}`
      : d.status === 'today'
        ? t('health.today')
        : `${t('health.inDays')} ${d.daysLeft} ${t('common.days')}`
  const sheetTarget: { type: TargetType; id: string } = target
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
                <div className="meta">
                  {t(`health.${d.log.type}`)} · <span className={d.status === 'soon' ? '' : 'neg'}>{dueText(d)}</span> ·{' '}
                  {dateShort(d.dueDate)}
                  {d.source === 'log' && <span className="plan-src">{t('schedule.reminder')}</span>}
                </div>
              </div>
              <button className="btn" style={{ minHeight: 36 }} onClick={() => setDoing(d)}>
                {t('schedule.log')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {doing && (
        <HealthSheet
          s={s}
          target={sheetTarget}
          open
          onClose={() => setDoing(null)}
          prefill={{ type: doing.log.type, name: doing.log.name, repeatDays: doing.repeatDays }}
        />
      )}
    </div>
  )
}
