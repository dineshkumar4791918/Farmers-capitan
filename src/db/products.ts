// The write path of the products and productLogs tables (item 22). A product needs a name and a
// unit, is named once on the farm, and is never made from itself; a log keeps only what its type
// can hold. Who may edit or delete a log is canEditLog / canDeleteLog (db/logs.ts).

import type { FarmDB } from './db'
import { newId } from './db'
import { omit } from '../lib/omit'
import { todayISO } from '../calc/dates'
import type { Product, ProductByProduct, ProductInput, ProductLog } from './types'
import {
  keyOf,
  live,
  markDeleted,
  sameName,
  singleFlight,
  type DeleteResult,
  type Input,
  type SaveOptions,
  type SaveResult,
} from './writePath'

export type ProductSaveReason = 'required' | 'duplicate' | 'self'
export type ProductLogSaveReason = 'required' | 'missing_product'

const positive = (n: number | undefined): boolean => n !== undefined && Number.isFinite(n) && n > 0
const trimmed = (s: string | undefined): string | undefined => s?.trim() || undefined

/** Whether the chain of "made from" that starts at `from` arrives at `id`. */
export function madeFrom(products: Product[], from: string | undefined, id: string): boolean {
  const byId = new Map(products.map((p) => [p.id, p]))
  const seen = new Set<string>()
  for (let at = from; at && !seen.has(at); at = byId.get(at)?.rawProductId) {
    if (at === id) return true
    seen.add(at)
  }
  return false
}

/** A price and the day it was entered: a changed price is stamped today, an unchanged one keeps its date. */
function dated(price: number | undefined, was: number | undefined, wasOn: string | undefined) {
  if (!positive(price)) return { price: undefined, on: undefined }
  return { price, on: price === was ? wasOn : todayISO() }
}

/** Create a product, or rewrite one when `replaceId` is given. The price dates are set here, not by the caller. */
export function saveProduct(
  db: FarmDB,
  input: Input<Product>,
  opts: SaveOptions = {},
): Promise<SaveResult<ProductSaveReason>> {
  return singleFlight(keyOf('product', opts.replaceId, [JSON.stringify(input)]), async () => {
    const name = input.name.trim()
    const unit = input.unit.trim()
    if (!name || !unit) return { ok: false, reason: 'required' }
    const products = await db.products.where('farmId').equals(input.farmId).toArray()
    if (live(products).some((p) => p.id !== opts.replaceId && sameName(p.name, name))) {
      return { ok: false, reason: 'duplicate' }
    }
    const rawProductId = input.rawType === 'product' ? input.rawProductId : undefined
    if (opts.replaceId && madeFrom(products, rawProductId, opts.replaceId)) return { ok: false, reason: 'self' }
    const old = products.find((p) => p.id === opts.replaceId)
    const sale = dated(input.salePrice, old?.salePrice, old?.salePriceOn)
    const raw = dated(input.rawPrice, old?.rawPrice, old?.rawPriceOn)
    // Every optional field is named, so that one left out of an edit is cleared.
    const fields = {
      ...omit(input, 'farmId'),
      name,
      unit,
      nameTa: trimmed(input.nameTa),
      rawCropTypeId: input.rawType === 'harvest' ? input.rawCropTypeId : undefined,
      rawProductId,
      keepsDays: input.keepsDays,
      salePrice: sale.price,
      salePriceOn: sale.on,
      rawPrice: raw.price,
      rawPriceOn: raw.on,
    }
    if (opts.replaceId) {
      await db.products.update(opts.replaceId, fields)
      return { ok: true, id: opts.replaceId }
    }
    const id = newId()
    await db.products.add({ id, farmId: input.farmId, ...fields })
    return { ok: true, id }
  })
}

