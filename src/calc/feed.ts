import type { Snapshot } from './snapshot'
import type { FeedItem, FeedLog } from '../db/types'
import { addDays } from './dates'

export interface FeedStock {
  item: FeedItem
  purchasedQty: number
  usedQty: number
  stockQty: number
  /** Weighted average cost per unit across all purchases, in paise. 0 if never bought. */
  costPerUnit: number
  /** Average daily usage over the last 14 days. */
  dailyUsage: number
  /** Days of stock left at that usage; null if no usage. */
  daysLeft: number | null
}

export function feedStocks(s: Snapshot): FeedStock[] {
  const since = addDays(s.today, -13)
  return s.feedItems.map((item) => {
    let purchasedQty = 0
    let purchasedCost = 0
    for (const p of s.feedPurchases) {
      if (p.feedItemId !== item.id) continue
      purchasedQty += p.qty
      purchasedCost += p.totalCost
    }
    let usedQty = 0
    let recentQty = 0
    for (const l of s.feedLogs) {
      if (l.feedItemId !== item.id) continue
      usedQty += l.qty
      if (l.date >= since && l.date <= s.today) recentQty += l.qty
    }
    const stockQty = purchasedQty - usedQty
    const costPerUnit = purchasedQty > 0 ? Math.round(purchasedCost / purchasedQty) : 0
    const dailyUsage = recentQty / 14
    const daysLeft = dailyUsage > 0 ? stockQty / dailyUsage : null
    return { item, purchasedQty, usedQty, stockQty, costPerUnit, dailyUsage, daysLeft }
  })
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
 * independent of who logged the feed.
 */
export function feedCoster(s: Snapshot): FeedCoster {
  interface Series { dates: string[]; qty: number[]; cost: number[] }
  const byItem = new Map<string, Series>()
  const purchases = [...s.feedPurchases].sort((a, b) => a.date.localeCompare(b.date))
  for (const p of purchases) {
    let ser = byItem.get(p.feedItemId)
    if (!ser) { ser = { dates: [], qty: [], cost: [] }; byItem.set(p.feedItemId, ser) }
    const n = ser.dates.length
    ser.dates.push(p.date)
    ser.qty.push((ser.qty[n - 1] ?? 0) + p.qty)
    ser.cost.push((ser.cost[n - 1] ?? 0) + p.totalCost)
  }
  return (log) => {
    if (log.costAtLog !== undefined) return log.costAtLog
    const ser = byItem.get(log.feedItemId)
    if (!ser || ser.dates.length === 0) return 0
    let i = -1
    for (let k = 0; k < ser.dates.length && ser.dates[k] <= log.date; k++) i = k
    if (i < 0) i = ser.dates.length - 1
    return ser.qty[i] > 0 ? Math.round(log.qty * (ser.cost[i] / ser.qty[i])) : 0
  }
}

export function feedLogCost(s: Snapshot, log: FeedLog): number {
  return feedCoster(s)(log)
}
