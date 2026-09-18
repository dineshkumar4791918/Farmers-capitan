import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { addDays } from '../calc/dates'
import { allHealthDue } from '../calc/healthSchedule'
import type { Snapshot } from '../calc/snapshot'
import { dateShort } from '../lib/format'
import { dueText } from './HealthPlan'
import { healthLogPath } from './HealthFields'
import { RowBody } from './ui'

/** How many due rows Home shows before the count takes over (item 13). */
export const DUE_ROWS = 2

/**
 * Answer 2 of the morning screen: anything wrong or due today.
 *
 * Deaths first — a bird found dead is the one thing that cannot wait — then what the health
 * schedules say is due. The due list used to run to seventeen rows on the demo farm and pushed
 * everything else off the screen; it is now the two most urgent and a count that opens the rest.
 */

/** Deaths logged on an open batch since yesterday, one line per batch. */
export function DeathsCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  // One pass over batchEvents, which the snapshot already holds: cheap enough to do on every render.
  const rows = useMemo(() => {
    const since = addDays(s.today, -1)
    // Plants lost are counted the same way, but they are not a death overnight: the crop screen
    // shows them, and this card stays what it is (item 15).
    const open = new Map(s.batches.filter((b) => b.status === 'active' && b.kind !== 'crop').map((b) => [b.id, b]))
    const byBatch = new Map<string, number>()
    for (const e of s.batchEvents) {
      if (e.type !== 'died' || e.date < since || e.date > s.today || !open.has(e.batchId)) continue
      byBatch.set(e.batchId, (byBatch.get(e.batchId) ?? 0) + e.count)
    }
    return [...byBatch]
      .map(([id, count]) => ({ batch: open.get(id)!, count }))
      .sort((a, b) => b.count - a.count || a.batch.name.localeCompare(b.batch.name))
  }, [s])
  if (rows.length === 0) return null
  return (
    <div className="card pad0">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('home.deathsTitle')}
      </div>
      <ul className="list">
        {rows.map(({ batch, count }) => (
          <li key={batch.id} className="clickable due-death">
            <RowBody onClick={() => nav(`/batches/${batch.id}`)}>
              <div className="grow">
                <div className="title">{batch.name}</div>
                <div className="meta">{t('home.deaths', { count })}</div>
              </div>
              <span className="pill bad">{count}</span>
            </RowBody>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The two most urgent health items, with a count that opens the full list in place. */
export function HealthDueCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const due = useMemo(() => allHealthDue(s), [s])
  const [all, setAll] = useState(false)
  if (due.length === 0) return null
  const shown = all ? due : due.slice(0, DUE_ROWS)
  return (
    <div className="card pad0">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('health.due')} ({due.length})
      </div>
      <ul className="list">
        {shown.map((d) => (
          <li key={d.log.id}>
            <div className="grow">
              <div className="title">
                {d.targetName} · {d.log.name}
              </div>
              {/* Three facts, two lines (item 12): how late it is decides whether the
                  farmer acts today, so it leads; the kind and the date follow. */}
              <div className="meta two-line">
                <span className={'lead' + (d.status === 'soon' ? '' : ' neg')}>{dueText(t, d)}</span>
                <span className="rest">
                  {t(`health.${d.log.type}`)} · {dateShort(d.dueDate)}
                </span>
              </div>
            </div>
            {/* Done opens the health page prefilled: the kind, the medicine and the repeat
                the schedule row suggests travel as router state (item 12). */}
            <button
              className="btn"
              style={{ minHeight: 36 }}
              onClick={() =>
                nav(healthLogPath({ type: d.log.targetType, id: d.log.targetId }), {
                  state: { prefill: { type: d.log.type, name: d.log.name, repeatDays: d.repeatDays } },
                })
              }
            >
              {t('health.markDone')}
            </button>
          </li>
        ))}
      </ul>
      {due.length > DUE_ROWS && (
        <button type="button" className="btn ghost block" onClick={() => setAll(!all)}>
          {all ? t('home.showLess') : t('home.showAll', { count: due.length })}
        </button>
      )}
    </div>
  )
}
