import type { Batch, GrowthCurve } from '../db/types'
import type { Snapshot } from './snapshot'
import type { TargetSummary } from './summary'
import { batchAge, curveForBatch, expectedAt } from './growthCurve'
import { lastDayOnFarm } from './headcount'
import { feedStocks } from './feed'

/**
 * D2 – cost per live kilo and break-even price for meat batches (see docs/PRODUCT_PLAN.md).
 * All money is integer paise; weights are kg. Nothing here is stored: every number is derived
 * from the snapshot and the batch's TargetSummary on demand.
 */

/** Species whose batch page shows the cost-per-kilo card. */
export const COST_SPECIES = ['chicken', 'duck', 'quail'] as const

export function hasCostPerKilo(species: string): boolean {
  return (COST_SPECIES as readonly string[]).includes(species)
}

/** Where the feed price used for the projection came from. */
export type FeedRateSource = 'batch' | 'farm' | 'none'

/** What the "cost per kilo" divides by: live birds on hand, or (closed batch) the kilos sold. */
export type KiloBasis = 'onHand' | 'sold'

export interface CostPerKilo {
  /** Age today, or on the day the batch closed. */
  day: number
  active: boolean
  /** Birds on hand today. */
  count: number
  /** Last average sample weight per bird (kg). */
  lastWeightKg?: number
  /** Live kilos on hand = count × last sample weight. Missing until a weight is logged. */
  liveKg?: number
  /** Σ total weight recorded on "sold" events (kg). */
  soldKg: number
  basis: KiloBasis
  /** Cost to date before shared costs (purchase + feed + health + direct expenses). */
  costBefore: number
  /** Cost to date including the allocated share of farm-wide expenses. */
  costAfter: number
  /** Cost per live kilo = cost ÷ kilos (paise per kg). Missing when kilos are unknown or zero. */
  perKgBefore?: number
  perKgAfter?: number
  /** Feed cost to date and kg of kg-unit feed given, from the summary. */
  feedCost: number
  feedQtyKg: number
  /** Average feed price used for the projection (paise per kg). */
  feedRate: number
  feedRateSource: FeedRateSource
  /** Shared expense to date and days on farm, for continuing shared costs at the same daily rate. */
  sharedExpense: number
  daysOnFarm: number
  curve?: GrowthCurve
  /** Suggested sale day: the curve's last row (42 for Cobb 500), never before today. */
  defaultSaleDay?: number
}

export interface Projection {
  saleDay: number
  daysAhead: number
  /** Expected weight per bird on the sale day from the curve (kg). */
  weightKg: number
  /** Birds expected on the sale day after the curve's mortality from today. */
  count: number
  /** Projected live kilos = count × weightKg. */
  liveKg: number
  /** Feed still to give until the sale day (kg) and what it will cost. */
  extraFeedKg: number
  extraFeedCost: number
  /** Shared costs continued at today's daily rate. */
  extraShared: number
  costBefore: number
  costAfter: number
  perKgBefore?: number
  perKgAfter?: number
}

/** Kilos sold from the batch so far, from the total weights recorded on "sold" events. */
export function soldKilos(s: Snapshot, batchId: string): number {
  let kg = 0
  for (const e of s.batchEvents)
    if (e.batchId === batchId && e.type === 'sold' && e.totalWeightKg) kg += e.totalWeightKg
  return kg
}

/**
 * Average price of the farm's kg-unit feed (paise per kg), weighted by quantity bought.
 * Used when the batch has no kg feed logged yet. 0 when nothing has been bought.
 */
export function farmFeedRate(s: Snapshot): number {
  let qty = 0,
    cost = 0
  for (const f of feedStocks(s)) {
    if (f.item.unit !== 'kg' || f.purchasedQty <= 0) continue
    qty += f.purchasedQty
    cost += f.costPerUnit * f.purchasedQty
  }
  return qty > 0 ? cost / qty : 0
}

function perKg(cost: number, kg: number | undefined): number | undefined {
  return kg !== undefined && kg > 0 ? cost / kg : undefined
}

/**
 * Cost per live kilo today.
 *
 *   live kilos on hand   = current count × last sample weight
 *   cost per live kilo   = cost to date ÷ live kilos on hand
 *
 * shown before and after shared costs. A closed batch with nothing on hand divides by the kilos
 * sold instead, so the figure becomes "cost per kilo sold". Without a weight sample there is no
 * live-kilo figure (neutral state).
 */
