// Rations: soaked or sprouted feed prepared from dry ingredients (backlog item 9).
//
// A ration is a FeedItem of kind 'ration' with a recipe (dry kg of existing kg feed items per
// prepared batch), the wet kg one batch yields, and a trough unit (kg, bucket or mug) with its
// wet weight. The farmer logs trough units; everything else is derived here on a dry basis:
//
//   batch dry kg      = Σ recipe.dryKg
//   dry per wet kg    = batch dry kg ÷ yield wet kg
//   dry-equivalent kg = units × wet kg per unit × dry per wet kg
//   ingredient shares = dry-equivalent kg × (ingredient dry kg ÷ batch dry kg)
//   cost per dry kg   = Σ (ingredient share of one dry kg × ingredient cost per kg)
//
// Worked example (docs/REQUIREMENTS.md §4): corn 10 kg + millet 5 kg dry, 27 kg wet yield,
// bucket = 3 kg wet: one bucket = 1.667 kg dry = 1.111 kg corn + 0.556 kg millet.
// Nothing here is stored; feed.ts, summary.ts, reports.ts and sellSignal.ts call in.

import type { Snapshot } from './snapshot'
import type { FeedItem, FeedLog, RationIngredient } from '../db/types'
import { costPerUnitOf } from './feed'

export function isRation(item: FeedItem | undefined): boolean {
  return item?.kind === 'ration'
}

/** Dry kg of ingredients in one prepared batch. */
export function batchDryKg(item: FeedItem): number {
  let sum = 0
  for (const ing of item.recipe ?? []) sum += ing.dryKg > 0 ? ing.dryKg : 0
  return sum
}

/** Dry kg per wet kg of the prepared ration; 0 until the recipe and yield are both set. */
export function dryPerWetKg(item: FeedItem): number {
  const y = item.yieldWetKg ?? 0
  return y > 0 ? batchDryKg(item) / y : 0
}

/** Wet kg of one trough unit: 1 for a ration logged in kg, else the measured bucket or mug weight. */
export function unitWetKg(item: FeedItem): number {
  if (item.unit === 'kg') return 1
  return item.unitWetKg && item.unitWetKg > 0 ? item.unitWetKg : 0
}

/** Dry kg in one trough unit. */
export function dryPerUnit(item: FeedItem): number {
  return unitWetKg(item) * dryPerWetKg(item)
}

/** Dry-equivalent kg of `qtyUnits` trough units of the ration. */
export function dryEquivalentKg(item: FeedItem, qtyUnits: number): number {
  return qtyUnits > 0 ? qtyUnits * dryPerUnit(item) : 0
}

/** How `dryKg` of the ration splits across its ingredients, in recipe proportion. */
export function ingredientShares(item: FeedItem, dryKg: number): RationIngredient[] {
  const total = batchDryKg(item)
  if (total <= 0 || dryKg <= 0) return []
  return (item.recipe ?? [])
    .filter((ing) => ing.dryKg > 0)
    .map((ing) => ({ feedItemId: ing.feedItemId, dryKg: dryKg * (ing.dryKg / total) }))
}

export interface RationCost {
  /** Paise per dry kg of the ration at the ingredients' current cost per kg. */
  perDryKg: number
  /** Paise per trough unit (dry per unit × per dry kg), rounded. */
  perUnit: number
  /** Ingredients that have never been bought, so they count as 0 in the price. */
  uncosted: string[]
}

/** Cost of the ration from an ingredient pricer (paise per kg of the ingredient). */
export function rationCostWith(item: FeedItem, costOf: (feedItemId: string) => number): RationCost {
  let perDryKg = 0
  const uncosted: string[] = []
  for (const share of ingredientShares(item, 1)) {
    const c = costOf(share.feedItemId)
    if (c > 0) perDryKg += share.dryKg * c
    else uncosted.push(share.feedItemId)
  }
  return { perDryKg, perUnit: Math.round(dryPerUnit(item) * perDryKg), uncosted }
}

/** Cost of the ration at today's weighted-average ingredient prices. */
export function rationCost(s: Snapshot, item: FeedItem): RationCost {
  return rationCostWith(item, (id) => costPerUnitOf(s, id))
}

/** Paise per dry kg of the ration today (0 for every ingredient never bought). */
export function rationCostPerDryKg(s: Snapshot, item: FeedItem): number {
  return rationCost(s, item).perDryKg
}

/** What a feed log of `qtyUnits` of the ration costs when logged today (owner; paise). */
export function rationLogCost(s: Snapshot, item: FeedItem, qtyUnits: number): number {
  return Math.round(dryEquivalentKg(item, qtyUnits) * rationCostPerDryKg(s, item))
}

/**
 * Kg of feed a log represents for FCR and usage: the dry-equivalent kg of a ration log, the
 * quantity of a kg-unit item, and 0 for bundles, litres and anything else not measured in kg.
 */
export function feedLogDryKg(s: Snapshot, log: Pick<FeedLog, 'feedItemId' | 'qty'>): number {
  const item = s.feedItems.find((f) => f.id === log.feedItemId)
  if (!item) return 0
  if (isRation(item)) return dryEquivalentKg(item, log.qty)
  return item.unit === 'kg' ? log.qty : 0
}

/**
 * What one feed log draws from the stock, item by item. A plain item draws its own quantity; a
 * ration draws dry kilos from each of its ingredients and nothing of itself, because it is made
 * to order and never sits in a store.
 *
 * The same rule feedStocks applies, as a function of one log, so the lifetime totals can be
 * added up by streaming the feed-log index without holding the logs (src/db/loaders.ts).
 */
export function chargeFeedLog(item: FeedItem, log: Pick<FeedLog, 'feedItemId' | 'qty'>): RationIngredient[] {
  if (!isRation(item)) return [{ feedItemId: log.feedItemId, dryKg: log.qty }]
  // The ration counts its own usage in trough units — that is what the Feed screen shows for it —
  // and draws dry kilos from each ingredient, whose stock is what actually falls. Its own stock
  // stays 0 either way: it is made to order and never sits in a store.
  return [{ feedItemId: item.id, dryKg: log.qty }, ...ingredientShares(item, dryEquivalentKg(item, log.qty))]
}
