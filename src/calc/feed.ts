import type { Snapshot } from './snapshot'
import type { FeedItem } from '../db/types'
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