export function costPerKilo(s: Snapshot, batch: Batch, sum: TargetSummary): CostPerKilo {
  const active = batch.status === 'active'
  const day = batchAge(batch, lastDayOnFarm({ type: 'batch', row: batch }, s.today))
  const count = sum.currentCount ?? 0
  const lastWeightKg = sum.lastWeight?.kg
  const liveKg = lastWeightKg !== undefined ? count * lastWeightKg : undefined
  const soldKg = soldKilos(s, batch.id)
  const basis: KiloBasis = !active && count === 0 && soldKg > 0 ? 'sold' : 'onHand'
  const kilos = basis === 'sold' ? soldKg : liveKg
  const costBefore = sum.costBeforeShared
  const costAfter = sum.costBeforeShared + sum.sharedExpense

  let feedRate = 0
  let feedRateSource: FeedRateSource = 'none'
  if (sum.feedQtyKg > 0) {
    feedRate = sum.feedCost / sum.feedQtyKg
    feedRateSource = 'batch'
  } else {
    const farm = farmFeedRate(s)
    if (farm > 0) {
      feedRate = farm
      feedRateSource = 'farm'
    }
  }

  const curve = curveForBatch(s.farm, batch)
  const lastRow = curve ? Math.max(...curve.points.map((p) => p.day)) : undefined
  const defaultSaleDay = lastRow !== undefined && Number.isFinite(lastRow) ? Math.max(lastRow, day) : undefined

  return {
    day,
    active,
    count,
    lastWeightKg,
    liveKg,
    soldKg,
    basis,
    costBefore,
    costAfter,
    perKgBefore: perKg(costBefore, kilos),
    perKgAfter: perKg(costAfter, kilos),
    feedCost: sum.feedCost,
    feedQtyKg: sum.feedQtyKg,
    feedRate,
    feedRateSource,
    sharedExpense: sum.sharedExpense,
    daysOnFarm: sum.daysOnFarm,
    curve,
    defaultSaleDay,
  }
}

/**
 * Projection of the same figure to a sale day, using the batch's growth curve from today on.
 * Only for active batches with a curve; the sale day is never taken as earlier than today.
 *
 *   birds on sale day     = round(count × (100 − mortality%(sale)) ÷ (100 − mortality%(today)))
 *                           i.e. the curve's cumulative mortality between now and the sale day,
 *                           applied to the birds alive now
 *   projected live kilos  = birds on sale day × expected weight(sale)
 *   feed still to give    = FCR(sale) × projected live kilos − FCR(today) × live kilos now
 *                           (cumulative FCR × live weight is cumulative feed; the difference is
 *                           what is still to be eaten; never negative)
 *   extra feed cost       = feed still to give × feed rate
 *                           (feed rate = feed cost ÷ kg fed so far, else the farm's average kg feed
 *                           price, else 0)
 *   extra shared cost     = shared expense to date ÷ days on farm × days ahead
 *   projected cost        = cost to date + extra feed cost (+ shared to date + extra shared)
 *   projected cost per kg = projected cost ÷ projected live kilos
 *
 * When no weight has been logged yet the live kilos now are taken from the curve's expected
 * weight at today's age, so the projection still works.
 */
export function projectTo(c: CostPerKilo, requestedDay: number): Projection | undefined {
  if (!c.curve || !c.active) return undefined
  const saleDay = Math.max(c.day, Math.round(requestedDay))
  const daysAhead = saleDay - c.day
  const now = expectedAt(c.curve, c.day)
  const at = expectedAt(c.curve, saleDay)

  const aliveNow = 100 - now.mortalityPct
  const survive = aliveNow > 0 ? Math.min(1, Math.max(0, (100 - at.mortalityPct) / aliveNow)) : 0
  const count = Math.round(c.count * survive)
  const liveKg = count * at.weightKg

  const liveNow = c.liveKg ?? c.count * now.weightKg
  const extraFeedKg = Math.max(0, at.fcr * liveKg - now.fcr * liveNow)
  const extraFeedCost = extraFeedKg * c.feedRate
  const extraShared = c.daysOnFarm > 0 ? (c.sharedExpense / c.daysOnFarm) * daysAhead : 0

  const costBefore = c.costBefore + extraFeedCost
  const costAfter = costBefore + c.sharedExpense + extraShared
  return {
    saleDay,
    daysAhead,
    weightKg: at.weightKg,
    count,
    liveKg,
    extraFeedKg,
    extraFeedCost,
    extraShared,
    costBefore,
    costAfter,
    perKgBefore: perKg(costBefore, liveKg),
    perKgAfter: perKg(costAfter, liveKg),
  }
}

export interface SaleFigures {
  liveKg: number
  /** live kilos × rate */
  revenue: number
  /** revenue − cost (after shared costs) */
  profit: number
  /** profit ÷ revenue × 100; missing when revenue is 0 */
  marginPct?: number
  /** Rate per kg at which profit is exactly 0 = cost ÷ live kilos. */
  breakEvenPerKg?: number
}

/**
 * What a sale of `liveKg` at `ratePerKg` (paise) returns against `cost` (paise, after shared costs):
 *   revenue = live kg × rate; profit = revenue − cost; margin = profit ÷ revenue;
 *   break-even rate = cost ÷ live kg.
 * Sales already made from the batch are not deducted from the cost.
 */
export function saleFigures(liveKg: number, cost: number, ratePerKg: number): SaleFigures {
  const revenue = liveKg * ratePerKg
  const profit = revenue - cost
  return {
    liveKg,
    revenue,
    profit,
    marginPct: revenue > 0 ? (profit / revenue) * 100 : undefined,
    breakEvenPerKg: perKg(cost, liveKg),
  }
}

/** Pre-fill for the "Sell birds" sheet: birds × last average weight, to 2 decimals. */
export function saleWeightFor(count: number, lastWeightKg: number | undefined): number | undefined {
  if (lastWeightKg === undefined || !(count > 0)) return undefined
  return Math.round(count * lastWeightKg * 100) / 100
}

/** Pre-fill for the sale price: total weight × rate per kg (paise), whole paise. */
export function salePriceFor(totalKg: number, ratePerKg: number | undefined): number | undefined {
  if (ratePerKg === undefined || !(ratePerKg > 0) || !(totalKg > 0)) return undefined
  return Math.round(totalKg * ratePerKg)
}
