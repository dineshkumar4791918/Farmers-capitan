import type { FullSnapshot, Snapshot } from './snapshot'
import type { FeedItem, FeedLog, FeedPurchase } from '../db/types'
import { cuttingIsFeed, fodderInto } from './fodder'
import { liveProductLogs, stockInputQty } from './productDraw'
import { addDays } from './dates'
import { chargeFeedLog, dryEquivalentKg, ingredientShares, isRation, rationCostWith } from './ration'
import type { FeedTotals } from '../db/loaders'

export interface FeedStock {
  item: FeedItem
  purchasedQty: number
  /** kg cut off the farm's own fodder and fed back (item 17); counted in `stockQty`. */
  grownQty: number
  usedQty: number
  stockQty: number
  /** Weighted average cost per unit across all purchases, in paise. 0 if never bought. For a ration: cost per trough unit at today's ingredient prices. */
  costPerUnit: number
  /** Average daily usage over the last 14 days. */
  dailyUsage: number
  /** Days of stock left at that usage; null if no usage. */
  daysLeft: number | null
}

/**
 * Stock per feed item: purchases minus feed logs and what went into products (item 22). A
 * ration log (units of prepared feed) is charged to its ingredients as the dry kg each
 * contributed (calc/ration.ts), so the grain stock falls with every bucket fed; the ration row
 * itself is made to order and shows no stock, only its usage in trough units and its cost per
 * unit today.
 */
export function feedStocks(s: FullSnapshot, grown: FeedPurchase[] = []): FeedStock[] {
  if (grown.length > 0) return feedStocksFrom(s.feedItems, totalsFromSnapshot(s), grownCosts(grown))
  const hit = stocksCache.get(s)
  if (hit) return hit
  const stocks = feedStocksFrom(s.feedItems, totalsFromSnapshot(s))
  stocksCache.set(s, stocks)
  return stocks
}

/**
 * The cost of what the farm grew for itself (item 17), by feed item: kg fed back off fodder lots
 * and what those kilos cost to grow. Passed to feedStocksFrom so a grown item's cost per unit is
 * the blend of bought and grown, and shown beside the bought figure on the Feed screen.
 */
export interface GrownCost {
  qty: number
  cost: number
}

/** The grown purchases of a FarmSummary (calc/fodder.ts grownPurchases) added up per feed item. */
export function grownCosts(grown: FeedPurchase[]): Map<string, GrownCost> {
  const out = new Map<string, GrownCost>()
  for (const p of grown) {
    const g = out.get(p.feedItemId) ?? { qty: 0, cost: 0 }
    g.qty += p.qty
    g.cost += p.totalCost
    out.set(p.feedItemId, g)
  }
  return out
}

/** One result per snapshot: costPerUnitOf is asked for on every keystroke of the feed form. */
const stocksCache = new WeakMap<Snapshot, FeedStock[]>()

/**
 * Stock from lifetime totals rather than from the logs themselves.
 *
 * Stock is everything ever bought minus everything ever fed, so it cannot be read off a window
 * of recent logs: a windowed snapshot would show every item as nearly full. The totals are
 * added up by streaming the feed indexes instead (src/db/loaders.ts readFeedTotals), which is
 * how the morning screen can say "two days of maize left" without loading three years of feed
 * logs to work it out.
 */
export function feedStocksFrom(
  items: FeedItem[],
  totals: FeedTotals,
  grown: Map<string, GrownCost> = new Map(),
): FeedStock[] {
  const stocks = items.map((item) => {
    const purchasedQty = totals.purchasedQty.get(item.id) ?? 0
    const purchasedCost = totals.purchasedCost.get(item.id) ?? 0
    // Grass cut off the farm's own fodder is stock like a sack from the shop (item 17). The
    // quantity is streamed; the cost is a lifetime figure and arrives with `grown` when a
    // screen has it, so the per-unit figure is bought-only until then rather than diluted.
    const grownQty = totals.grownQty.get(item.id) ?? 0
    const g = grown.get(item.id)
    const usedQty = totals.usedQty.get(item.id) ?? 0
    const recentQty = totals.recentQty.get(item.id) ?? 0
    const ration = isRation(item)
    const stockQty = ration ? 0 : purchasedQty + grownQty - usedQty
    const costQty = purchasedQty + (g?.qty ?? 0)
    const costPerUnit = costQty > 0 ? Math.round((purchasedCost + (g?.cost ?? 0)) / costQty) : 0
    const dailyUsage = recentQty / 14
    const daysLeft = !ration && dailyUsage > 0 ? stockQty / dailyUsage : null
    return { item, purchasedQty, grownQty, usedQty, stockQty, costPerUnit, dailyUsage, daysLeft }
  })
  // Rations are priced from their ingredients' cost per kg (already computed above).
  const costOf = (id: string) => stocks.find((st) => st.item.id === id)?.costPerUnit ?? 0
  for (const st of stocks) if (isRation(st.item)) st.costPerUnit = rationCostWith(st.item, costOf).perUnit
  return stocks
}

