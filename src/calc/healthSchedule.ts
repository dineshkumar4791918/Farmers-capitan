import type { Farm, HealthLog, HealthScheduleRow, Species } from '../db/types'
import type { Snapshot, Target } from './snapshot'
import i18n, { type TranslationKey } from '../i18n'
import { addDays, daysBetween } from './dates'
import { allTargets } from './snapshot'
import { countOn, penOn } from './headcount'
import { dueHealthItems, type DueItem } from './health'

/** Horizon of the "Health plan" card on the animal and batch pages. */
export const PLAN_HORIZON_DAYS = 60

/**
 * Built-in schedules, used when the farm has none saved. Starting points only: the farmer edits
 * them in Settings to match the vet's advice. Names are matched case-insensitively against the
 * health log's name, so the "Done" flow (which prefills the name) closes the loop.
 */
export const DEFAULT_HEALTH_SCHEDULES: HealthScheduleRow[] = [
  ...(['goat', 'sheep'] as const).flatMap((species): HealthScheduleRow[] => [
    { id: `${species}-ppr`, species, type: 'vaccine', name: 'PPR', firstDueDays: 120, basis: 'birth', repeatDays: 365 },
    {
      id: `${species}-et`,
      species,
      type: 'vaccine',
      name: 'Enterotoxaemia',
      firstDueDays: 90,
      basis: 'birth',
      repeatDays: 180,
    },
    {
      id: `${species}-deworm`,
      species,
      type: 'deworm',
      name: 'Deworming',
      firstDueDays: 30,
      basis: 'birth',
      repeatDays: 90,
    },
  ]),
  ...(['cow', 'buffalo'] as const).flatMap((species): HealthScheduleRow[] => [
    { id: `${species}-fmd`, species, type: 'vaccine', name: 'FMD', firstDueDays: 120, basis: 'birth', repeatDays: 180 },
    {
      id: `${species}-deworm`,
      species,
      type: 'deworm',
      name: 'Deworming',
      firstDueDays: 90,
      basis: 'birth',
      repeatDays: 90,
    },
  ]),
  { id: 'chicken-nd-lasota', species: 'chicken', type: 'vaccine', name: 'ND Lasota', firstDueDays: 7, basis: 'age' },
  { id: 'chicken-ibd', species: 'chicken', type: 'vaccine', name: 'IBD', firstDueDays: 14, basis: 'age' },
  { id: 'chicken-nd-booster', species: 'chicken', type: 'vaccine', name: 'ND booster', firstDueDays: 21, basis: 'age' },
]

const plain = (name: string) => name.trim().toLowerCase()

/**
 * Tamil for the built-in names above. The stored name never changes: it is what the farm row
 * carries, what a phone that has never seen this build wrote, and what the cloud already holds.
 * Only what is drawn on the screen is translated, and only for a row still carrying a built-in
 * name — a row the farmer typed or edited shows exactly what they typed, in any language.
 */
const BUILTIN_NAME_KEYS: Record<string, TranslationKey> = {
  ppr: 'schedule.namePpr',
  enterotoxaemia: 'schedule.nameEt',
  deworming: 'schedule.nameDeworm',
  fmd: 'schedule.nameFmd',
  'nd lasota': 'schedule.nameNdLasota',
  ibd: 'schedule.nameIbd',
  'nd booster': 'schedule.nameNdBooster',
}

const LANGUAGES = ['en', 'ta'] as const

/**
 * Every rendering of a built-in name, in every language, back to the stored English one.
 * Built once; the tables are compiled into the bundle, so no language ever arrives later.
 */
let aliases: Map<string, string> | undefined
function aliasesOf(): Map<string, string> {
  if (!aliases) {
    const m = new Map<string, string>()
    for (const [stored, key] of Object.entries(BUILTIN_NAME_KEYS)) {
      m.set(stored, stored)
      for (const lng of LANGUAGES) m.set(plain(i18n.t(key, { lng })), stored)
    }
    aliases = m
  }
  return aliases
}

/**
 * The key a name is matched by: a built-in name in any language collapses to the stored English
 * one, anything else to itself, trimmed and lower-cased. This is what closes a schedule row when
 * a health log is saved, so a log written from a Tamil prefill closes the row it came from, a log
 * written in English before this change still closes it, and the two never split into two rows.
 */
export function canonicalHealthName(name: string): string {
  const p = plain(name)
  return aliasesOf().get(p) ?? p
}

/** A schedule row's name as it should be read on the screen: translated when it is still a built-in. */
export function healthScheduleName(name: string): string {
  const key = BUILTIN_NAME_KEYS[canonicalHealthName(name)]
  return key ? i18n.t(key) : name
}

/** The farm's schedule rows: what is saved, or the defaults when nothing has been saved yet. */
export function schedulesFor(farm: Pick<Farm, 'healthSchedules'>): HealthScheduleRow[] {
  return farm.healthSchedules ?? DEFAULT_HEALTH_SCHEDULES
}

/** Rows grouped by species, in the order the species appear in `order`, then any others; each group sorted by first due day. */
export function schedulesBySpecies(
  rows: HealthScheduleRow[],
  order: readonly Species[],
): [Species, HealthScheduleRow[]][] {
  const groups = new Map<Species, HealthScheduleRow[]>()
  for (const sp of order) if (rows.some((r) => r.species === sp)) groups.set(sp, [])
  for (const r of rows) {
    const g = groups.get(r.species) ?? []
    g.push(r)
    groups.set(r.species, g)
  }
  for (const g of groups.values()) g.sort((a, b) => a.firstDueDays - b.firstDueDays || a.name.localeCompare(b.name))
  return [...groups.entries()]
}

