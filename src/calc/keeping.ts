// What the farm's own raw material cost to produce (docs/PRODUCT_PLAN.md item 22), so a batch of
// paneer can be charged for the litres that went into it.
//
//   milk, eggs   the cost of keeping the herd or the flocks over the 28 days ending on the batch
//                (feed, health, expenses and their share of the farm's) ÷ what they gave in those
//                days. The whole dairy herd, dry cows and heifers included, because the milk has
//                to pay for them too. Not what an animal cost to buy: a cow is not used up by a
//                litre of milk.
//   harvest      the cost per unit its season or grove already shows, averaged over the lots that
//                harvested in the last 365 days, weighted by what each gave in them
//   manure       nothing: the milk, the eggs and the meat already carry the keeping
//
// Nothing is stored. When a cost cannot be worked out the answer says what is missing, never zero.
// These read a history, so they take a FullSnapshot. Money is paise, a unit cost is not rounded.

import type { Expense, FeedLog, FeedPurchase, HealthLog, OutputLog, ProductRawType } from '../db/types'
import { isLayer } from '../db/types'
import { allTargets, targetKey, type FullSnapshot, type Target } from './snapshot'
import { allocateCosts, type FarmSummary } from './summary'
import { addDays, eachDay, inclusiveDays, maxDate, minDate } from './dates'
import { cropLots, cropSeason, cropTypeOf, harvestsOf } from './crop'
import { isDairy } from './dairy'
import { isFodderType } from './fodder'
import { gradeOf, roundsOf, standingTargets, standingYear } from './standing'

/** Days the cost of a litre or an egg is read over, ending on the batch date. */
export const RAW_WINDOW_DAYS = 28
/** How far back a lot's harvest still counts towards what a harvested unit costs. */
export const HARVEST_LOOKBACK_DAYS = 365

export type RawCost = { ok: true; perUnit: number } | { ok: false; missing: 'feed' | 'output' | 'harvest' }

/** A lot with a known cost per unit, and the harvests that cost is counted in. */
interface CostedLot {
  costPerUnit: number
  harvests: OutputLog[]
}

/** What is worked out once per snapshot, however many batches ask. */
interface Prepared {
  /** By date, so a window is found by binary search. */
  feedLogs: FeedLog[]
  healthLogs: HealthLog[]
  outputLogs: OutputLog[]
  producers: Map<'milk' | 'eggs', Target[]>
  priced: WeakMap<FarmSummary, Priced>
}

/**
 * What also depends on the summary asked with. One snapshot can have two: computeFarm prices a
 * farm that grows fodder in two passes, and only the second knows what the grass cost.
 */
interface Priced {
  lots: Map<string, CostedLot[]>
  costs: Map<string, RawCost>
  keeping: Record<'milk' | 'eggs', Memo>
}

interface Keeping {
  feed: number
  total: number
}

/** What one set of targets has already been charged: by day for feed and health, by the part of a bill. */
interface Memo {
  days: Map<string, Keeping>
  bills: Map<string, Keeping>
}

const newMemo = (): Memo => ({ days: new Map(), bills: new Map() })

const preparedCache = new WeakMap<FullSnapshot, Prepared>()

function prepared(s: FullSnapshot): Prepared {
  let p = preparedCache.get(s)
  if (!p) {
    p = {
      feedLogs: byDate(s.feedLogs),
      healthLogs: byDate(s.healthLogs),
      outputLogs: byDate(s.outputLogs),
      producers: new Map(),
      priced: new WeakMap(),
    }
    preparedCache.set(s, p)
  }
  return p
}

function pricedWith(s: FullSnapshot, f: FarmSummary): Priced {
  const { priced } = prepared(s)
  let p = priced.get(f)
  if (!p) {
    p = { lots: new Map(), costs: new Map(), keeping: { milk: newMemo(), eggs: newMemo() } }
    priced.set(f, p)
  }
  return p
}

function byDate<T extends { date: string }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => a.date.localeCompare(b.date))
}

