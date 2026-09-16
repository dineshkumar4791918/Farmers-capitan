import type { Snapshot, Target } from './snapshot'
import type { BatchCountEvent, PenMove } from '../db/types'
import { eachDay, inclusiveDays, maxDate, minDate } from './dates'

/**
 * Rows grouped by a key, cached on the array itself. The functions below are called thousands
 * of times per summary (allocateFeed asks for every target's pen on every log's date), so each
 * call must not rescan every pen move or batch event on the farm. A snapshot's arrays are never
 * changed in place (the live query builds new ones), so the grouping is rebuilt only for a new
 * array, or if an array did grow.
 */
interface Grouped {
  length: number
  byKey: Map<string, unknown[]>
}
const groups = new WeakMap<object, Grouped>()
function grouped<T>(rows: T[], keyOf: (row: T) => string): Map<string, T[]> {
  let g = groups.get(rows)
  if (!g || g.length !== rows.length) {
    const byKey = new Map<string, T[]>()
    for (const r of rows) {
      const k = keyOf(r)
      const list = byKey.get(k)
      if (list) list.push(r)
      else byKey.set(k, [r])
    }
    g = { length: rows.length, byKey }
    groups.set(rows, g)
  }
  return g.byKey as Map<string, T[]>
}
const NONE: never[] = []

/** Pen moves of a target id, in snapshot order (callers still check targetType; ids are not shared across types in practice). */
function movesOf(s: Snapshot, t: Target): PenMove[] {
  return grouped(s.penMoves, (m) => m.targetId).get(t.row.id) ?? NONE
}

/** A batch's count events, in snapshot order. */
export function batchEventsOf(s: Snapshot, batchId: string): BatchCountEvent[] {
  return grouped(s.batchEvents, (e) => e.batchId).get(batchId) ?? NONE
}

/** Last date the target is counted on the farm (today if still there). */
export function lastDayOnFarm(t: Target, today: string): string {
  if (t.type === 'animal') {
    return t.row.exitDate && t.row.status !== 'active' ? t.row.exitDate : today
  }
  return t.row.closedDate && t.row.status === 'closed' ? t.row.closedDate : today
}

export function daysOnFarm(t: Target, today: string): number {
  return inclusiveDays(t.row.entryDate, lastDayOnFarm(t, today))
}

/** Head count of a target on a given date. Animals are 0 or 1; batches use their count events. */
export function countOn(s: Snapshot, t: Target, date: string): number {
  if (date < t.row.entryDate) return 0
  if (date > lastDayOnFarm(t, s.today)) return 0
  if (t.type === 'animal') return 1
  let n = t.row.initialCount
  for (const e of batchEventsOf(s, t.row.id)) {
    if (e.date > date) continue
    if (e.type === 'added') n += e.count
    else n -= e.count
  }
  return n > 0 ? n : 0
}

/** Current count for a batch (as of today). */
export function currentCount(s: Snapshot, t: Target): number {
  return countOn(s, t, s.today)
}

export function speciesWeight(s: Snapshot, t: Target): number {
  return s.farm.speciesWeights[t.row.species] ?? 1
}

/** Head-days of a target within [from, to], inclusive. */
export function headDays(s: Snapshot, t: Target, from: string, to: string): number {
  const start = maxDate(from, t.row.entryDate)
  const end = minDate(to, lastDayOnFarm(t, s.today))
  if (end < start) return 0
  if (t.type === 'animal') return inclusiveDays(start, end)
  let total = 0
  for (const d of eachDay(start, end)) total += countOn(s, t, d)
  return total
}

export function weightedHeadDays(s: Snapshot, t: Target, from: string, to: string): number {
  return headDays(s, t, from, to) * speciesWeight(s, t)
}

/** Pen the target was in on a date, reconstructed from pen moves; falls back to the current pen. */
export function penOn(s: Snapshot, t: Target, date: string): string | undefined {
  let first: PenMove | undefined
  let latest: PenMove | undefined
  for (const m of movesOf(s, t)) {
    if (m.targetType !== t.type) continue
    if (!first || m.date < first.date) first = m
    if (m.date <= date && (!latest || m.date > latest.date)) latest = m
  }
  if (latest) return latest.penId
  if (first) return first.fromPenId
  return t.row.penId
}

/** Targets housed in a pen on a date that are on the farm that day. */
export function targetsInPenOn(s: Snapshot, penId: string, date: string, targets: Target[]): Target[] {
  return targets.filter((t) => penOn(s, t, date) === penId && countOn(s, t, date) > 0)
}

/** Weighted head-days a target spent in a pen within [from, to]. */
export function weightedHeadDaysInPen(s: Snapshot, t: Target, penId: string, from: string, to: string): number {
  const start = maxDate(from, t.row.entryDate)
  const end = minDate(to, lastDayOnFarm(t, s.today))
  if (end < start) return 0
  let total = 0
  for (const d of eachDay(start, end)) if (penOn(s, t, d) === penId) total += countOn(s, t, d)
  return total * speciesWeight(s, t)
}
