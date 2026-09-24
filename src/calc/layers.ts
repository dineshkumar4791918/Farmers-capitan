// The layers shape (docs/PRODUCT_PLAN.md, Deferred: livestock shapes). A laying flock is a
// batch kept for eggs rather than for weight, so it is judged the way a dairy cow is and a
// broiler lot is not: not on what it weighs, but on what it gives against what it eats.
//
//   laying rate     eggs over the trailing 28 days ÷ hen-days over the same days
//   feed per dozen  the flock's feed over those days ÷ dozens laid
//   verdict         the eggs' value against the feed, the sell signal's own rule (item 3):
//                   paying above 1.2×, break-even between, costing below
//
// The egg log already existed (requirements item 11); nothing new is stored. A flock is a
// layer flock when its batch says so (`kind: 'layer'`), which the batch form asks.

import { allTargets, targetKey, type Snapshot, type Target } from './snapshot'
import type { TargetSummary } from './summary'
import { allocateFeed } from './summary'
import { countOn, lastDayOnFarm } from './headcount'
import { addDays, eachDay } from './dates'
import { batchAge } from './growthCurve'
import { verdictFor, type SellVerdict } from './sellSignal'
import type { Batch, FeedPurchase } from '../db/types'
import { isLayer } from '../db/types'

/** Days the laying rate and the verdict are read over: four weeks, long enough for a flock's ups and downs to even out. */
export const LAYING_WINDOW_DAYS = 28

export interface LayerYear {
  batch: Batch
  active: boolean
  /** Age of the flock in days, arrival age included. */
  day: number
  hens: number
  /** Trailing window. */
  windowStart: string
  eggs: number
  henDays: number
  /** eggs ÷ hen-days, as a fraction; missing without hen-days. */
  layRate?: number
  /** Feed over the window, direct and pen-shared, paise. */
  feedCost: number
  feedPerDozen?: number
  /** What an egg fetched over the window (sold eggs), else over the flock's life; missing when none was ever sold. */
  eggPrice?: number
  /** eggs × eggPrice, paise. */
  eggValue?: number
  verdict: SellVerdict
  noDataReason?: 'noEggs' | 'noPrice'
  /** Lifetime. */
  eggsTotal: number
  eggsPerHen?: number
  feedPerDozenLife?: number
}

/** Eggs logged on the flock between two dates, inclusive. */
function eggsBetween(
  s: Snapshot,
  batchId: string,
  from: string,
  to: string,
): { eggs: number; soldEggs: number; soldValue: number } {
  let eggs = 0
  let soldEggs = 0
  let soldValue = 0
  for (const o of s.outputLogs) {
    if (o.type !== 'eggs' || o.targetType !== 'batch' || o.targetId !== batchId) continue
    if (o.date < from || o.date > to) continue
    eggs += o.qty
    if (o.disposition === 'sold' && o.pricePerUnit) {
      soldEggs += o.qty
      soldValue += o.qty * o.pricePerUnit
    }
  }
  return { eggs, soldEggs, soldValue }
}

/**
 * One laying flock's month. `sum` is its TargetSummary from computeFarm, for the lifetime feed;
 * the window's feed is allocated here from the window's logs, the way the sell signal does it,
 * so a pen shared with another flock is split by head count on each day.
 */
export function layerYear(
  s: Snapshot,
  batch: Batch,
  sum: TargetSummary,
  purchases: FeedPurchase[] = s.feedPurchases,
): LayerYear {
  const t: Target = { type: 'batch', row: batch }
  const asOf = lastDayOnFarm(t, s.today)
  const windowStart = addDays(asOf, -(LAYING_WINDOW_DAYS - 1))
  let henDays = 0
  for (const d of eachDay(windowStart, asOf)) henDays += countOn(s, t, d)
  const w = eggsBetween(s, batch.id, windowStart, asOf)
  const life = eggsBetween(s, batch.id, '0000-01-01', asOf)
  const logs = s.feedLogs.filter((l) => l.date >= windowStart && l.date <= asOf)
  const feed = allocateFeed(s, logs, allTargets(s), purchases)
  const feedCost = feed.byTarget.get(targetKey('batch', batch.id))?.feedCost ?? 0
  const eggPrice =
    w.soldEggs > 0 ? w.soldValue / w.soldEggs : life.soldEggs > 0 ? life.soldValue / life.soldEggs : undefined
  const eggValue = eggPrice !== undefined ? w.eggs * eggPrice : undefined
  const hens = countOn(s, t, asOf)
  const heads = batch.initialCount + (sum.addedCount ?? 0)
  const out: LayerYear = {
    batch,
    active: batch.status === 'active',
    day: batchAge(batch, asOf),
    hens,
    windowStart,
    eggs: w.eggs,
    henDays,
    layRate: henDays > 0 ? w.eggs / henDays : undefined,
    feedCost,
    feedPerDozen: w.eggs > 0 ? feedCost / (w.eggs / 12) : undefined,
    eggPrice,
    eggValue,
    verdict: 'noData',
    eggsTotal: life.eggs,
    eggsPerHen: heads > 0 ? life.eggs / heads : undefined,
    feedPerDozenLife: life.eggs > 0 ? sum.feedCost / (life.eggs / 12) : undefined,
  }
  if (w.eggs === 0) out.noDataReason = 'noEggs'
  else if (eggValue === undefined) out.noDataReason = 'noPrice'
  else out.verdict = verdictFor(eggValue, feedCost)
  return out
}

/** Every active laying flock with its month, for Home. */
export function layerYears(
  s: Snapshot,
  targets: Map<string, TargetSummary>,
  purchases: FeedPurchase[] = s.feedPurchases,
): LayerYear[] {
  const out: LayerYear[] = []
  for (const b of s.batches) {
    if (!isLayer(b) || b.status !== 'active') continue
    const sum = targets.get(`batch:${b.id}`)
    if (sum) out.push(layerYear(s, b, sum, purchases))
  }
  return out
}
