// What a screen reads out of IndexedDB, and how much of it.
//
// The app used to hold every row of all fourteen tables in memory and recompute the whole farm
// on every change. That is linear in the farm's entire history: fine for the first season,
// heavy after three years of daily logging on a low-end phone, and paid on every cold open and
// every save — the two moments a farmer actually waits.
//
// The tables split in two by how they grow.
//
//   Core     farm, pens, animals, batches, batch events, feed items, feed purchases, expenses,
//            breedings, pen moves, crop types, products, product logs. These grow with the herd and with things that happen to it:
//            a few hundred rows after years. Always loaded whole, because almost every screen
//            needs to name an animal or price a feed item.
//
//   History  feed logs, weight logs, output logs, health logs. Three a day, every day, for
//            ever. These are the ones that make the farm unbounded, and the ones that are
//            loaded by a window.
//
// Every history read below is served by an index declared in db.ts (`date`, or
// `[targetType+targetId]`), so a window costs what the window holds and not what the farm has
// ever held.
//
// Lifetime figures have not gone anywhere. A per-target one (an animal's feed cost, its FCR,
// its profit) is inherently every log that animal ever had, so the screens that show one ask
// for the whole history and say so while it loads. A farm-wide one that is only a sum — feed
// stock, which is everything bought minus everything fed — is added up by streaming an index
// here instead, and never becomes an array in memory at all.

import type { EntityTable } from 'dexie'
import { db as appDb, TABLE_NAMES, type FarmDB, type TableName } from './db'
import type { FeedItem, FeedLog, FeedPurchase, OutputLog, ProductLog } from './types'
import { addDays } from '../calc/dates'
import { stockInputQty } from '../calc/productDraw'

/** Tables loaded whole: bounded by the size of the herd, not by how long it has been kept. */
export const CORE_TABLES = [
  'farms',
  'pens',
  'animals',
  'batches',
  'batchEvents',
  'feedItems',
  'feedPurchases',
  'expenses',
  'breedings',
  'penMoves',
  'cropTypes',
  'products',
  'productLogs',
] as const satisfies readonly TableName[]

/** Tables loaded by a window: one row per logged event, for ever. */
export const HISTORY_TABLES = [
  'feedLogs',
  'weightLogs',
  'outputLogs',
  'healthLogs',
] as const satisfies readonly TableName[]

export type CoreTable = (typeof CORE_TABLES)[number]
export type HistoryTable = (typeof HISTORY_TABLES)[number]

// Every table is in exactly one of the two lists; a table added to db.ts and to neither is a
// compile error here rather than a row that silently stops loading.
const _allTablesCovered: readonly TableName[] = [...CORE_TABLES, ...HISTORY_TABLES] satisfies readonly TableName[]
if (import.meta.env?.DEV && _allTablesCovered.length !== TABLE_NAMES.length) {
  throw new Error(`loaders.ts covers ${_allTablesCovered.length} tables, db.ts has ${TABLE_NAMES.length}`)
}

/**
 * Days of history a screen holds by default. Long enough for everything the morning asks —
 * today's and yesterday's logs, the fortnight of usage behind "days of feed left", a month of
 * weights behind a gain — and short enough that the first paint does not wait on three years.
 */
export const WINDOW_DAYS = 120

/** The first date a window covers, given today. */
export const windowStart = (today: string, days = WINDOW_DAYS): string => addDays(today, -days)

/** Rows that are not soft-deleted. Deleted rows stay in the tables so the deletion syncs. */
export const live = <T extends { deletedAt?: string }>(rows: T[]): T[] => rows.filter((r) => !r.deletedAt)

type Dated = { id: string; date: string; deletedAt?: string }

/**
 * One history table from `from` onwards, straight off its `date` index. Passing no `from`
 * reads the table whole, which is what the screens that show a lifetime figure ask for.
 */
export async function readHistory<T extends Dated>(table: EntityTable<T, 'id'>, from?: string): Promise<T[]> {
  const rows = from ? await table.where('date').aboveOrEqual(from).toArray() : await table.toArray()
  return live(rows)
}

/**
 * Every history row of one animal or batch, however old. What an animal page needs and all it
 * needs: served by the `[targetType+targetId]` index, so it costs that animal's history rather
 * than the farm's.
 */
export async function readHistoryForTarget<T extends Dated & { targetType: string; targetId: string }>(
  table: EntityTable<T, 'id'>,
  targetType: string,
  targetId: string,
): Promise<T[]> {
  return live(await table.where('[targetType+targetId]').equals([targetType, targetId]).toArray())
}

