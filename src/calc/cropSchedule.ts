// A crop's calendar (docs/PRODUCT_PLAN.md item 15): what a season needs next, and when.
//
// The same engine as the health schedules of item 8, in the same shape, for the same reason: a
// farmer does not want a list of rules, they want the two things that are late this morning.
// A crop type carries rows ("top dressing at day 25, then every 30", "harvest at day 105"); a
// row is due `firstDueDays` after planting, and after that `repeatDays` after the last time it
// was actually done. A row with no repeat drops off the list once it is done.
//
// What counts as done is a log the farmer was going to write anyway, so nothing has to be
// ticked twice:
//
//   apply    a feed log of an input in the row's category, on the lot or on the plot it is
//            growing on. "Manure" is closed by spreading manure, not by saying it was spread.
//   harvest  a harvest log on the lot.

import type { CropScheduleRow, CropType, FeedLog, OutputLog } from '../db/types'
import { categoryOf, isCropBatch, isGrove, isTree } from '../db/types'
import type { Snapshot, Target } from './snapshot'
import { addDays, daysBetween, maxDate } from './dates'
import { cropTypeOf, harvestsFor } from './crop'
import { countOn, penOn } from './headcount'

/** Horizon of the "Crop calendar" card on a lot's page, matching the health plan's. */
export const CROP_PLAN_HORIZON_DAYS = 60

export interface CropDueItem {
  /** `crop:<rowId>:<lotId>`: stable, so a React key and a "done" action can both use it. */
  id: string
  /** The season, grove or tagged palm the row is due on. */
  lot: Target['row']
  /** Which table it lives in, so the screens know where to send the farmer. */
  targetType: Target['type']
  type?: CropType
  row: CropScheduleRow
  dueDate: string
  /** Negative when overdue. */
  daysLeft: number
  status: 'overdue' | 'today' | 'soon'
  /** Interval to prefill when the item is logged as done; 0 = none. */
  repeatDays: number
}

/** The rows of a crop's type, soonest first; none when the type has gone or has no calendar. */
export function cropSchedulesFor(s: Snapshot, lot: { cropTypeId?: string }): CropScheduleRow[] {
  return [...(cropTypeOf(s, lot)?.schedules ?? [])].sort(
    (a, b) => a.firstDueDays - b.firstDueDays || a.name.localeCompare(b.name),
  )
}

/**
 * Input applications that close an 'apply' row: a feed log of an item in the row's category,
 * logged on the lot itself, or on the plot it was standing on that day while it was growing.
 * A row with no category is closed by any input at all.
 */
function lastApplication(s: Snapshot, t: Target, row: CropScheduleRow): FeedLog | undefined {
  let last: FeedLog | undefined
  for (const l of s.feedLogs) {
    const item = s.feedItems.find((f) => f.id === l.feedItemId)
    if (row.category && (!item || categoryOf(item) !== row.category)) continue
    const mine =
      (l.targetType === t.type && l.targetId === t.row.id) ||
      (l.targetType === 'pen' && penOn(s, t, l.date) === l.targetId && countOn(s, t, l.date) > 0)
    if (!mine) continue
    if (!last || l.date > last.date) last = l
  }
  return last
}

function lastHarvest(s: Snapshot, t: Target): OutputLog | undefined {
  const rows = harvestsFor(s, t.type, t.row.id)
  return rows[rows.length - 1]
}

/** A grove or a tagged palm: a crop that does not end, whose calendar is a cycle rather than a countdown. */
const isStanding = (t: Target): boolean => (t.type === 'animal' ? isTree(t.row) : isGrove(t.row))

/**
 * When a row is next due: planting plus its first-due days when it has never been done, else the
 * last time plus its repeat. Undefined when it is done and does not repeat.
 *
 * A standing crop counts from the day it started bearing rather than the day it was planted, and
 * never reports a first round as years overdue. A coconut grove planted in 2018 and entered into
 * the app today has picked hundreds of rounds nobody recorded; saying "1,400 days late" would be
 * arithmetic, not information. Until the first round is logged such a row reads as due now, and
 * from then on it follows its repeat like any other.
 */
export function nextCropDue(
  s: Snapshot,
  t: Target,
  row: CropScheduleRow,
): { dueDate: string; lastDate?: string } | undefined {
  const last = row.kind === 'harvest' ? lastHarvest(s, t) : lastApplication(s, t, row)
  if (!last) {
    const basis = isStanding(t) ? (t.row.bearingFrom ?? t.row.entryDate) : t.row.entryDate
    const due = addDays(basis, Math.max(0, Math.round(row.firstDueDays)))
    return { dueDate: isStanding(t) ? maxDate(due, s.today) : due }
  }
  if (!(row.repeatDays && row.repeatDays > 0)) return undefined
  return { dueDate: addDays(last.date, Math.round(row.repeatDays)), lastDate: last.date }
}

/**
 * Everything the farm's crop calendars say is due within `horizonDays` (or already late),
 * soonest first. `only` limits it to one lot, which is what a lot's own card shows.
 */
export function cropDueItems(s: Snapshot, horizonDays = 7, only?: string): CropDueItem[] {
  const out: CropDueItem[] = []
  // Seasons, groves and tagged palms alike: three things to log against, one calendar engine.
  const targets: Target[] = [
    ...s.batches.filter(isCropBatch).map((row) => ({ type: 'batch' as const, row })),
    ...s.animals.filter(isTree).map((row) => ({ type: 'animal' as const, row })),
  ]
  for (const t of targets) {
    if (t.row.status !== 'active') continue
    if (only && t.row.id !== only) continue
    const type = cropTypeOf(s, t.row)
    for (const row of cropSchedulesFor(s, t.row)) {
      if (!row.name.trim() || !(row.firstDueDays >= 0)) continue
      const next = nextCropDue(s, t, row)
      if (!next) continue
      const daysLeft = daysBetween(s.today, next.dueDate)
      if (daysLeft > horizonDays) continue
      out.push({
        id: `crop:${row.id}:${t.row.id}`,
        lot: t.row,
        targetType: t.type,
        type,
        row,
        dueDate: next.dueDate,
        daysLeft,
        status: daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : 'soon',
        repeatDays: row.repeatDays ?? 0,
      })
    }
  }
  return out.sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      cropName(a).localeCompare(cropName(b)) ||
      a.row.name.localeCompare(b.row.name),
  )
}

/** What a due row is against: a season or grove's name, or a palm's tag. */
export function cropName(d: Pick<CropDueItem, 'lot' | 'targetType'>): string {
  return d.targetType === 'animal' ? (d.lot as { tagNo: string }).tagNo : (d.lot as { name: string }).name
}

/** One lot's calendar: everything due in the next CROP_PLAN_HORIZON_DAYS days, overdue first. */
export function cropPlanFor(s: Snapshot, lotId: string, horizonDays = CROP_PLAN_HORIZON_DAYS): CropDueItem[] {
  return cropDueItems(s, horizonDays, lotId)
}