/** Soft-deletes the product; refused while a log names it or another product is made from it. */
export function deleteProduct(db: FarmDB, id: string): Promise<DeleteResult<'in_use'>> {
  return singleFlight(keyOf('product-delete', id, []), async () => {
    const row = await db.products.get(id)
    if (!row || row.deletedAt) return { ok: false, reason: 'missing' }
    const logs = live(await db.productLogs.where('farmId').equals(row.farmId).toArray())
    const products = live(await db.products.where('farmId').equals(row.farmId).toArray())
    const used =
      logs.some((l) => l.productId === id || l.inputs?.some((i) => i.productId === id)) ||
      products.some((p) => p.id !== id && p.rawProductId === id)
    if (used) return { ok: false, reason: 'in_use' }
    await markDeleted(db, 'products', id)
    return { ok: true }
  })
}

/**
 * The inputs of a batch as they are stored: a row needs a quantity, or, for a plain cost, a label,
 * and keeps only the fields of its kind.
 */
export function cleanInputs(inputs: ProductInput[] | undefined): ProductInput[] {
  const out: ProductInput[] = []
  for (const { id, kind, qty, unit, from, feedItemId, productId, label } of inputs ?? []) {
    if (kind === 'cost') {
      const name = trimmed(label)
      if (name) out.push({ id, kind, label: name })
      continue
    }
    if (!positive(qty)) continue
    out.push({
      id,
      kind,
      qty,
      ...(trimmed(unit) ? { unit: trimmed(unit) } : {}),
      ...(kind === 'bought' && trimmed(from) ? { from: trimmed(from) } : {}),
      ...(kind === 'stock' && feedItemId ? { feedItemId } : {}),
      ...(kind === 'product' && productId ? { productId } : {}),
    })
  }
  return out
}

/** The amounts that belong to a kept 'bought' or 'cost' input. */
function cleanCosts(costs: Record<string, number> | undefined, inputs: ProductInput[]) {
  const out: Record<string, number> = {}
  for (const i of inputs) {
    const paise = costs?.[i.id]
    if ((i.kind === 'bought' || i.kind === 'cost') && positive(paise)) out[i.id] = paise!
  }
  return Object.keys(out).length ? out : undefined
}

function cleanByProducts(rows: ProductByProduct[] | undefined): ProductByProduct[] | undefined {
  const out = (rows ?? [])
    .map((r) => ({ label: r.label.trim(), qty: r.qty, unit: r.unit.trim() }))
    .filter((r) => r.label && positive(r.qty))
  return out.length ? out : undefined
}

/** Record a batch made, or some sold, used at home or spoiled; rewrite a record when `replaceId` is given. */
export function saveProductLog(
  db: FarmDB,
  input: Input<ProductLog>,
  opts: SaveOptions = {},
): Promise<SaveResult<ProductLogSaveReason>> {
  return singleFlight(keyOf('productLog', opts.replaceId, [JSON.stringify(input)]), async () => {
    if (!input.date || !input.productId || !positive(input.qty)) return { ok: false, reason: 'required' }
    const product = await db.products.get(input.productId)
    if (!product || product.deletedAt || product.farmId !== input.farmId) {
      return { ok: false, reason: 'missing_product' }
    }
    const made = input.type === 'made'
    const inputs = made ? cleanInputs(input.inputs) : []
    const fields = {
      ...omit(input, 'farmId'),
      inputs: inputs.length ? inputs : undefined,
      inputCosts: made ? cleanCosts(input.inputCosts, inputs) : undefined,
      byProducts: made ? cleanByProducts(input.byProducts) : undefined,
      pricePerUnit: input.type === 'sold' && positive(input.pricePerUnit) ? input.pricePerUnit : undefined,
      notes: trimmed(input.notes),
    }
    if (opts.replaceId) {
      await db.productLogs.update(opts.replaceId, fields)
      return { ok: true, id: opts.replaceId }
    }
    const id = newId()
    await db.productLogs.add({ id, farmId: input.farmId, ...fields })
    return { ok: true, id }
  })
}

export function deleteProductLog(db: FarmDB, id: string): Promise<DeleteResult<never>> {
  return singleFlight(keyOf('productLog-delete', id, []), async () => {
    const row = await db.productLogs.get(id)
    if (!row || row.deletedAt) return { ok: false, reason: 'missing' }
    await markDeleted(db, 'productLogs', id)
    return { ok: true }
  })
}