/** The rows of a date-sorted list within [from, to]. */
function between<T extends { date: string }>(rows: T[], from: string, to: string): T[] {
  const firstWhere = (past: (date: string) => boolean) => {
    let lo = 0
    let hi = rows.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (past(rows[mid].date)) hi = mid
      else lo = mid + 1
    }
    return lo
  }
  return rows.slice(
    firstWhere((d) => d >= from),
    firstWhere((d) => d > to),
  )
}

/** The part of each expense that falls within [from, to], by the days of its period inside it. */
function expensesWithin(expenses: Expense[], from: string, to: string): Expense[] {
  const out: Expense[] = []
  for (const e of expenses) {
    const periodStart = maxDate(e.periodStart, from)
    const periodEnd = minDate(e.periodEnd, to)
    const inside = inclusiveDays(periodStart, periodEnd)
    if (inside === 0) continue
    out.push({ ...e, periodStart, periodEnd, amount: (e.amount * inside) / inclusiveDays(e.periodStart, e.periodEnd) })
  }
  return out
}

function remembered(map: Map<string, Keeping>, key: string, work: () => Keeping): Keeping {
  let out = map.get(key)
  if (!out) {
    out = work()
    map.set(key, out)
  }
  return out
}

/**
 * Each feed log, health log and bill is shared out on its own, so a window costs its days plus its
 * bills. Both are kept in `memo`: batches a day apart have all but one day of their windows in common.
 */
function keepingWithin(
  s: FullSnapshot,
  targets: Target[],
  from: string,
  to: string,
  purchases: FeedPurchase[],
  memo: Memo = newMemo(),
): Keeping {
  const p = prepared(s)
  const charged = (rows: { feedLogs: FeedLog[]; healthLogs: HealthLog[]; expenses: Expense[] }): Keeping => {
    const out = { feed: 0, total: 0 }
    if (!rows.feedLogs.length && !rows.healthLogs.length && !rows.expenses.length) return out
    // Shared out over the whole farm, so a goat in the cows' pen takes its share before they do.
    const { byTarget } = allocateCosts(s, rows, allTargets(s), purchases)
    for (const t of targets) {
      const a = byTarget.get(targetKey(t.type, t.row.id))
      if (!a) continue
      out.feed += a.feedCost
      out.total += a.feedCost + a.healthCost + a.directExpense + a.sharedExpense
    }
    return out
  }
  const sum = { feed: 0, total: 0 }
  const add = (k: Keeping) => {
    sum.feed += k.feed
    sum.total += k.total
  }
  for (const day of eachDay(from, to)) {
    add(
      remembered(memo.days, day, () =>
        charged({
          feedLogs: between(p.feedLogs, day, day),
          healthLogs: between(p.healthLogs, day, day),
          expenses: [],
        }),
      ),
    )
  }
  for (const e of expensesWithin(s.expenses, from, to)) {
    add(
      remembered(memo.bills, `${e.id}|${e.periodStart}|${e.periodEnd}`, () =>
        charged({ feedLogs: [], healthLogs: [], expenses: [e] }),
      ),
    )
  }
  return sum
}

/** Feed, health and expenses charged to `targets` within [from, to]; an expense is prorated by the days of its period inside the window. */
export function keepingCost(
  s: FullSnapshot,
  targets: Target[],
  from: string,
  to: string,
  purchases: FeedPurchase[],
): number {
  return keepingWithin(s, targets, from, to, purchases).total
}

/** What one unit of the farm's own raw material cost to produce, for a batch made on `date`. `f` is a summary of `s`: it carries what home-grown feed and each lot cost. */
export function rawCostOn(
  s: FullSnapshot,
  f: FarmSummary,
  raw: { rawType: ProductRawType; rawCropTypeId?: string },
  date: string,
): RawCost {
  const { costs } = pricedWith(s, f)
  const key = `${raw.rawType}|${raw.rawCropTypeId ?? ''}|${date}`
  let cost = costs.get(key)
  if (!cost) {
    cost = workOut(s, f, raw, date)
    costs.set(key, cost)
  }
  return cost
}

