import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { cropDueItems, cropName, cropPlanFor, cropSchedulesFor, type CropDueItem } from '../calc/cropSchedule'
import { cropTypeName } from '../calc/crop'
import type { Translate } from '../i18n'
import { dateShort } from '../lib/format'
import { RowBody } from './ui'

/** "28 days late", "Today" or "in 3 days" — the same words the health items use. */
export function cropDueText(t: Translate, d: CropDueItem): string {
  return d.status === 'overdue'
    ? `${-d.daysLeft} ${t('health.daysLate')}`
    : d.status === 'today'
      ? t('health.today')
      : `${t('health.inDays')} ${d.daysLeft} ${t('common.days')}`
}

/** Where a due item is done: a harvest opens the lot, an application opens the input log. */
export function cropDuePath(d: CropDueItem): string {
  const path = d.targetType === 'animal' ? `/palms/${d.lot.id}` : `/crops/${d.lot.id}`
  return d.row.kind === 'harvest' ? `${path}?do=harvest` : `/log?target=${d.targetType}:${d.lot.id}`
}

/** How many rows Home shows before the count takes over, matching the health card. */
export const CROP_DUE_ROWS = 2

/** Home's crop card (item 15): what the calendars say is due, most urgent first. */
export function CropDueCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const due = useMemo(() => cropDueItems(s), [s])
  if (due.length === 0) return null
  const shown = due.slice(0, CROP_DUE_ROWS)
  return (
    <div className="card pad0 crop-due">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('crops.due')} ({due.length})
      </div>
      <ul className="list">
        {shown.map((d) => (
          <li key={d.id}>
            <div className="grow">
              <div className="title">
                {cropName(d)} · {d.row.name}
              </div>
              <div className="meta two-line">
                <span className={'lead' + (d.status === 'soon' ? '' : ' neg')}>{cropDueText(t, d)}</span>
                <span className="rest">
                  {t(d.row.kind === 'harvest' ? 'crops.harvest' : 'crops.apply')} · {dateShort(d.dueDate)}
                </span>
              </div>
            </div>
            <button className="btn" style={{ minHeight: 36 }} onClick={() => nav(cropDuePath(d))}>
              {t('health.markDone')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The "Crop calendar" card on a lot's page: the next 60 days, overdue first. */
export function CropPlanCard({
  s,
  lotId,
  targetType = 'batch',
  onHarvest,
}: {
  s: Snapshot
  lotId: string
  /** 'animal' for a tagged palm, whose calendar is its crop type's like any other (item 16). */
  targetType?: 'animal' | 'batch'
  onHarvest: () => void
}) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const lot = targetType === 'animal' ? s.animals.find((a) => a.id === lotId) : s.batches.find((b) => b.id === lotId)
  const active = lot?.status === 'active'
  const items = useMemo(() => (active ? cropPlanFor(s, lotId) : []), [s, lotId, active])
  if (!lot || !active) return null
  if (cropSchedulesFor(s, lot).length === 0 && items.length === 0) return null
  return (
    <div className="card pad0 plan-card crop-plan">
      <div className="row between" style={{ padding: '10px 14px 0' }}>
        <h2 style={{ margin: 0 }}>{t('crops.plan')}</h2>
        <span className="muted small">{cropTypeName(items[0]?.type, s.farm.language) || t('schedule.planHint')}</span>
      </div>
      {items.length === 0 ? (
        <p className="muted small" style={{ padding: '6px 14px 12px', margin: 0 }}>
          {t('crops.planEmpty')}
        </p>
      ) : (
        <ul className="list">
          {items.map((d) => (
            <li key={d.id}>
              <RowBody>
                <div className="grow">
                  <div className="title">{d.row.name}</div>
                  <div className="meta two-line">
                    <span className={'lead' + (d.status === 'soon' ? '' : ' neg')}>{cropDueText(t, d)}</span>
                    <span className="rest">
                      {t(d.row.kind === 'harvest' ? 'crops.harvest' : 'crops.apply')} · {dateShort(d.dueDate)}
                    </span>
                  </div>
                </div>
                <button
                  className="btn"
                  style={{ minHeight: 36 }}
                  onClick={() =>
                    d.row.kind === 'harvest' ? onHarvest() : nav(`/log?target=${d.targetType}:${d.lot.id}`)
                  }
                >
                  {t('schedule.log')}
                </button>
              </RowBody>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