/** The same totals, added up from a snapshot that already holds every log. */
function totalsFromSnapshot(s: FullSnapshot): FeedTotals {
  const since = addDays(s.today, -13)
  const byId = new Map(s.feedItems.map((f) => [f.id, f]))
  const totals: FeedTotals = {
    purchasedQty: new Map(),
    purchasedCost: new Map(),
    usedQty: new Map(),
    recentQty: new Map(),
    grownQty: new Map(),
  }
  const bump = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n)
  for (const p of s.feedPurchases) {
    bump(totals.purchasedQty, p.feedItemId, p.qty)
    bump(totals.purchasedCost, p.feedItemId, p.totalCost)
  }
  // The same rule readFeedTotals streams: a cutting fed back or stored off a fodder lot is stock (item 17).
  const into = fodderInto(s)
  if (into.size > 0) {
    const cropOf = new Map(
      s.batches.filter((b) => b.cropTypeId && into.has(b.cropTypeId)).map((b) => [b.id, b.cropTypeId!]),
    )
    for (const o of s.outputLogs) {
      if (o.type !== 'harvest' || !cuttingIsFeed(o) || o.targetType !== 'batch') continue
      const crop = cropOf.get(o.targetId)
      if (crop) bump(totals.grownQty, into.get(crop)!, o.qty)
    }
  }
  const draw = (l: Pick<FeedLog, 'feedItemId' | 'qty' | 'date'>) => {
    const recent = l.date >= since && l.date <= s.today
    const item = byId.get(l.feedItemId)
    for (const share of item ? chargeFeedLog(item, l) : [{ feedItemId: l.feedItemId, dryKg: l.qty }]) {
      bump(totals.usedQty, share.feedItemId, share.dryKg)
      if (recent) bump(totals.recentQty, share.feedItemId, share.dryKg)
    }
  }
  for (const l of s.feedLogs) draw(l)
  // Feed that went into a product left the store as surely as feed an animal ate (item 22).
  for (const [feedItemId, { byDate }] of stockInputQty(liveProductLogs(s)))
    for (const [date, qty] of byDate) draw({ feedItemId, date, qty })
  return totals
}

/**
 * What a unit of this feed item costs: the weighted average of every purchase of it, and for a
 * ration the same through its ingredients.
 *
 * Purchases only, so this is right on a windowed snapshot as well — a farm buys feed a few
 * times a month, not three times a day, so purchases are among the tables always loaded whole.
 * The feed form asks for this on every keystroke.
 */
export function costPerUnitOf(s: Snapshot, feedItemId: string): number {
  const cached = unitCostCache.get(s)
  if (cached) return cached.get(feedItemId) ?? 0
  const qty = new Map<string, number>()
  const cost = new Map<string, number>()
  for (const p of s.feedPurchases) {
    qty.set(p.feedItemId, (qty.get(p.feedItemId) ?? 0) + p.qty)
    cost.set(p.feedItemId, (cost.get(p.feedItemId) ?? 0) + p.totalCost)
  }
  const out = new Map<string, number>()
  for (const item of s.feedItems) {
    const q = qty.get(item.id) ?? 0
    out.set(item.id, q > 0 ? Math.round((cost.get(item.id) ?? 0) / q) : 0)
  }
  for (const item of s.feedItems) {
    if (isRation(item)) out.set(item.id, rationCostWith(item, (id) => out.get(id) ?? 0).perUnit)
  }
  unitCostCache.set(s, out)
  return out.get(feedItemId) ?? 0
}

const unitCostCache = new WeakMap<Snapshot, Map<string, number>>()

/** Prices a feed log in paise. */
export type FeedCoster = (log: FeedLog) => number

/**
 * Cost of a feed log. A log carries `costAtLog` when it was priced on the phone that logged
 * it. A log without it (logged on a worker's phone, which has no purchase history), or with
 * it at 0 (an owner's ration logged before its grain was bought, so the phone had no price to
 * give it), is priced here from the purchases of that feed item dated on or before the log
 * date: the weighted
 * average cost per unit of those purchases, falling back to the overall average when the log
 * predates every purchase, and 0 when the item was never bought. This makes the feed cost
 * independent of who logged the feed. A ration log is priced the same way through its
 * ingredients: its dry-equivalent kg split in recipe proportion, each share at that
 * ingredient's cost per kg on the log date.
 */
export function feedCoster(s: Snapshot, purchasesIn: FeedPurchase[] = s.feedPurchases): FeedCoster {
  interface Series {
    dates: string[]
    qty: number[]
    cost: number[]
  }
  const byItem = new Map<string, Series>()
  // `purchasesIn` is the farm's purchases plus, on a farm that grows its own fodder, the
  // cuttings fed back priced at what they cost to grow (calc/fodder.ts grownPurchases).
  const purchases = [...purchasesIn].sort((a, b) => a.date.localeCompare(b.date))
  for (const p of purchases) {
    let ser = byItem.get(p.feedItemId)
    if (!ser) {
      ser = { dates: [], qty: [], cost: [] }
      byItem.set(p.feedItemId, ser)
    }
    const n = ser.dates.length
    ser.dates.push(p.date)
    ser.qty.push((ser.qty[n - 1] ?? 0) + p.qty)
    ser.cost.push((ser.cost[n - 1] ?? 0) + p.totalCost)
  }
  const items = new Map(s.feedItems.map((f) => [f.id, f]))
  /** Cost per unit of an item as of a date (see above); 0 when never bought. */
  const unitCostOn = (feedItemId: string, date: string): number => {
    const ser = byItem.get(feedItemId)
    if (!ser || ser.dates.length === 0) return 0
    let i = -1
    for (let k = 0; k < ser.dates.length && ser.dates[k] <= date; k++) i = k
    if (i < 0) i = ser.dates.length - 1
    return ser.qty[i] > 0 ? ser.cost[i] / ser.qty[i] : 0
  }
  return (log) => {
    if (log.costAtLog !== undefined && log.costAtLog > 0) return log.costAtLog
    const item = items.get(log.feedItemId)
    if (item && isRation(item)) {
      let cost = 0
      for (const share of ingredientShares(item, dryEquivalentKg(item, log.qty)))
        cost += share.dryKg * unitCostOn(share.feedItemId, log.date)
      return Math.round(cost)
    }
    return Math.round(log.qty * unitCostOn(log.feedItemId, log.date))
  }
}

export function feedLogCost(s: Snapshot, log: FeedLog): number {
  return feedCoster(s)(log)
}