/**
 * The date a row counts from for a target. Animals: birth and age use the date of birth, falling
 * back to the entry date; entry uses the entry date. Batches: entry uses the entry date; birth and
 * age count from the hatch date, the entry date less the age at arrival.
 */
export function basisDate(t: Target, basis: HealthScheduleRow['basis']): string {
  if (basis === 'entry') return t.row.entryDate
  if (t.type === 'animal') return t.row.dob || t.row.entryDate
  return addDays(t.row.entryDate, -(t.row.ageAtArrivalDays ?? 0))
}

/**
 * Latest health log for a target with this type and name: logged on the target itself, or on the
 * pen it was in that day while it was on the farm (a pen log from before the animal arrived, or
 * before it was born, is somebody else's treatment).
 */
function lastMatchingLog(s: Snapshot, t: Target, row: Pick<HealthScheduleRow, 'type' | 'name'>): HealthLog | undefined {
  const name = canonicalHealthName(row.name)
  let last: HealthLog | undefined
  for (const h of s.healthLogs) {
    if (h.type !== row.type || canonicalHealthName(h.name) !== name) continue
    const mine =
      (h.targetType === t.type && h.targetId === t.row.id) ||
      (h.targetType === 'pen' && penOn(s, t, h.date) === h.targetId && countOn(s, t, h.date) > 0)
    if (!mine) continue
    if (!last || h.date > last.date) last = h
  }
  return last
}

/**
 * Due date of a schedule row for a target: basis + first due days when nothing matching was ever
 * logged, else last log + repeat. Undefined when it is done and does not repeat, or when the last
 * log carries its own next-due date (a manual reminder, listed by dueHealthItems instead).
 */
export function nextDueFor(
  s: Snapshot,
  t: Target,
  row: HealthScheduleRow,
): { dueDate: string; last?: HealthLog } | undefined {
  const last = lastMatchingLog(s, t, row)
  if (!last) return { dueDate: addDays(basisDate(t, row.basis), row.firstDueDays) }
  if (last.nextDueDate) return undefined
  if (!(row.repeatDays && row.repeatDays > 0)) return undefined
  return { dueDate: addDays(last.date, row.repeatDays), last }
}

/**
 * Items the species schedules say are due for every active animal and batch: overdue, or due
 * within `horizonDays`. Each carries a synthetic health log (id `schedule:<row>:<type>:<target>`)
 * so it can be listed and marked done exactly like a manual reminder. `only` limits it to one target.
 */
export function scheduledHealthItems(
  s: Snapshot,
  horizonDays = 7,
  only?: { type: Target['type']; id: string },
): DueItem[] {
  const rows = schedulesFor(s.farm)
  if (rows.length === 0) return []
  const out: DueItem[] = []
  for (const t of allTargets(s)) {
    if (only && (t.type !== only.type || t.row.id !== only.id)) continue
    // Active targets only: on the day of a sale or a batch close, countOn still says the head count is on the farm.
    if (t.row.status !== 'active' || countOn(s, t, s.today) <= 0) continue
    const targetName = t.type === 'animal' ? t.row.tagNo : t.row.name
    for (const row of rows) {
      if (row.species !== t.row.species || !row.name.trim() || !(row.firstDueDays >= 0)) continue
      const next = nextDueFor(s, t, row)
      if (!next) continue
      const daysLeft = daysBetween(s.today, next.dueDate)
      if (daysLeft > horizonDays) continue
      const log: HealthLog = {
        id: `schedule:${row.id}:${t.type}:${t.row.id}`,
        farmId: s.farm.id,
        date: next.last?.date ?? basisDate(t, row.basis),
        targetType: t.type,
        targetId: t.row.id,
        type: row.type,
        // What Home, the Health plan and the prefill they open show. Translated for a built-in row;
        // canonicalHealthName maps it back, so the log the farmer saves still closes this row.
        name: healthScheduleName(row.name.trim()),
        cost: 0,
        nextDueDate: next.dueDate,
      }
      out.push({
        log,
        targetName,
        dueDate: next.dueDate,
        daysLeft,
        status: daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : 'soon',
        source: 'schedule',
        repeatDays: row.repeatDays ?? 0,
      })
    }
  }
  return out
}

const itemKey = (d: DueItem) => `${d.log.targetType}:${d.log.targetId}:${d.log.type}:${canonicalHealthName(d.log.name)}`

/**
 * Manual reminders (dueHealthItems) and schedule items in one list sorted by due date. A schedule
 * item is dropped when a reminder already covers the same target, type and name.
 */
export function allHealthDue(s: Snapshot, horizonDays = 7, only?: { type: Target['type']; id: string }): DueItem[] {
  const manual = dueHealthItems(s, horizonDays).filter(
    (d) => !only || (d.log.targetType === only.type && d.log.targetId === only.id),
  )
  const covered = new Set(manual.map(itemKey))
  const scheduled = scheduledHealthItems(s, horizonDays, only).filter((d) => !covered.has(itemKey(d)))
  return [...manual, ...scheduled].sort(
    (a, b) =>
      a.dueDate.localeCompare(b.dueDate) ||
      a.targetName.localeCompare(b.targetName) ||
      a.log.name.localeCompare(b.log.name),
  )
}

/** The "Health plan" of one animal or batch: everything due in the next PLAN_HORIZON_DAYS days, overdue first. */
export function healthPlanFor(
  s: Snapshot,
  target: { type: Target['type']; id: string },
  horizonDays = PLAN_HORIZON_DAYS,
): DueItem[] {
  return allHealthDue(s, horizonDays, target)
}
