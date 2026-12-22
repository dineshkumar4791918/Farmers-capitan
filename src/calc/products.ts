// What a batch of paneer cost, what a kilo of it costs on average, and whether making it earned
// more than selling the milk (docs/PRODUCT_PLAN.md item 22).
//
// Stock of a product is a running quantity and a running value. A batch adds what it made and
// what that cost; a sale, home use, spoilage and a later batch made from it take quantity out at
// the average of that moment. So the logs are worked through in date order, once, however late
// they were entered.
//
// Nothing here is stored. A cost that cannot be worked out is absent and says what is missing:
// no figure, no zero. Money is paise, a unit cost is not rounded.

import type { FeedLog, Language, Product, ProductInput, ProductLog } from '../db/types'
import type { FullSnapshot, Snapshot } from './snapshot'
import { computeFarm, type FarmSummary } from './summary'
import { daysBetween } from './dates'
import { feedCoster, type FeedCoster } from './feed'
import { fodderInto } from './fodder'
import { rawCostOn } from './keeping'
import { liveProductLogs, ownRawQty } from './productDraw'
import { omit } from '../lib/omit'

/**
 * What kept a batch's cost from being worked out. 'inputs' is a batch that says nothing of what
 * went in; 'history' is not loaded here, rather than not logged.
 */
export type Missing = 'feed' | 'output' | 'harvest' | 'amount' | 'stockPrice' | 'product' | 'history' | 'inputs'

export interface BatchCost {
  log: ProductLog
  known: boolean
  /** Absent when not known, as is costPerUnit, which also needs a quantity made. */
  cost?: number
  costPerUnit?: number
  missing: Missing[]
  /** What went in besides the farm's own raw material, as far as it could be priced. */
  other: number
  /** The farm's own raw material that went in. */
  ownRawQty: number
  /** What making it earned over selling the raw. Needs both prices, the inputs recorded and every other input priced, not the raw's cost. */
  againstRaw?: number
}

export interface ProductState {
  product: Product
  /** Below zero when more was taken out than was ever recorded as made. */
  qty: number
  /** False while stock on hand includes a batch whose cost is not known. */
  costKnown: boolean
  /** The running average, which is also the break-even price. Absent when not known or nothing is in stock. */
  costPerUnit?: number
  /** Sale price less cost per unit. */
  margin?: number
  /** The day the oldest stock on hand was made, first in first out. For its age only, never its cost. */
  oldestOn?: string
  pastKeeping: boolean
  /** Oldest first, as are the movements: sold, used at home, spoiled. */
  batches: BatchCost[]
  movements: ProductLog[]
}

export interface ProductBook {
  byId: Map<string, ProductState>
  revenue: number
  /** Paid for bought and plain-cost inputs. */
  cashOut: number
  /** Feed stock used up, which was paid for when it was bought. */
  stockCost: number
  /** Of `stockCost`, what the farm grew itself: part of a batch's cost, and already in the fodder lot's own. */
  grownStockCost: number
  /** Money that moved, one per sale and one per batch that was paid for. */
  cashRows: { date: string; revenue: number; cost: number; label: string }[]
}

type History = { s: FullSnapshot; f: FarmSummary }
/** `grown` is the part of a cost that the farm's own fodder lots already carry. */
type Price = { ok: true; cost: number; grown?: number } | { ok: false; missing: Missing }
const unpriced = (missing: Missing): Price => ({ ok: false, missing })

/** Below this a quantity is what floating point left behind, not stock. */
const NOTHING = 1e-9

/** A product's stock as the logs are worked through. `value` means something only while `costKnown`. */
interface Running {
  qty: number
  value: number
  costKnown: boolean
}

function averageOf(r: Running): number | undefined {
  return r.costKnown && r.qty > 0 ? r.value / r.qty : undefined
}

function takeOut(r: Running, qty: number) {
  const average = averageOf(r) ?? 0
  r.qty -= qty
  r.value -= qty * average
  settle(r)
}

function putIn(r: Running, qty: number, cost: number | undefined) {
  // A save refuses such a batch; one that arrives anyway adds no stock and prices nothing.
  if (!(qty > 0)) return
  // Stock below zero was taken out before this batch was entered: it comes out of this batch, at
  // this batch's cost, so what is left is priced by the batch alone.
  const short = Math.max(0, -r.qty)
  r.qty += qty
  if (cost === undefined) r.costKnown = false
  else r.value += cost - (cost / qty) * short
  settle(r)
}

/** With nothing left there is nothing left to price, and an incomplete batch is forgotten. */
function settle(r: Running) {
  if (Math.abs(r.qty) < NOTHING) r.qty = 0
  if (r.qty <= 0) {
    r.value = 0
    r.costKnown = true
  }
}