function workOut(
  s: FullSnapshot,
  f: FarmSummary,
  raw: { rawType: ProductRawType; rawCropTypeId?: string },
  date: string,
): RawCost {
  switch (raw.rawType) {
    case 'milk':
    case 'eggs':
      return producedCost(s, f, raw.rawType, date)
    case 'manure':
      return { ok: true, perUnit: 0 }
    case 'harvest':
      return harvestCost(s, f, raw.rawCropTypeId, date)
    case 'other':
    case 'product':
      // Neither is an output the farm logs, so there is no output to divide a cost by.
      return { ok: false, missing: 'output' }
  }
}

function producersOf(s: FullSnapshot, type: 'milk' | 'eggs'): Target[] {
  const { producers } = prepared(s)
  let targets = producers.get(type)
  if (!targets) {
    targets = allTargets(s).filter((t) =>
      type === 'milk' ? t.type === 'animal' && isDairy(s, t.row) : t.type === 'batch' && isLayer(t.row),
    )
    producers.set(type, targets)
  }
  return targets
}

function producedCost(s: FullSnapshot, f: FarmSummary, type: 'milk' | 'eggs', date: string): RawCost {
  const from = addDays(date, -(RAW_WINDOW_DAYS - 1))
  const targets = producersOf(s, type)
  const purchases = [...s.feedPurchases, ...f.grownPurchases]
  const cost = keepingWithin(s, targets, from, date, purchases, pricedWith(s, f).keeping[type])
  if (cost.feed <= 0) return { ok: false, missing: 'feed' }
  // Only what these targets gave: eggs off a flock whose keeping is not in the cost would make
  // every egg look cheaper than it was.
  const keys = new Set(targets.map((t) => targetKey(t.type, t.row.id)))
  let qty = 0
  for (const o of between(prepared(s).outputLogs, from, date)) {
    if (o.type === type && keys.has(targetKey(o.targetType, o.targetId))) qty += o.qty
  }
  return qty > 0 ? { ok: true, perUnit: cost.total / qty } : { ok: false, missing: 'output' }
}

/** The seasons, groves and tagged palms of one crop that have a cost per unit. A fodder crop has none here: its cuttings are feed. */
function costedLots(s: FullSnapshot, f: FarmSummary, cropTypeId: string): CostedLot[] {
  const { lots } = pricedWith(s, f)
  let out = lots.get(cropTypeId)
  if (out) return out
  out = []
  const type = cropTypeOf(s, { cropTypeId })
  if (!isFodderType(type)) {
    for (const lot of cropLots(s)) {
      const sum = f.targets.get(targetKey('batch', lot.id))
      if (lot.cropTypeId !== cropTypeId || !sum) continue
      const { costPerUnit } = cropSeason(s, lot, sum)
      if (costPerUnit !== undefined) out.push({ costPerUnit, harvests: harvestsOf(s, lot.id) })
    }
    for (const t of standingTargets(s)) {
      const sum = f.targets.get(targetKey(t.type, t.row.id))
      if (t.row.cropTypeId !== cropTypeId || !sum) continue
      const { costPerUnit, unit } = standingYear(s, t, sum)
      if (costPerUnit === undefined) continue
      // A grove's cost per unit is per nut, so only its nuts weigh: kilos of copra are not nuts.
      out.push({ costPerUnit, harvests: roundsOf(s, t).filter((r) => (gradeOf(type, r)?.unit ?? r.unit) === unit) })
    }
  }
  lots.set(cropTypeId, out)
  return out
}

function harvestCost(s: FullSnapshot, f: FarmSummary, cropTypeId: string | undefined, date: string): RawCost {
  if (!cropTypeId) return { ok: false, missing: 'harvest' }
  const from = addDays(date, -HARVEST_LOOKBACK_DAYS)
  let qty = 0
  let cost = 0
  for (const lot of costedLots(s, f, cropTypeId)) {
    for (const h of between(lot.harvests, from, date)) {
      qty += h.qty
      cost += h.qty * lot.costPerUnit
    }
  }
  return qty > 0 ? { ok: true, perUnit: cost / qty } : { ok: false, missing: 'harvest' }
}
