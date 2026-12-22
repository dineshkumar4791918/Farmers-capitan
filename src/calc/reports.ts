import type { Snapshot } from './snapshot'
import type { FeedPurchase, FeedUnit, OutputType, OutputUnit } from '../db/types'
import { addDays, inclusiveDays, maxDate, minDate } from './dates'
import { feedCoster } from './feed'
import { liveProductLogs } from './productDraw'
import { feedLogDryKg, isRation } from './ration'

export interface MonthRow {
  month: string
  revenue: number
  cost: number
  profit: number
}

export function monthKey(date: string): string {
  return date.slice(0, 7)
}

export function monthStart(month: string): string {
  return `${month}-01`
}
export function monthEnd(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return `${month}-${String(last).padStart(2, '0')}`
}

/** Last `n` month keys ending at the snapshot's month, oldest first. */
export function lastMonths(today: string, n: number): string[] {
  const [y, m] = today.split('-').map(Number)
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1))
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

export interface ProductCashRow {
  date: string
  kind: 'sold' | 'bought' | 'cost'
  /** The product's name. */
  name: string
  /** How much was sold or bought, and who from, or what the money was for. */
  detail: string
  /** Paise in for 'sold', out for the others. Absent for a sale with no price: not known, not 0. */
  amount?: number
}

/**
 * The money products moved, a row for each sale and each input that was paid for. Feed stock that
 * went into a batch is not here: that money moved the day the feed was bought.
 */
export function productCash(s: Snapshot): ProductCashRow[] {
  const products = new Map(s.products.map((p) => [p.id, p]))
  const out: ProductCashRow[] = []
  for (const log of liveProductLogs(s)) {
    const { name, unit } = products.get(log.productId)!
    const { date } = log
    if (log.type === 'sold') {
      const amount = log.pricePerUnit === undefined ? undefined : log.qty * log.pricePerUnit
      out.push({ date, kind: 'sold', name, detail: `${log.qty} ${unit}`, amount })
    } else if (log.type === 'made') {
      for (const i of log.inputs ?? []) {
        const amount = log.inputCosts?.[i.id] ?? 0
        if ((i.kind !== 'bought' && i.kind !== 'cost') || amount <= 0) continue
        const detail = i.kind === 'cost' ? i.label : [i.from, i.qty, i.unit].filter(Boolean).join(' ')
        out.push({ date, kind: i.kind, name, detail: detail ?? '', amount })
      }
    }
  }
  return out
}

/** Cash-basis monthly revenue and cost. Expenses are prorated by day across their period. */
export function monthlyCashFlow(s: Snapshot, months: string[]): MonthRow[] {
  const rows = new Map<string, MonthRow>()
  for (const m of months) rows.set(m, { month: m, revenue: 0, cost: 0, profit: 0 })
  const add = (date: string, field: 'revenue' | 'cost', v: number) => {
    const r = rows.get(monthKey(date))
    if (r) r[field] += v
  }

  for (const a of s.animals) {
    add(a.entryDate, 'cost', a.purchasePrice ?? 0)
    if (a.status === 'sold' && a.exitDate) add(a.exitDate, 'revenue', a.exitPrice ?? 0)
  }
  for (const b of s.batches) add(b.entryDate, 'cost', b.purchasePrice ?? 0)
  for (const e of s.batchEvents) {
    if (e.type === 'sold') add(e.date, 'revenue', e.price ?? 0)
    else if (e.type === 'added') add(e.date, 'cost', e.price ?? 0)
  }
  for (const o of s.outputLogs) if (o.disposition === 'sold') add(o.date, 'revenue', o.qty * (o.pricePerUnit ?? 0))
  for (const p of s.feedPurchases) add(p.date, 'cost', p.totalCost)
  for (const h of s.healthLogs) add(h.date, 'cost', h.cost ?? 0)
  for (const p of productCash(s)) add(p.date, p.kind === 'sold' ? 'revenue' : 'cost', p.amount ?? 0)
  for (const e of s.expenses) {
    const total = inclusiveDays(e.periodStart, e.periodEnd)
    if (total <= 0) continue
    for (const m of months) {
      const from = maxDate(e.periodStart, monthStart(m))
      const to = minDate(e.periodEnd, monthEnd(m))
      const d = inclusiveDays(from, to)
      if (d > 0) rows.get(m)!.cost += e.amount * (d / total)
    }
  }
  for (const r of rows.values()) r.profit = r.revenue - r.cost
  return months.map((m) => rows.get(m)!)
}

export interface FeedUsageRow {
  itemId: string
  name: string
  unit: FeedUnit
  /** Quantity logged, in the item's unit (trough units for a ration). */
  qty: number
  cost: number
  /** Kg the logs represent (calc/ration.ts feedLogDryKg): qty for a kg item, dry-equivalent kg for a ration, 0 otherwise. */
  dryKg: number
  ration: boolean
}

export function feedUsage(
  s: Snapshot,
  from: string,
  to: string,
  purchases: FeedPurchase[] = s.feedPurchases,
): FeedUsageRow[] {
  const map = new Map<string, FeedUsageRow>()
  const costOf = feedCoster(s, purchases)
  for (const l of s.feedLogs) {
    if (l.date < from || l.date > to) continue
    const item = s.feedItems.find((f) => f.id === l.feedItemId)
    if (!item) continue
    let r = map.get(item.id)
    if (!r) {
      r = { itemId: item.id, name: item.name, unit: item.unit, qty: 0, cost: 0, dryKg: 0, ration: isRation(item) }
      map.set(item.id, r)
    }
    r.qty += l.qty
    r.cost += costOf(l)
    r.dryKg += feedLogDryKg(s, l)
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost)
}

export interface OutputTotal {
  type: OutputType
  unit: OutputUnit
  qty: number
  revenue: number
}

export function outputTotals(s: Snapshot, from: string, to: string): OutputTotal[] {
  const map = new Map<string, OutputTotal>()
  for (const o of s.outputLogs) {
    if (o.date < from || o.date > to) continue
    const k = `${o.type}:${o.unit}`
    let r = map.get(k)
    if (!r) {
      r = { type: o.type, unit: o.unit, qty: 0, revenue: 0 }
      map.set(k, r)
    }
    r.qty += o.qty
    if (o.disposition === 'sold') r.revenue += o.qty * (o.pricePerUnit ?? 0)
  }
  return [...map.values()]
}

export function periodFrom(today: string, months: number | null): string {
  if (months === null) return '0000-01-01'
  return addDays(monthStart(lastMonths(today, months)[0]), 0)
}