/** A full snapshot asked about on its own is summarised once, so the raw costs kept with its summary are found again. */
const ownHistory = new WeakMap<Snapshot, History>()

function historyOf(s: Snapshot & { windowFrom?: string }): History | undefined {
  if (s.windowFrom !== undefined) return undefined
  let h = ownHistory.get(s)
  if (!h) {
    h = { s: s as FullSnapshot, f: computeFarm(s) }
    ownHistory.set(s, h)
  }
  return h
}

/** A product's name in the farm's language. */
export function productName(p: Pick<Product, 'name' | 'nameTa'>, language: Language): string {
  return language === 'ta' ? p.nameTa?.trim() || p.name : p.name
}

/** What the farm's own raw material in a batch cost to produce. */
function ownPrice(product: Product, qty: number, date: string, history: () => History | undefined): Price {
  if (product.rawType === 'manure') return { ok: true, cost: 0 }
  if (product.rawType === 'other' || product.rawType === 'product') return unpriced('output')
  const h = history()
  if (!h) return unpriced('history')
  const raw = rawCostOn(h.s, h.f, product, date)
  return raw.ok ? { ok: true, cost: qty * raw.perUnit } : unpriced(raw.missing)
}

/** Prices a feed stock input the way a feed log of it on that day would be. */
function stockPricer(s: Snapshot, history: () => History | undefined): (i: ProductInput, date: string) => Price {
  const grown = new Set(fodderInto(s).values())
  let priced: { coster: FeedCoster; paidFor: FeedCoster; bought: Set<string> } | undefined
  return (i, date) => {
    if (!i.feedItemId) return unpriced('stockPrice')
    // What the farm grew is priced by what growing it cost, which only the history knows.
    if (grown.has(i.feedItemId) && !history()) return unpriced('history')
    if (!priced) {
      const cut = grown.size > 0 ? (history()?.f.grownPurchases ?? []) : []
      const purchases = [...s.feedPurchases, ...cut]
      const coster = feedCoster(s, purchases)
      priced = {
        coster,
        // The same average with the farm's own cuttings at nothing: what of it was money paid.
        paidFor:
          cut.length > 0 ? feedCoster(s, [...s.feedPurchases, ...cut.map((p) => ({ ...p, totalCost: 0 }))]) : coster,
        bought: new Set(purchases.map((p) => p.feedItemId)),
      }
    }
    const asFed: FeedLog = {
      id: i.id,
      farmId: s.farm.id,
      date,
      session: 'morning',
      feedItemId: i.feedItemId,
      qty: i.qty ?? 0,
      targetType: 'pen',
      targetId: '',
    }
    const cost = priced.coster(asFed)
    if (cost <= 0 && !priced.bought.has(i.feedItemId)) return unpriced('stockPrice')
    return { ok: true, cost, grown: cost - priced.paidFor(asFed) }
  }
}

/** The products and logs without a price on them, whatever this phone happens to hold. */
function withoutMoney(s: Snapshot): Snapshot {
  return {
    ...s,
    products: s.products.map((p) => omit(p, 'salePrice', 'salePriceOn', 'rawPrice', 'rawPriceOn')),
    productLogs: s.productLogs.map((l) => omit(l, 'inputCosts', 'pricePerUnit')),
  }
}

/**
 * Every product's stock, cost and batches, and what products brought in and cost the farm.
 *
 * `full` is the whole history and its summary, for a caller whose own snapshot is a window;
 * without it, what needs a history is missing 'history'. `money: false` is a worker's book:
 * quantities, and no figure in rupees.
 *
 * `rawCost: false` leaves what the farm's own raw material cost unworked (manure is still
 * nothing): a batch that used any is missing 'history', and so is every figure built on it, a
 * cost, a cost per unit, a margin, and the price of a product made from it, which `againstRaw`
 * takes off. Only for a caller that reads revenue, cashOut, stockCost and grownStockCost.
 */
