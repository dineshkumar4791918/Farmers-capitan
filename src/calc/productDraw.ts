// What the farm's products took out of the farm (docs/PRODUCT_PLAN.md item 22): the milk or the
// harvest kept for them and still there, what left a lot's store, and what left the feed stock.
// Quantities only, so all of it is right on a worker's phone.
//
// Depends on types and dates alone, so that crop.ts and feed.ts can ask it what was drawn.

import type { OutputLog, Product, ProductLog } from '../db/types'
import type { Snapshot } from './snapshot'
import { addDays } from './dates'

/** Days back that milk and eggs kept for products still count as there to use. */
export const RAW_FRESH_DAYS = 2

/**
 * The logs whose product exists, in the order they are worked through: by date, and on one day
 * what was made before what was taken out, a batch made from another product after the others.
 */
export function liveProductLogs(s: Snapshot): ProductLog[] {
  const known = new Set(s.products.map((p) => p.id))
  const rank = (l: ProductLog) => (l.type !== 'made' ? 2 : l.inputs?.some((i) => i.kind === 'product') ? 1 : 0)
  return s.productLogs
    .filter((l) => known.has(l.productId))
    .sort((a, b) => a.date.localeCompare(b.date) || rank(a) - rank(b) || a.id.localeCompare(b.id))
}

/** What batches drew of each feed item, in all and by day. `logs` in date order. */
export function stockInputQty(logs: ProductLog[]): Map<string, { all: number; byDate: [string, number][] }> {
  const out = new Map<string, { all: number; byDate: [string, number][] }>()
  for (const l of logs) {
    for (const i of l.inputs ?? []) {
      if (i.kind !== 'stock' || !i.feedItemId || !i.qty) continue
      let drawn = out.get(i.feedItemId)
      if (!drawn) out.set(i.feedItemId, (drawn = { all: 0, byDate: [] }))
      drawn.all += i.qty
      const last = drawn.byDate.at(-1)
      if (last?.[0] === l.date) last[1] += i.qty
      else drawn.byDate.push([l.date, i.qty])
    }
  }
  return out
}

/** The farm's own raw material that went into one batch. */
export function ownRawQty(log: ProductLog): number {
  let qty = 0
  for (const i of log.inputs ?? []) if (i.kind === 'own') qty += i.qty ?? 0
  return qty
}

/** Every batch's draw on one raw material, in date order. */
function ownDraws(s: Snapshot, raw: Pick<Product, 'rawType' | 'rawCropTypeId'>): { date: string; qty: number }[] {
  const from = new Set(
    s.products
      .filter((p) => p.rawType === raw.rawType && (raw.rawType !== 'harvest' || p.rawCropTypeId === raw.rawCropTypeId))
      .map((p) => p.id),
  )
  return liveProductLogs(s)
    .filter((l) => from.has(l.productId))
    .map((l) => ({ date: l.date, qty: ownRawQty(l) }))
    .filter((d) => d.qty > 0)
}

/**
 * One crop's harvests in the crop's own unit, oldest first. A grade counted in another unit is
 * left out: kilos of copra are not nuts, and a batch draws nuts.
 */
function harvestsOfCrop(s: Snapshot, cropTypeId: string): OutputLog[] {
  const type = s.cropTypes.find((c) => c.id === cropTypeId)
  const lots = new Set([
    ...s.batches.filter((b) => b.cropTypeId === cropTypeId).map((b) => `batch:${b.id}`),
    ...s.animals.filter((a) => a.cropTypeId === cropTypeId).map((a) => `animal:${a.id}`),
  ])
  const otherUnit = new Set(type?.grades?.filter((g) => g.unit !== type.unit).map((g) => g.id))
  return s.outputLogs
    .filter(
      (o) => o.type === 'harvest' && lots.has(`${o.targetType}:${o.targetId}`) && !(o.grade && otherUnit.has(o.grade)),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}

/**
 * How much of each lot's stored harvest went into products, by lot id (a batch, or a tagged palm).
 * Each batch takes the oldest harvest in store on its day; what it used beyond that was never
 * logged, and is not taken from a harvest that came later.
 */
export function harvestDrawn(s: Snapshot): Map<string, number> {
  const out = new Map<string, number>()
  const crops = new Set(s.products.flatMap((p) => (p.rawType === 'harvest' && p.rawCropTypeId ? p.rawCropTypeId : [])))
  for (const rawCropTypeId of crops) {
    const store = harvestsOfCrop(s, rawCropTypeId)
      .filter((h) => h.disposition === 'stored')
      .map((h) => ({ lotId: h.targetId, date: h.date, left: h.qty }))
    let oldest = 0
    for (const draw of ownDraws(s, { rawType: 'harvest', rawCropTypeId })) {
      let need = draw.qty
      while (need > 0 && oldest < store.length && store[oldest].date <= draw.date) {
        const h = store[oldest]
        const taken = Math.min(need, h.left)
        out.set(h.lotId, (out.get(h.lotId) ?? 0) + taken)
        h.left -= taken
        need -= taken
        if (h.left <= 0) oldest += 1
      }
    }
  }
  return out
}

export interface RawOnHand {
  /** Everything logged of it in the days looked at, whatever became of it. */
  logged: number
  /** Of that, what was sold, taken home or fed back rather than kept for products. */
  elsewhere: number
  /** What batches recorded as used, which can be more than was kept. */
  used: number
  /** Kept and not yet used: a running balance that never goes below zero. */
  left: number
  unit: string
}

const RAW_UNIT: Partial<Record<Product['rawType'], string>> = { milk: 'litre', eggs: 'count' }

/**
 * The raw material on hand on `date`, a hint and never a limit. Milk and eggs older than
 * RAW_FRESH_DAYS are not there to be used; a harvest or manure keeps for as long as the snapshot
 * looks back.
 */
export function rawOnHand(
  s: Snapshot & { windowFrom?: string },
  raw: Pick<Product, 'rawType' | 'rawCropTypeId'>,
  date: string = s.today,
): RawOnHand {
  const { rawType, rawCropTypeId } = raw
  const spoils = rawType === 'milk' || rawType === 'eggs'
  const from = spoils ? addDays(date, -RAW_FRESH_DAYS) : (s.windowFrom ?? '')
  const inside = (row: { date: string }) => row.date >= from && row.date <= date
  const outputs =
    rawType === 'harvest'
      ? harvestsOfCrop(s, rawCropTypeId ?? '').filter(inside)
      : s.outputLogs.filter((o) => o.type === rawType && inside(o))
  const unit = s.cropTypes.find((c) => rawType === 'harvest' && c.id === rawCropTypeId)?.unit
  const out: RawOnHand = { logged: 0, elsewhere: 0, used: 0, left: 0, unit: unit ?? RAW_UNIT[rawType] ?? 'kg' }

  const moves: { date: string; qty: number }[] = []
  for (const o of outputs) {
    out.logged += o.qty
    if (o.disposition === 'stored') moves.push({ date: o.date, qty: o.qty })
    else out.elsewhere += o.qty
  }
  for (const d of ownDraws(s, raw).filter(inside)) {
    out.used += d.qty
    moves.push({ date: d.date, qty: -d.qty })
  }
  // On one day the milking comes before the batch.
  moves.sort((a, b) => a.date.localeCompare(b.date) || b.qty - a.qty)
  for (const m of moves) out.left = Math.max(0, out.left + m.qty)
  return out
}
