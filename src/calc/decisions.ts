// Three decisions over the ledger the app already keeps (docs/PRODUCT_PLAN.md, Deferred:
// "Decisions on top of the ledger"). None needs a new row: each is a way of reading the
// summary, the sell signals and the purchases that were already there.
//
//   which seller's goats, and which breed, have earned their feed   → rankByGroup
//   which pen turns a rupee of feed into the most kilos               → gainPerRupeeByPen
//   what changed in the money this month that deserves a look        → moneyAlerts

import type { Snapshot } from './snapshot'
import type { TargetSummary } from './summary'
import type { SellSignal } from './sellSignal'
import { isSellSpecies, SELL_WINDOW_DAYS } from './sellSignal'
import { penOn } from './headcount'
import { addDays } from './dates'
import { monthKey } from './reports'
import { isTree, type Animal } from '../db/types'

// --- cull or buy again: by source, by breed -------------------------------------

export interface GroupRow {
  /** The source or breed as recorded; '' when the farmer left it blank. */
  key: string
  heads: number
  sold: number
  /** Mean of the animals that have one. */
  avgAdgKg?: number
  avgFcr?: number
  /** Mean profit after shared costs per head, paise. */
  avgProfit: number
}

/**
 * The farm's goats and sheep grouped by where they came from or what breed they are, best
 * earners first. Sold and standing animals both count: a seller is judged on what their
 * animals earned, not on which are still here. A palm is not a goat and is left out.
 */
export function rankByGroup(s: Snapshot, targets: Map<string, TargetSummary>, by: 'source' | 'breed'): GroupRow[] {
  const groups = new Map<string, { rows: TargetSummary[]; sold: number }>()
  for (const a of s.animals) {
    if (isTree(a) || !isSellSpecies(a.species) || a.status === 'dead' || a.status === 'transferred') continue
    const sum = targets.get(`animal:${a.id}`)
    if (!sum) continue
    const key = (a[by] ?? '').trim()
    const g = groups.get(key) ?? { rows: [], sold: 0 }
    g.rows.push(sum)
    if (a.status === 'sold') g.sold++
    groups.set(key, g)
  }
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : undefined)
  const out: GroupRow[] = []
  for (const [key, g] of groups) {
    out.push({
      key,
      heads: g.rows.length,
      sold: g.sold,
      avgAdgKg: mean(g.rows.map((r) => r.adgKg).filter((x): x is number => x !== undefined)),
      avgFcr: mean(g.rows.map((r) => r.fcr).filter((x): x is number => x !== undefined)),
      avgProfit: mean(g.rows.map((r) => r.profitAfter)) ?? 0,
    })
  }
  return out.sort((a, b) => b.avgProfit - a.avgProfit || b.heads - a.heads)
}

// --- ration comparison: gain per rupee, by pen ------------------------------------

export interface PenGainRow {
  penId: string
  name: string
  /** Goats and sheep in the pen today with a usable pair of weighings in the window. */
  heads: number
  gainKg: number
  /** Their feed over the window, direct and pen-shared, paise. */
  feedCost: number
  /** Kilos gained per ₹100 of feed; missing until something was fed. */
  kgPer100?: number
  /** What the pen was fed most of over the window, by quantity, at most two names. */
  fed: string[]
}

/**
 * Which pen's ration turns feed into weight. The sell signal already works out each goat's
 * gain and feed over the trailing 30 days (calc/sellSignal.ts); this adds them up by the pen
 * the goat is in today. Two pens on two rations for a month is what it needs to say anything.
 */
