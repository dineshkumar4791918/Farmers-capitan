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

import type { Batch, CropScheduleRow, CropType, FeedLog, OutputLog } from '../db/types'
import { categoryOf, isCropLot } from '../db/types'
import type { Snapshot } from './snapshot'
import { addDays, daysBetween } from './dates'
import { cropTypeOf, harvestsOf } from './crop'
import { countOn, penOn } from './headcount'

/** Horizon of the "Crop calendar" card on a lot's page, matching the health plan's. */
export const CROP_PLAN_HORIZON_DAYS = 60

export interface CropDueItem {
  /** `crop:<rowId>:<lotId>`: stable, so a React key and a "done" action can both use it. */
  id: string
  lot: Batch
  type?: CropType
  row: CropScheduleRow
  dueDate: string
  /** Negative when overdue. */
  daysLeft: number
  status: 'overdue' | 'today' | 'soon'
  /** Interval to prefill when the item is logged as done; 0 = none. */
  repeatDays: number
}

/** The rows of a lot's crop type, soonest first; none when the type has gone or has no calendar. */
export function cropSchedulesFor(s: Snapshot, lot: Pick<Batch, 'cropTypeId'>): CropScheduleRow[] {
  return [...(cropTypeOf(s, lot)?.schedules ?? [])].sort(
    (a, b) => a.firstDueDays - b.firstDueDays || a.name.localeCompare(b.name),
  )
}

/**
 * Input applications that close an 'apply' row: a feed log of an item in the row's category,
 * logged on the lot itself, or on the plot it was standing on that day while it was growing.
 * A row with no category is closed by any input at all.
 */
function lastApplication(s: Snapshot, lot: Batch, row: CropScheduleRow): FeedLog | undefined {
  const t = { type: 'batch' as const, row: lot }
  let last: FeedLog | undefined
  for (const l of s.feedLogs) {
    const item = s.feedItems.find((f) => f.id === l.feedItemId)
    if (row.category && (!item || categoryOf(item) !== row.category)) continue
    const mine =
      (l.targetType === 'batch' && l.targetId === lot.id) ||
      (l.targetType === 'pen' && penOn(s, t, l.date) === l.targetId && countOn(s, t, l.date) > 0)
    if (!mine) continue
    if (!last || l.date > last.date) last = l
  }
  return last
}

function lastHarvest(s: Snapshot, lot: Batch): OutputLog | undefined {
  const rows = harvestsOf(s, lot.id)
  return rows[rows.length - 1]
}

/**
 * When a row is next due for a lot: planting plus its first-due days when it has never been
 * done, else the last time plus its repeat. Undefined when it is done and does not repeat.
 */
export function nextCropDue(
  s: Snapshot,
  lot: Batch,
  row: CropScheduleRow,
): { dueDate: string; lastDate?: string } | undefined {
  const last = row.kind === 'harvest' ? lastHarvest(s, lot) : lastApplication(s, lot, row)
  if (!last) return { dueDate: addDays(lot.entryDate, Math.max(0, Math.round(row.firstDueDays))) }
  if (!(row.repeatDays && row.repeatDays > 0)) return undefined
  return { dueDate: addDays(last.date, Math.round(row.repeatDays)), lastDate: last.date }
}

/**
 * Everything the farm's crop calendars say is due within `horizonDays` (or already late),
 * soonest first. `only` limits it to one lot, which is what a lot's own card shows.
 */
export function cropDueItems(s: Snapshot, horizonDays = 7, only?: string): CropDueItem[] {
  const out: CropDueItem[] = []
  for (const lot of s.batches) {
    if (!isCropLot(lot) || lot.status !== 'active') continue
    if (only && lot.id !== only) continue
    const type = cropTypeOf(s, lot)
    for (const row of cropSchedulesFor(s, lot)) {
      if (!row.name.trim() || !(row.firstDueDays >= 0)) continue
      const next = nextCropDue(s, lot, row)
      if (!next) continue
      const daysLeft = daysBetween(s.today, next.dueDate)
      if (daysLeft > horizonDays) continue
      out.push({
        id: `crop:${row.id}:${lot.id}`,
        lot,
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
      a.lot.name.localeCompare(b.lot.name) ||
      a.row.name.localeCompare(b.row.name),
  )
}

/** One lot's calendar: everything due in the next CROP_PLAN_HORIZON_DAYS days, overdue first. */
export function cropPlanFor(s: Snapshot, lotId: string, horizonDays = CROP_PLAN_HORIZON_DAYS): CropDueItem[] {
  return cropDueItems(s, horizonDays, lotId)
}