export function productBook(
  snapshot: Snapshot,
  opts: { full?: { s: FullSnapshot; f: FarmSummary }; money?: boolean; rawCost?: boolean } = {},
): ProductBook {
  const money = opts.money !== false
  const s = money ? snapshot : withoutMoney(snapshot)
  // Asked for only when an input needs it: summarising a farm is not free.
  const history = () => opts.full ?? historyOf(snapshot)
  const stockPrice = stockPricer(s, history)
  const rawHistory = opts.rawCost === false ? () => undefined : history

  const book: ProductBook = { byId: new Map(), revenue: 0, cashOut: 0, stockCost: 0, grownStockCost: 0, cashRows: [] }
  const running = new Map<string, Running>()
  for (const product of s.products) {
    running.set(product.id, { qty: 0, value: 0, costKnown: true })
    book.byId.set(product.id, { product, qty: 0, costKnown: true, pastKeeping: false, batches: [], movements: [] })
  }

  const priceOf = (product: Product, log: ProductLog, i: ProductInput): Price => {
    const qty = i.qty ?? 0
    switch (i.kind) {
      case 'own':
        return ownPrice(product, qty, log.date, rawHistory)
      case 'bought':
      case 'cost': {
        const paid = log.inputCosts?.[i.id]
        return paid !== undefined && paid > 0 ? { ok: true, cost: paid } : unpriced('amount')
      }
      case 'stock':
        return stockPrice(i, log.date)
      case 'product': {
        const from = running.get(i.productId ?? '')
        const average = from && averageOf(from)
        return average === undefined ? unpriced('product') : { ok: true, cost: qty * average }
      }
    }
  }

  const costOf = (product: Product, log: ProductLog): BatchCost => {
    const batch: BatchCost = { log, known: false, missing: [], other: 0, ownRawQty: ownRawQty(log) }
    if (!money) return batch
    const missing = new Set<Missing>()
    let own = 0
    let paid = 0
    let otherKnown = true
    if (!log.inputs?.length) {
      missing.add('inputs')
      otherKnown = false
    }
    for (const i of log.inputs ?? []) {
      const price = priceOf(product, log, i)
      if (!price.ok) {
        missing.add(price.missing)
        if (i.kind !== 'own') otherKnown = false
        continue
      }
      if (i.kind === 'own') own += price.cost
      else batch.other += price.cost
      if (i.kind === 'bought' || i.kind === 'cost') paid += price.cost
      if (i.kind === 'stock') {
        book.stockCost += price.cost
        book.grownStockCost += price.grown ?? 0
      }
    }
    if (paid > 0) {
      book.cashOut += paid
      book.cashRows.push({ date: log.date, revenue: 0, cost: paid, label: product.name })
    }
    batch.missing = [...missing]
    batch.known = missing.size === 0
    if (batch.known) {
      batch.cost = batch.other + own
      if (log.qty > 0) batch.costPerUnit = batch.cost / log.qty
    }
    if (otherKnown) batch.againstRaw = againstRaw(product, log, batch.other)
    return batch
  }

  for (const log of liveProductLogs(s)) {
    const state = book.byId.get(log.productId)!
    const stock = running.get(log.productId)!
    if (log.type !== 'made') {
      state.movements.push(log)
      takeOut(stock, log.qty)
      if (log.type === 'sold' && money) {
        const revenue = log.qty * (log.pricePerUnit ?? 0)
        book.revenue += revenue
        book.cashRows.push({ date: log.date, revenue, cost: 0, label: state.product.name })
      }
      continue
    }
    // Every input is priced before any is taken out, so two draws on one product cost the same.
    const batch = costOf(state.product, log)
    state.batches.push(batch)
    for (const i of log.inputs ?? []) {
      const from = i.kind === 'product' ? running.get(i.productId ?? '') : undefined
      if (from) takeOut(from, i.qty ?? 0)
    }
    putIn(stock, log.qty, batch.cost)
  }

  for (const state of book.byId.values()) {
    const { product } = state
    const stock = running.get(product.id)!
    state.qty = stock.qty
    state.costKnown = money && stock.costKnown
    state.costPerUnit = money ? averageOf(stock) : undefined
    if (product.salePrice && state.costPerUnit !== undefined) state.margin = product.salePrice - state.costPerUnit
    state.oldestOn = oldestOnHand(state)
    state.pastKeeping =
      product.keepsDays !== undefined &&
      state.oldestOn !== undefined &&
      daysBetween(state.oldestOn, s.today) > product.keepsDays
  }
  return book
}

/** First in first out, so what is on hand is the last of what was made: count back from the newest batch. */
function oldestOnHand({ qty, batches }: ProductState): string | undefined {
  if (qty <= 0) return undefined
  let left = qty
  for (let i = batches.length - 1; i >= 0; i--) {
    left -= Math.max(0, batches[i].log.qty)
    if (left < NOTHING) return batches[i].log.date
  }
  return batches[0]?.log.date
}

/**
 * What making a batch earned over selling its raw material, at the product's listed prices.
 * `otherCost` is every input but the farm's own raw. What the raw cost to produce is on both
 * sides and cancels, so this needs no feed logs. Undefined unless both prices are set.
 */
export function againstRaw(product: Product, log: ProductLog, otherCost: number): number | undefined {
  if (!product.salePrice || !product.rawPrice) return undefined
  return log.qty * product.salePrice - otherCost - ownRawQty(log) * product.rawPrice
}

/** What the batches made since `from` earned over selling their raw, as far as it is known. */
export function againstRawSince(book: ProductBook, from: string): number {
  let sum = 0
  for (const { batches } of book.byId.values()) {
    for (const b of batches) if (b.log.date >= from) sum += b.againstRaw ?? 0
  }
  return sum
}
