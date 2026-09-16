import type { Snapshot } from './snapshot'
import type { HealthLog } from '../db/types'
import { daysBetween } from './dates'
import { allTargets } from './snapshot'
import { countOn } from './headcount'

export interface DueItem {
  log: HealthLog
  targetName: string
  dueDate: string
  /** Negative when overdue. */
  daysLeft: number
  status: 'overdue' | 'today' | 'soon'
  /** 'log' = a next-due date typed on a health log; 'schedule' = computed from the species schedule (calc/healthSchedule.ts). */
  source: 'log' | 'schedule'
  /** Interval to prefill "Repeat in" when the item is logged as done; 0 = none. */
  repeatDays: number
}

/** Days between a log's date and its next-due date; 0 when it has none. */
export function repeatDaysOf(log: Pick<HealthLog, 'date' | 'nextDueDate'>): number {
  return log.nextDueDate ? Math.max(0, daysBetween(log.date, log.nextDueDate)) : 0
}

/**
 * Health items that are due. For each target + type + name the latest log wins; if it carries a
 * next due date that is within `horizonDays` (or past), it is listed. Exited animals are skipped.
 */
export function dueHealthItems(s: Snapshot, horizonDays = 7): DueItem[] {
  const latest = new Map<string, HealthLog>()
  for (const h of s.healthLogs) {
    const k = `${h.targetType}:${h.targetId}:${h.type}:${h.name.trim().toLowerCase()}`
    const cur = latest.get(k)
    if (!cur || h.date > cur.date) latest.set(k, h)
  }
  const targets = allTargets(s)
  const names = new Map<string, string>()
  // Active targets only: on the day of a sale or a batch close, countOn still says the head count is on the farm.
  for (const t of targets)
    if (t.row.status === 'active' && countOn(s, t, s.today) > 0)
      names.set(`${t.type}:${t.row.id}`, t.type === 'animal' ? t.row.tagNo : t.row.name)
  for (const p of s.pens) names.set(`pen:${p.id}`, p.name)

  const out: DueItem[] = []
  for (const h of latest.values()) {
    if (!h.nextDueDate) continue
    const name = names.get(`${h.targetType}:${h.targetId}`)
    if (!name) continue
    const daysLeft = daysBetween(s.today, h.nextDueDate)
    if (daysLeft > horizonDays) continue
    out.push({
      log: h,
      targetName: name,
      dueDate: h.nextDueDate,
      daysLeft,
      status: daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : 'soon',
      source: 'log',
      repeatDays: repeatDaysOf(h),
    })
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}
