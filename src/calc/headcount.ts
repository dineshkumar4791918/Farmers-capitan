import type { Snapshot, Target } from './snapshot'
import type { AreaUnit, BatchCountEvent, PenMove } from '../db/types'
import { isCropLot, isGrove } from '../db/types'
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

/**
 * Whether the target is still on the farm *now*, as a screen means it: an animal that has been
 * exited, or a batch that has been closed, has gone — from the moment it is recorded, not from
 * the day after.
 *
 * This is deliberately not `countOn(s, t, s.today) > 0`. `countOn` answers the costing question
 * ("how many head were here on this date"), and for the exit day itself the answer is genuinely
 * one: the goat sold this morning ate this morning's feed, so the head-days that split shared
 * costs must still count it. A farmer looking at a pen is asking a different question — who is
 * standing in it — and expects the count to drop the moment the animal leaves. The two answers
 * differ only on the exit day, which is exactly the day the owner was looking at (item 14,
 * fault 3). `penOccupants` in src/db/pens.ts, `dueHealthItems` and the health schedule already
 * take the status this way.
 */
export function isOnFarmNow(t: Target): boolean {
  return t.row.status === 'active'
}

/** Head count of a target right now: 0 once it is exited or closed, however the exit is dated. */
export function headsNow(s: Snapshot, t: Target): number {
  return isOnFarmNow(t) ? countOn(s, t, s.today) : 0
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

/**
 * Whether the target is a season of a crop (item 15) — not a grove and not a tagged tree.
 *
 * A season shares a plot's costs by area, because its plant count is arbitrary: a farmer
 * plants two acres of groundnut, not eighteen thousand seeds. A grove and a tagged palm fall
 * through to `countOn` below and so share by palm-days (item 16), which is what a farmer means
 * when two groves stand on one plot and the water bill arrives. A grove given an area shares by
 * that area instead (sharesByArea), so a banana or a fodder planting under the palms and the
 * grove above it split the water by the land each takes rather than by plants against palms.
 */
export function isCropTarget(t: Target): boolean {
  return t.type === 'batch' && isCropLot(t.row)
}

/** Whether a target shares a plot's costs by land: every season, and a grove that was given an area. */
export function sharesByArea(t: Target): boolean {
  if (t.type !== 'batch') return false
  if (isCropLot(t.row)) return true
  return isGrove(t.row) && inAcres(t.row.areaPlanted, t.row.areaUnit) > 0
}

/** An area in acres; a cent is a hundredth of an acre. */
export function inAcres(area: number | undefined, unit: AreaUnit | undefined): number {
  if (!(area && area > 0)) return 0
  return unit === 'cent' ? area / 100 : area
}

/**
 * What a target counts as when a cost is shared out on a given day.
 *
 * For a herd or a flock that is the head count, as it always was: two goats in a shed eat twice
 * as much of it as one. For a season of a crop it is the acres planted, because that is what
 * decides how much of a field's ploughing, water or fertiliser a crop drew — a groundnut lot of
 * twenty thousand plants and a brinjal lot of two hundred on the same plot are not in a ten to
 * one relationship, their areas are. A lot planted without an area counts as one, so two such
 * lots on a plot split its costs evenly rather than not at all.
 */
export function costShareOn(s: Snapshot, t: Target, date: string): number {
  if (!sharesByArea(t)) return countOn(s, t, date)
  if (countOn(s, t, date) <= 0) return 0
  const row = t.row as { areaPlanted?: number; areaUnit?: AreaUnit }
  return inAcres(row.areaPlanted, row.areaUnit) || 1
}

/** Cost-share days of a target within [from, to], inclusive: head-days for animals, acre-days for a crop. */
export function costShareDays(s: Snapshot, t: Target, from: string, to: string): number {
  if (!sharesByArea(t)) return headDays(s, t, from, to)
  const start = maxDate(from, t.row.entryDate)
  const end = minDate(to, lastDayOnFarm(t, s.today))
  if (end < start) return 0
  let total = 0
  for (const d of eachDay(start, end)) total += costShareOn(s, t, d)
  return total
}

export function weightedHeadDays(s: Snapshot, t: Target, from: string, to: string): number {
  return costShareDays(s, t, from, to) * speciesWeight(s, t)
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

/** Targets housed in a pen on a date that are on the farm that day. Costing view: see `countOn`. */
export function targetsInPenOn(s: Snapshot, penId: string, date: string, targets: Target[]): Target[] {
  return targets.filter((t) => penOn(s, t, date) === penId && countOn(s, t, date) > 0)
}

/**
 * Targets standing in a pen right now — the display counterpart of `targetsInPenOn`, used by the
 * Log and Pens screens. An animal exited today is out of it at once; `targetsInPenOn` still has
 * it for today, because today's shared costs are still partly its own.
 */
export function targetsInPenNow(s: Snapshot, penId: string, targets: Target[]): Target[] {
  return targets.filter((t) => headsNow(s, t) > 0 && penOn(s, t, s.today) === penId)
}

/** Weighted cost-share days a target spent in a pen or on a plot within [from, to]. */
export function weightedHeadDaysInPen(s: Snapshot, t: Target, penId: string, from: string, to: string): number {
  const start = maxDate(from, t.row.entryDate)
  const end = minDate(to, lastDayOnFarm(t, s.today))
  if (end < start) return 0
  let total = 0
  for (const d of eachDay(start, end)) if (penOn(s, t, d) === penId) total += costShareOn(s, t, d)
  return total * speciesWeight(s, t)
}
