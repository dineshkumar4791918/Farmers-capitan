import type { Snapshot } from './snapshot'
import type { FeedItem, FeedLog } from '../db/types'
import { addDays } from './dates'
import { dryEquivalentKg, ingredientShares, isRation, rationCostWith } from './ration'

export interface FeedStock {
  item: FeedItem
  purchasedQty: number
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
 * Stock per feed item: purchases minus feed logs. A ration log (units of prepared feed) is
 * charged to its ingredients as the dry kg each contributed (calc/ration.ts), so the grain
 * stock falls with every bucket fed; the ration row itself is made to order and shows no
 * stock, only its usage in trough units and its cost per unit today.
 */
export function feedStocks(s: Snapshot): FeedStock[] {
  const hit = stocksCache.get(s)
  if (hit) return hit
  const stocks = computeFeedStocks(s)
  stocksCache.set(s, stocks)
  return stocks
}

/** One result per snapshot: costPerUnitOf is asked for on every keystroke of the feed form. */
const stocksCache = new WeakMap<Snapshot, FeedStock[]>()

function computeFeedStocks(s: Snapshot): FeedStock[] {
  const since = addDays(s.today, -13)
  const byId = new Map(s.feedItems.map((f) => [f.id, f]))
  // Dry kg drawn from each ingredient by ration logs: total and within the last 14 days.
  const drawn = new Map<string, { total: number; recent: number }>()
  for (const l of s.feedLogs) {
    const item = byId.get(l.feedItemId)
    if (!item || !isRation(item)) continue
    const recent = l.date >= since && l.date <= s.today
    for (const share of ingredientShares(item, dryEquivalentKg(item, l.qty))) {
      let d = drawn.get(share.feedItemId)
      if (!d) {
        d = { total: 0, recent: 0 }
        drawn.set(share.feedItemId, d)
      }
      d.total += share.dryKg
      if (recent) d.recent += share.dryKg
    }
  }
  const stocks = s.feedItems.map((item) => {
    let purchasedQty = 0
    let purchasedCost = 0
    for (const p of s.feedPurchases) {
      if (p.feedItemId !== item.id) continue
      purchasedQty += p.qty
      purchasedCost += p.totalCost
    }
    let usedQty = drawn.get(item.id)?.total ?? 0
    let recentQty = drawn.get(item.id)?.recent ?? 0
    for (const l of s.feedLogs) {
      if (l.feedItemId !== item.id) continue
      usedQty += l.qty
      if (l.date >= since && l.date <= s.today) recentQty += l.qty
    }
    const ration = isRation(item)
    const stockQty = ration ? 0 : purchasedQty - usedQty
    const costPerUnit = purchasedQty > 0 ? Math.round(purchasedCost / purchasedQty) : 0
    const dailyUsage = recentQty / 14
    const daysLeft = !ration && dailyUsage > 0 ? stockQty / dailyUsage : null
    return { item, purchasedQty, usedQty, stockQty, costPerUnit, dailyUsage, daysLeft }
  })
  // Rations are priced from their ingredients' cost per kg (already computed above).
  const costOf = (id: string) => stocks.find((st) => st.item.id === id)?.costPerUnit ?? 0
  for (const st of stocks) if (isRation(st.item)) st.costPerUnit = rationCostWith(st.item, costOf).perUnit
  return stocks
}

export function costPerUnitOf(s: Snapshot, feedItemId: string): number {
  const stock = feedStocks(s).find((f) => f.item.id === feedItemId)
  return stock?.costPerUnit ?? 0
}

/** Prices a feed log in paise. */
export type FeedCoster = (log: FeedLog) => number

/**
 * Cost of a feed log. A log carries `costAtLog` when it was priced on the phone that logged
 * it. A log without it (logged on a worker's phone, which has no purchase history) is priced
 * here from the purchases of that feed item dated on or before the log date: the weighted
 * average cost per unit of those purchases, falling back to the overall average when the log
 * predates every purchase, and 0 when the item was never bought. This makes the feed cost
 * independent of who logged the feed. A ration log is priced the same way through its
 * ingredients: its dry-equivalent kg split in recipe proportion, each share at that
 * ingredient's cost per kg on the log date.
 */
export function feedCoster(s: Snapshot): FeedCoster {
  interface Series {
    dates: string[]
    qty: number[]
    cost: number[]
  }
  const byItem = new Map<string, Series>()
  const purchases = [...s.feedPurchases].sort((a, b) => a.date.localeCompare(b.date))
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
    if (log.costAtLog !== undefined) return log.costAtLog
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