/** Lifetime quantities per feed item, for stock and days-left, without holding a single log. */
export interface FeedTotals {
  /** feedItemId -> quantity ever bought, in the item's own unit. */
  purchasedQty: Map<string, number>
  /** feedItemId -> what those purchases cost, in paise. */
  purchasedCost: Map<string, number>
  /** feedItemId -> quantity ever fed or put into a product, rations charged to their ingredients as dry kg. */
  usedQty: Map<string, number>
  /** feedItemId -> quantity used the same ways in the last 14 days, which is what "days left" divides by. */
  recentQty: Map<string, number>
  /**
   * feedItemId -> kg cut off the farm's own fodder and fed rather than sold (item 17). Stock
   * counts it; its cost is a lifetime figure the owner's summary works out (calc/fodder.ts).
   */
  grownQty: Map<string, number>
}

const bump = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n)

/**
 * Adds up every feed purchase, every feed log and the feed that went into products (item 22) in
 * the database, one row at a time, keeping only the running totals. This is the one lifetime
 * figure the morning screen needs, and doing it this way is what lets the morning screen stop
 * loading a lifetime of logs to get it.
 *
 * `charge` turns a ration log into the dry kilos it drew from each ingredient; it is passed in
 * so this file does not have to know what a ration is (calc/ration.ts does).
 */
export async function readFeedTotals(
  db: FarmDB,
  today: string,
  items: FeedItem[],
  charge: (item: FeedItem, log: Pick<FeedLog, 'feedItemId' | 'qty'>) => { feedItemId: string; dryKg: number }[],
  /** cropTypeId -> feedItemId for the fodder crops (item 17); a cutting fed back is stock of that item. */
  fodderInto: Map<string, string> = new Map(),
): Promise<FeedTotals> {
  const since = addDays(today, -13)
  const byId = new Map(items.map((f) => [f.id, f]))
  const totals: FeedTotals = {
    purchasedQty: new Map(),
    purchasedCost: new Map(),
    usedQty: new Map(),
    recentQty: new Map(),
    grownQty: new Map(),
  }
  if (fodderInto.size > 0) {
    // Which lot is which crop, read once; then every cutting fed back or put in store (hay,
    // silage) off a fodder lot is stock: the same rule as calc/fodder.ts cuttingIsFeed.
    const cropOf = new Map<string, string>()
    await db.batches.each((b) => {
      if (!b.deletedAt && b.cropTypeId && fodderInto.has(b.cropTypeId)) cropOf.set(b.id, b.cropTypeId)
    })
    await db.outputLogs.each((o: OutputLog) => {
      if (o.deletedAt || o.type !== 'harvest' || o.targetType !== 'batch') return
      if (o.disposition !== 'fed_back' && o.disposition !== 'stored') return
      const crop = cropOf.get(o.targetId)
      if (crop) bump(totals.grownQty, fodderInto.get(crop)!, o.qty)
    })
  }
  await db.feedPurchases.each((p: FeedPurchase) => {
    if (p.deletedAt) return
    bump(totals.purchasedQty, p.feedItemId, p.qty)
    bump(totals.purchasedCost, p.feedItemId, p.totalCost)
  })
  const draw = (l: Pick<FeedLog, 'feedItemId' | 'qty' | 'date'>) => {
    const recent = l.date >= since && l.date <= today
    const item = byId.get(l.feedItemId)
    for (const share of item ? charge(item, l) : [{ feedItemId: l.feedItemId, dryKg: l.qty }]) {
      bump(totals.usedQty, share.feedItemId, share.dryKg)
      if (recent) bump(totals.recentQty, share.feedItemId, share.dryKg)
    }
  }
  await db.feedLogs.each((l: FeedLog) => {
    if (!l.deletedAt) draw(l)
  })
  // A log whose product is gone counts nowhere, as in calc/productDraw.ts liveProductLogs.
  const products = new Set<string>()
  await db.products.each((p) => {
    if (!p.deletedAt) products.add(p.id)
  })
  await db.productLogs.each((l: ProductLog) => {
    if (l.deletedAt || !products.has(l.productId)) return
    for (const [feedItemId, { all }] of stockInputQty([l])) draw({ feedItemId, date: l.date, qty: all })
  })
  return totals
}

/** The core tables, whole. */
export async function readCore(db: FarmDB = appDb) {
  const [
    farms,
    pens,
    animals,
    batches,
    batchEvents,
    feedItems,
    feedPurchases,
    expenses,
    breedings,
    penMoves,
    cropTypes,
    products,
    productLogs,
  ] = await Promise.all(CORE_TABLES.map((t) => db.table(t).toArray()))
  return {
    farms: live(farms),
    pens: live(pens),
    animals: live(animals),
    batches: live(batches),
    batchEvents: live(batchEvents),
    feedItems: live(feedItems),
    feedPurchases: live(feedPurchases),
    expenses: live(expenses),
    breedings: live(breedings),
    penMoves: live(penMoves),
    cropTypes: live(cropTypes),
    products: live(products),
    productLogs: live(productLogs),
  }
}
