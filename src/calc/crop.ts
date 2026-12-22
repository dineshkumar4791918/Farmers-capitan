// What a season of a crop earned (docs/PRODUCT_PLAN.md item 15).
//
// A crop lot is a batch (src/db/types.ts): kind 'crop', species 'crop', the planting date as its
// entry date, the plot as its pen, the seed and planting as its purchase price. So every figure
// the batch machinery already computes — the inputs applied to it, the labour charged to it, the
// revenue of what it sold — arrives in its TargetSummary with no new arithmetic at all.
//
// This file adds the three numbers a crop farmer asks that an animal farmer does not:
//
//   harvested      how much came off it, in the crop type's own unit (kg, bags, bunches, nuts)
//   cost per unit  what one of those units cost to grow, every rupee of the season included
//   break-even     what the harvest still in store must fetch for the season to end at zero
//
// Nothing here is stored. All money is integer paise; quantities are in the crop type's unit.

import type { Batch, CropType, Language, OutputLog } from '../db/types'
import { isCropBatch, isCropLot } from '../db/types'
import type { Snapshot } from './snapshot'
import type { TargetSummary } from './summary'
import { daysBetween } from './dates'
import { harvestDrawn } from './productDraw'

/** The farm's crop lots, newest planting first. */
export function cropLots(s: Snapshot): Batch[] {
  return s.batches
    .filter(isCropLot)
    .sort((a, b) => b.entryDate.localeCompare(a.entryDate) || a.name.localeCompare(b.name))
}

/** The flocks: every batch that is neither a season nor a grove. What the Batches tab lists. */
export function flocks(s: Snapshot): Batch[] {
  return s.batches.filter((b) => !isCropBatch(b))
}

export function cropTypeOf(s: Snapshot, lot: Pick<Batch, 'cropTypeId'>): CropType | undefined {
  return lot.cropTypeId ? s.cropTypes.find((c) => c.id === lot.cropTypeId) : undefined
}

/**
 * A crop's name as this phone should read it: the Tamil name when the app is in Tamil and the
 * farmer gave one, else the name they typed. The stored name never changes, so a farm shared
 * between a Tamil phone and an English one shows each reader the name they entered.
 */
export function cropTypeName(type: Pick<CropType, 'name' | 'nameTa'> | undefined, language: Language): string {
  if (!type) return ''
  return language === 'ta' ? type.nameTa?.trim() || type.name : type.name
}

/** The harvest unit of a lot's crop type; 'kg' when the type has gone (a deleted crop type). */
export function harvestUnitOf(s: Snapshot, lot: Pick<Batch, 'cropTypeId'>): string {
  return cropTypeOf(s, lot)?.unit || 'kg'
}

/**
 * Harvest logs of one crop, oldest first. `targetType` is 'batch' for a season or a grove and
 * 'animal' for a tagged palm (item 16), which is why it is a parameter rather than assumed.
 */
export function harvestsFor(s: Snapshot, targetType: 'animal' | 'batch', targetId: string): OutputLog[] {
  return s.outputLogs
    .filter((o) => o.type === 'harvest' && o.targetType === targetType && o.targetId === targetId)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** Harvest logs of one lot, oldest first. */
export function harvestsOf(s: Snapshot, lotId: string): OutputLog[] {
  return harvestsFor(s, 'batch', lotId)
}

export interface CropSeason {
  lot: Batch
  type?: CropType
  unit: string
  active: boolean
  /** Days since planting, inclusive; stops on the day the season was ended. */
  days: number
  /** Everything harvested, in the crop type's unit. */
  harvestedQty: number
  /** Of that, what has been sold, taken home, made into products (item 22) and what is still in store. */
  soldQty: number
  homeQty: number
  toProductsQty: number
  storedQty: number
  /** Plants lost since planting (batch events of type 'died'), plants set into the gaps since (type 'added'), and the area planted. */
  lostCount: number
  addedCount: number
  areaPlanted?: number
  /** Every rupee of the season: seed and planting, inputs, treatments, its own expenses and its share of the shared ones. */
  cost: number
  /** What the sold harvest brought in, plus any sale recorded as a batch event. */
  revenue: number
  profit: number
  /** cost ÷ harvested. Missing until something has been harvested. */
  costPerUnit?: number
  /**
   * What one unit of the harvest still in store has to fetch for the season to end at zero.
   * Missing when nothing is in store (everything is sold or eaten, so the season is settled and
   * `profit` is the answer) — the screen says "All sold" instead. Zero when the season is
   * already ahead, which is the true answer: the rest is profit at any price.
   */
  breakEvenPrice?: number
  /** Average price the sold harvest actually fetched, for reading beside the break-even. */
  avgPriceSold?: number
}

/** Worked out for the whole farm at once, so one result per snapshot however many lots ask. */
const drawnCache = new WeakMap<Snapshot, Map<string, number>>()

export function drawnFrom(s: Snapshot, lotId: string): number {
  let drawn = drawnCache.get(s)
  if (!drawn) {
    drawn = harvestDrawn(s)
    drawnCache.set(s, drawn)
  }
  return drawn.get(lotId) ?? 0
}

/** Below this a quantity is what floating point left behind, not harvest: a price per unit of it would be absurd. */
const NOTHING = 1e-9

/**
 * One season's figures. `sum` is the lot's TargetSummary from computeFarm, which is where the
 * cost of the inputs, the labour and the shared expenses has already been worked out.
 */
export function cropSeason(s: Snapshot, lot: Batch, sum: TargetSummary): CropSeason {
  const type = cropTypeOf(s, lot)
  const unit = type?.unit || 'kg'
  const lastDay = lot.status === 'closed' && lot.closedDate ? lot.closedDate : s.today
  let harvestedQty = 0
  let soldQty = 0
  let homeQty = 0
  let keptQty = 0
  for (const h of harvestsOf(s, lot.id)) {
    harvestedQty += h.qty
    if (h.disposition === 'sold') soldQty += h.qty
    else if (h.disposition === 'stored') keptQty += h.qty
    else homeQty += h.qty
  }
  const toProductsQty = drawnFrom(s, lot.id)
  const left = keptQty - toProductsQty
  const storedQty = left > NOTHING ? left : 0
  const cost = sum.costBeforeShared + sum.sharedExpense
  const revenue = sum.revenue
  const costPerUnit = harvestedQty > 0 ? cost / harvestedQty : undefined
  const breakEvenPrice = storedQty > 0 ? Math.max(0, cost - revenue) / storedQty : undefined
  const avgPriceSold = soldQty > 0 ? sum.outputRevenue / soldQty : undefined
  return {
    lot,
    type,
    unit,
    active: lot.status === 'active',
    days: Math.max(0, daysBetween(lot.entryDate, lastDay)) + 1,
    harvestedQty,
    soldQty,
    homeQty,
    toProductsQty,
    storedQty,
    lostCount: sum.deaths ?? 0,
    addedCount: sum.addedCount ?? 0,
    areaPlanted: lot.areaPlanted,
    cost,
    revenue,
    profit: revenue - cost,
    costPerUnit,
    breakEvenPrice,
    avgPriceSold,
  }
}

/** The crop lots of the farm with their figures, for the Crops screen. */
export function cropSeasons(s: Snapshot, targets: Map<string, TargetSummary>): CropSeason[] {
  const out: CropSeason[] = []
  for (const lot of cropLots(s)) {
    const sum = targets.get(`batch:${lot.id}`)
    if (sum) out.push(cropSeason(s, lot, sum))
  }
  return out
}