export function gainPerRupeeByPen(s: Snapshot, signals: Map<string, SellSignal>): PenGainRow[] {
  const rows = new Map<string, PenGainRow>()
  const penOfAnimal = new Map<string, string>()
  for (const a of s.animals) {
    if (a.status !== 'active' || isTree(a)) continue
    const sig = signals.get(a.id)
    if (!sig || sig.gainKg === undefined) continue
    const penId = penOn(s, { type: 'animal', row: a }, s.today) ?? a.penId
    if (!penId) continue
    penOfAnimal.set(a.id, penId)
    const pen = s.pens.find((p) => p.id === penId)
    const row = rows.get(penId) ?? { penId, name: pen?.name ?? '?', heads: 0, gainKg: 0, feedCost: 0, fed: [] }
    row.heads++
    row.gainKg += sig.gainKg
    row.feedCost += sig.feedCost
    rows.set(penId, row)
  }
  const from = addDays(s.today, -SELL_WINDOW_DAYS)
  const qtyByPenItem = new Map<string, Map<string, number>>()
  for (const l of s.feedLogs) {
    if (l.date < from || l.date > s.today || l.wasted) continue
    const penId =
      l.targetType === 'pen' ? l.targetId : l.targetType === 'animal' ? penOfAnimal.get(l.targetId) : undefined
    if (!penId || !rows.has(penId)) continue
    const m = qtyByPenItem.get(penId) ?? new Map<string, number>()
    m.set(l.feedItemId, (m.get(l.feedItemId) ?? 0) + l.qty)
    qtyByPenItem.set(penId, m)
  }
  for (const row of rows.values()) {
    row.kgPer100 = row.feedCost > 0 ? row.gainKg / (row.feedCost / 10000) : undefined
    row.fed = [...(qtyByPenItem.get(row.penId) ?? new Map<string, number>()).entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 2)
      .map(([id]) => s.feedItems.find((f) => f.id === id)?.name ?? '?')
  }
  return [...rows.values()].sort((a, b) => (b.kgPer100 ?? -1) - (a.kgPer100 ?? -1))
}

// --- money alerts -------------------------------------------------------------------

/** A feed item bought dearer this month than over the three months before. */
export const FEED_PRICE_CREEP_PCT = 15
export const RECENT_DAYS = 30
export const BEFORE_DAYS = 90

export type MoneyAlert =
  | { kind: 'feedPrice'; itemId: string; name: string; pct: number; recentPerUnit: number; beforePerUnit: number }
  | {
      kind: 'deaths'
      count: number
      lastMonth: number
      /** Purchase value of what died this month, paise. */ value: number
    }

/**
 * What in the money changed enough this month to be worth a look on the morning screen.
 * Feed price creep: an item whose average price over the last 30 days is 15 % or more above
 * its average over the 90 days before that, both with purchases. Deaths: more this month than
 * last, or three or more, with the purchase value they took with them.
 */
export function moneyAlerts(s: Snapshot): MoneyAlert[] {
  const out: MoneyAlert[] = []
  const recentFrom = addDays(s.today, -RECENT_DAYS)
  const beforeFrom = addDays(recentFrom, -BEFORE_DAYS)
  const acc = new Map<string, { rq: number; rc: number; bq: number; bc: number }>()
  for (const p of s.feedPurchases) {
    if (p.date > s.today || p.date < beforeFrom || !(p.qty > 0)) continue
    const a = acc.get(p.feedItemId) ?? { rq: 0, rc: 0, bq: 0, bc: 0 }
    if (p.date >= recentFrom) {
      a.rq += p.qty
      a.rc += p.totalCost
    } else {
      a.bq += p.qty
      a.bc += p.totalCost
    }
    acc.set(p.feedItemId, a)
  }
  for (const [itemId, a] of acc) {
    if (!(a.rq > 0 && a.bq > 0 && a.bc > 0)) continue
    const recentPerUnit = a.rc / a.rq
    const beforePerUnit = a.bc / a.bq
    const pct = (recentPerUnit / beforePerUnit - 1) * 100
    if (pct >= FEED_PRICE_CREEP_PCT) {
      const name = s.feedItems.find((f) => f.id === itemId)?.name ?? '?'
      out.push({ kind: 'feedPrice', itemId, name, pct, recentPerUnit, beforePerUnit })
    }
  }
  const thisMonth = monthKey(s.today)
  const lastMonth = monthKey(addDays(`${thisMonth}-01`, -1))
  let count = 0
  let last = 0
  let value = 0
  const died = (a: Animal) => a.status === 'dead' && a.exitDate
  for (const a of s.animals) {
    if (!died(a) || isTree(a)) continue
    const m = monthKey(a.exitDate!)
    if (m === thisMonth) {
      count++
      value += a.purchasePrice ?? 0
    } else if (m === lastMonth) last++
  }
  for (const e of s.batchEvents) {
    if (e.type !== 'died') continue
    const m = monthKey(e.date)
    if (m === thisMonth) {
      count += e.count
      const b = s.batches.find((x) => x.id === e.batchId)
      if (b && b.initialCount > 0) value += ((b.purchasePrice ?? 0) / b.initialCount) * e.count
    } else if (m === lastMonth) last += e.count
  }
  if (count > 0 && (count > last || count >= 3))
    out.push({ kind: 'deaths', count, lastMonth: last, value: Math.round(value) })
  return out
}
