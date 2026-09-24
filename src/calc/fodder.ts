// Fodder and the loop (docs/PRODUCT_PLAN.md item 17).
//
// Until this file, grass the farm grew for its own goats was free: the plot's manure, water and
// labour landed on the plot and stopped there, and a goat eating that grass ate nothing. Neither
// a crop app nor a livestock app can say whether growing your own beats buying, because neither
// holds both halves of the ledger. This one holds both, so the loop closes here:
//
//   a cutting fed rather than sold       a harvest log, disposition 'fed_back', on a fodder lot
//   becomes a purchase of the feed item  at the lot's cost per kilo: everything the lot has
//   the crop type feeds into             cost, divided by everything cut off it
//
// and from then on it is ordinary feed. It goes into stock, gets logged to a pen, and lands in
// every goat's feed cost, FCR and sell signal at what it actually cost to grow.
//
// Nothing is stored. The purchase rows here are derived on the owner's phone from the lot's
// inputs and expenses, which a worker never holds; a worker logs the cutting and sees no price,
// and the owner's phone prices it. Because it is derived, a water bill that arrives next month
// reprices last month's grass, which is the truth: that grass really did cost that.
//
// The price is the lot's lifetime cost per kilo — seed or slips included, because the done line
// counts them — over every cutting whether fed or sold, since every cutting drew on the same
// cost. Only the fed ones become stock.

import type { Batch, CropType, FeedPurchase, OutputLog } from '../db/types'
import { isCropBatch } from '../db/types'
import type { Snapshot } from './snapshot'
import type { TargetSummary } from './summary'
import { cropTypeOf } from './crop'

export const isFodderType = (c: Pick<CropType, 'shape'> | undefined): boolean => c?.shape === 'fodder'

/**
 * A cutting that became feed: fed back the day it was cut, or put in store as hay or silage to
 * be fed later. Both are stock of the crop's feed item from the day of cutting; only a cutting
 * sold or taken home is not. (Silage and hay as stock states, from the Deferred list.)
 */
export const cuttingIsFeed = (o: Pick<OutputLog, 'disposition'>): boolean =>
  o.disposition === 'fed_back' || o.disposition === 'stored'

/** cropTypeId -> feedItemId for every fodder crop with a feed item to go into. */
export function fodderInto(s: Pick<Snapshot, 'cropTypes'>): Map<string, string> {
  const out = new Map<string, string>()
  for (const c of s.cropTypes) if (isFodderType(c) && c.feedItemId) out.set(c.id, c.feedItemId)
  return out
}

/** Seasons and groves of a fodder crop: the lots whose cuttings are feed. */
export function fodderLots(s: Snapshot): Batch[] {
  return s.batches.filter((b) => isCropBatch(b) && isFodderType(cropTypeOf(s, b)))
}

/** Whether a feed item is grown on the farm as well as, or instead of, bought. */
export function isGrownItem(s: Pick<Snapshot, 'cropTypes'>, feedItemId: string): boolean {
  return s.cropTypes.some((c) => isFodderType(c) && c.feedItemId === feedItemId)
}

/** Cuttings off one lot, oldest first: every harvest log on it, whatever became of it. */
export function cuttingsOf(s: Snapshot, lotId: string): OutputLog[] {
  return s.outputLogs
    .filter((o) => o.type === 'harvest' && o.targetType === 'batch' && o.targetId === lotId)
    .sort((a, b) => a.date.localeCompare(b.date))
}

export interface FodderLotCost {
  lot: Batch
  /** kg cut off it, fed and sold alike. */
  kgCut: number
  /** Of that, the kg that became feed: fed back, or in store as hay or silage. */
  kgFed: number
  /** Every rupee of the lot: planting, inputs, treatments, its expenses and its share of shared ones. */
  cost: number
  /** cost ÷ kgCut. Missing until something has been cut. */
  perKg?: number
}

/** What one fodder lot's grass cost per kilo. `sum` is its TargetSummary from computeFarm. */
export function fodderLotCost(s: Snapshot, lot: Batch, sum: TargetSummary): FodderLotCost {
  let kgCut = 0
  let kgFed = 0
  for (const c of cuttingsOf(s, lot.id)) {
    kgCut += c.qty
    if (cuttingIsFeed(c)) kgFed += c.qty
  }
  const cost = sum.costBeforeShared + sum.sharedExpense
  return { lot, kgCut, kgFed, cost, perKg: kgCut > 0 ? cost / kgCut : undefined }
}

/** Grass grown into one feed item, across every lot that feeds it. */
export interface GrownFeed {
  feedItemId: string
  lots: FodderLotCost[]
  kgCut: number
  kgFed: number
  cost: number
  /** What a fed kilo cost to grow: the lots' cost weighted by what each contributed. */
  perKg?: number
}

/**
 * Every feed item the farm grows, with what the growing cost. `targets` is computeFarm's map,
 * which is where each lot's cost has already been worked out — a fodder lot is a crop lot or a
 * grove and needed no allocation of its own.
 */
export function grownFeed(s: Snapshot, targets: Map<string, TargetSummary>): Map<string, GrownFeed> {
  const into = fodderInto(s)
  const out = new Map<string, GrownFeed>()
  for (const lot of fodderLots(s)) {
    const feedItemId = lot.cropTypeId ? into.get(lot.cropTypeId) : undefined
    const sum = targets.get(`batch:${lot.id}`)
    if (!feedItemId || !sum) continue
    const c = fodderLotCost(s, lot, sum)
    const g = out.get(feedItemId) ?? { feedItemId, lots: [], kgCut: 0, kgFed: 0, cost: 0 }
    g.lots.push(c)
    g.kgCut += c.kgCut
    g.kgFed += c.kgFed
    // A lot that has cut nothing yet has a cost and no kilos: it waits, rather than making the
    // farm's first cutting off another lot carry it.
    if (c.kgCut > 0) g.cost += c.cost
    out.set(feedItemId, g)
  }
  for (const g of out.values()) g.perKg = g.kgCut > 0 ? g.cost / g.kgCut : undefined
  return out
}

/**
 * The purchases the farm did not make: one per cutting fed back, of the feed item its crop
 * feeds into, at that lot's cost per kilo. Dated the day it was cut, so the feed coster's
 * running average prices a goat's feed log from the grass on hand that day, as it does for a
 * sack from the shop. Ids are prefixed so they can never collide with a real row.
 */
export function grownPurchases(s: Snapshot, targets: Map<string, TargetSummary>): FeedPurchase[] {
  const into = fodderInto(s)
  const out: FeedPurchase[] = []
  for (const lot of fodderLots(s)) {
    const feedItemId = lot.cropTypeId ? into.get(lot.cropTypeId) : undefined
    const sum = targets.get(`batch:${lot.id}`)
    if (!feedItemId || !sum) continue
    const c = fodderLotCost(s, lot, sum)
    if (c.perKg === undefined) continue
    for (const cut of cuttingsOf(s, lot.id)) {
      if (!cuttingIsFeed(cut)) continue
      out.push({
        id: `grown:${cut.id}`,
        farmId: s.farm.id,
        feedItemId,
        date: cut.date,
        qty: cut.qty,
        totalCost: Math.round(cut.qty * c.perKg),
      })
    }
  }
  return out
}
