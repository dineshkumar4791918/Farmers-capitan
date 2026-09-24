// What a grove of trees yields and what a nut costs (docs/PRODUCT_PLAN.md item 16).
//
// A coconut palm is a dairy cow. It is acquired once, it eats every month, it produces in rounds
// for decades, and one day it is culled. The app has been able to describe that since item 1, so
// a standing crop reuses the two tables and the one choice it already offers:
//
//   grove        a batch with kind 'grove' — the whole stand counted together, which is what
//                most farmers keep, and what a farmer with two hundred palms will ever keep
//   tagged palm  an animal with kind 'tree' — one tree watched on its own, opt-in, for the
//                palms you suspect of not earning their manure
//
// Both stand on a plot, both are harvested in rounds, and a plot's costs already split between
// them by palm-days, because a grove's head count is its palms and a palm's is one. Nothing in
// the allocation engine knows this file exists.
//
// Two figures matter, and they are measured over different spans on purpose.
//
//   yield per palm per year   the trailing twelve months' harvest divided by the palms that
//                             bear. A year, because a palm's output is seasonal and any shorter
//                             window says more about the month than about the tree.
//   cost per nut              everything spent on the grove since the farm started recording it,
//                             divided by everything harvested in that time — but NOT what the
//                             palms cost to plant. A stand that bears for forty years must not
//                             load its establishment onto this year's nuts. The planting price
//                             is still in `profit`, where it belongs.
//
// Sale grades (nuts, tender nuts, copra) are counted separately and never summed: kilos of copra
// and counts of nuts are not the same quantity. The yield and the cost per unit use the crop
// type's own unit alone; the rest are shown beside them with what they fetched.

import type { Animal, Batch, CropGrade, CropType, Language, OutputLog } from '../db/types'
import { isGrove, isTree } from '../db/types'
import type { Snapshot, Target } from './snapshot'
import type { TargetSummary } from './summary'
import { addDays } from './dates'
import { cropTypeOf, harvestsFor } from './crop'
import { countOn } from './headcount'

/** The span every yield figure on a standing crop is measured over. */
export const YEAR_DAYS = 365

/** Groves: stands of trees counted as a whole. */
export function groves(s: Snapshot): Batch[] {
  return s.batches.filter(isGrove).sort((a, b) => a.name.localeCompare(b.name))
}

/** Palms tagged on their own. */
export function taggedTrees(s: Snapshot): Animal[] {
  return s.animals.filter(isTree).sort((a, b) => a.tagNo.localeCompare(b.tagNo, undefined, { numeric: true }))
}

/** Every standing crop on the farm, groves first, as calc targets. */
export function standingTargets(s: Snapshot): Target[] {
  return [
    ...groves(s).map((row) => ({ type: 'batch' as const, row })),
    ...taggedTrees(s).map((row) => ({ type: 'animal' as const, row })),
  ]
}

/** The trees a target stands for right now: a grove's palms, or one for a tagged palm. */
export function palmCount(s: Snapshot, t: Target): number {
  return t.type === 'batch' ? countOn(s, t, s.today) : t.row.status === 'active' ? 1 : 0
}

/**
 * The trees of a target that are bearing on a date.
 *
 * A grove is a planting cohort: its palms went in together and start bearing together, so one
 * date answers for all of them. A stand planted later is its own grove, which is also how a
 * farmer thinks of it ("the new block"). A grove with no bearing date recorded is read as not
 * bearing yet, and the screens say so rather than dividing by it.
 */
export function bearingCount(s: Snapshot, t: Target, date: string = s.today): number {
  const from = t.row.bearingFrom
  if (!from || from > date) return 0
  return palmCount(s, t)
}

/** Harvest rounds of a standing crop, oldest first. */
export function roundsOf(s: Snapshot, t: Target): OutputLog[] {
  return harvestsFor(s, t.type, t.row.id)
}

/** The grade a harvest was sold as, when the crop type names it. */
export function gradeOf(type: CropType | undefined, log: Pick<OutputLog, 'grade'>): CropGrade | undefined {
  return log.grade ? type?.grades?.find((g) => g.id === log.grade) : undefined
}

/** A grade's name in the reader's language, like a crop type's. */
export function gradeName(g: Pick<CropGrade, 'name' | 'nameTa'> | undefined, language: Language): string {
  if (!g) return ''
  return language === 'ta' ? g.nameTa?.trim() || g.name : g.name
}

/** What one sale grade brought in over a span. */
export interface GradeTotal {
  grade?: CropGrade
  /** The name to show; the crop type's own unit when the harvest carried no grade. */
  unit: string
  qty: number
  revenue: number
  /** True for the grade measured in the crop type's own unit, which is what the yield counts. */
  primary: boolean
  /** The quantity in the crop's own unit: the quantity itself for the primary grade, qty × the grade's factor for another with one, missing otherwise. */
  inUnit?: number
}

export interface StandingYear {
  target: Target
  type?: CropType
  name: string
  /** The crop type's own unit: what the yield and the cost per unit are counted in. */
  unit: string
  active: boolean
  palms: number
  bearingPalms: number
  /** Harvest in the crop's own unit over the trailing year, and over the year before it. */
  qtyYear: number
  qtyPriorYear: number
  /** Trailing year's harvest per bearing palm. Missing while nothing bears. */
  yieldPerPalmYear?: number
  priorYieldPerPalmYear?: number
  /** Everything harvested in the crop's own unit since the farm started recording. */
  harvestedQty: number
  /** Everything spent on it since then, the planting price included. */
  cost: number
  /** What the palms cost to plant or buy, which cost per unit deliberately leaves out. */
  plantingCost: number
  /** (cost − planting) ÷ harvested. Missing until something has been harvested. */
  costPerUnit?: number
  revenue: number
  profit: number
  /** Every grade harvested over the trailing year, the primary one first. */
  grades: GradeTotal[]
  /** The trailing year's harvest with every grade converted into the crop's unit, when every grade with a quantity can be. */
  qtyYearAll?: number
  yieldPerPalmYearAll?: number
}

/**
 * One standing crop's year. `sum` is its TargetSummary from computeFarm, which already holds the
 * inputs applied to it, the labour charged to it and its share of the plot — a grove is a batch
 * and a palm is an animal, so none of that had to be written twice.
 */
export function standingYear(s: Snapshot, t: Target, sum: TargetSummary): StandingYear {
  const type = cropTypeOf(s, t.row)
  const unit = type?.unit || 'nos'
  const yearFrom = addDays(s.today, -YEAR_DAYS)
  const priorFrom = addDays(s.today, -2 * YEAR_DAYS)
  const rounds = roundsOf(s, t)

  let qtyYear = 0
  let qtyPriorYear = 0
  let harvestedQty = 0
  const byGrade = new Map<string, GradeTotal>()
  for (const r of rounds) {
    const g = gradeOf(type, r)
    const rUnit = g?.unit ?? r.unit
    // Only the crop's own unit is a yield: nuts and kilos of copra do not add up.
    const primary = rUnit === unit
    if (primary) {
      harvestedQty += r.qty
      if (r.date >= yearFrom) qtyYear += r.qty
      else if (r.date >= priorFrom) qtyPriorYear += r.qty
    }
    if (r.date >= yearFrom) {
      const key = g?.id ?? `~${rUnit}`
      const row = byGrade.get(key) ?? { grade: g, unit: rUnit, qty: 0, revenue: 0, primary, inUnit: 0 }
      row.qty += r.qty
      const factor = primary ? 1 : g?.perUnit
      if (row.inUnit !== undefined) row.inUnit = factor && factor > 0 ? row.inUnit + r.qty * factor : undefined
      if (r.disposition === 'sold') row.revenue += r.qty * (r.pricePerUnit ?? 0)
      byGrade.set(key, row)
    }
  }

  const palms = palmCount(s, t)
  const bearingPalms = bearingCount(s, t)
  const bearingPrior = bearingCount(s, t, addDays(s.today, -YEAR_DAYS))
  const cost = sum.costBeforeShared + sum.sharedExpense
  const plantingCost = sum.purchasePrice
  const growing = cost - plantingCost
  // Nuts and copra add up only when the farmer said what a kilo of copra is worth in nuts.
  const gradeRows = [...byGrade.values()]
  const convertible = gradeRows.length > 0 && gradeRows.every((g) => g.inUnit !== undefined)
  const qtyYearAll = convertible ? gradeRows.reduce((a, g) => a + (g.inUnit ?? 0), 0) : undefined
  return {
    target: t,
    type,
    name: t.type === 'animal' ? t.row.tagNo : t.row.name,
    unit,
    active: t.row.status === 'active',
    palms,
    bearingPalms,
    qtyYear,
    qtyPriorYear,
    yieldPerPalmYear: bearingPalms > 0 ? qtyYear / bearingPalms : undefined,
    priorYieldPerPalmYear: bearingPrior > 0 && qtyPriorYear > 0 ? qtyPriorYear / bearingPrior : undefined,
    harvestedQty,
    cost,
    plantingCost,
    costPerUnit: harvestedQty > 0 ? growing / harvestedQty : undefined,
    revenue: sum.revenue,
    profit: sum.revenue - cost,
    grades: gradeRows.sort((a, b) => Number(b.primary) - Number(a.primary) || b.qty - a.qty),
    qtyYearAll,
    yieldPerPalmYearAll: qtyYearAll !== undefined && bearingPalms > 0 ? qtyYearAll / bearingPalms : undefined,
  }
}

/** Every standing crop with its figures, for the Crops screen and Home. */
export function standingYears(s: Snapshot, targets: Map<string, TargetSummary>): StandingYear[] {
  const out: StandingYear[] = []
  for (const t of standingTargets(s)) {
    const sum = targets.get(`${t.type}:${t.row.id}`)
    if (sum) out.push(standingYear(s, t, sum))
  }
  return out
}

/**
 * The palms a farmer should look at: tagged trees of one crop, ranked by what they gave over the
 * trailing year, weakest first, with the bottom quarter marked.
 *
 * This is the sell signal of item 3 with one word changed. A doe that eats more than she gains is
 * sold; a palm that bears a third of what its neighbours bear is replaced. Only tagged palms can
 * be ranked — a grove counted as a whole has no inside — and fewer than four of them is not a
 * ranking, so the caller is told how many there were.
 */
export interface PalmRank {
  year: StandingYear
  /** Position, weakest first. */
  rank: number
  /** In the bottom quarter of at least four tagged palms of this crop. */
  weak: boolean
}

export function rankPalms(s: Snapshot, targets: Map<string, TargetSummary>, cropTypeId?: string): PalmRank[] {
  const trees = taggedTrees(s).filter((a) => a.status === 'active' && (!cropTypeId || a.cropTypeId === cropTypeId))
  const years = trees
    .map((row) => {
      const t = { type: 'animal' as const, row }
      const sum = targets.get(`animal:${row.id}`)
      return sum ? standingYear(s, t, sum) : undefined
    })
    .filter((y): y is StandingYear => !!y && y.bearingPalms > 0)
  years.sort((a, b) => a.qtyYear - b.qtyYear || a.name.localeCompare(b.name))
  const cut = years.length >= 4 ? Math.max(1, Math.floor(years.length / 4)) : 0
  return years.map((year, i) => ({ year, rank: i + 1, weak: i < cut }))
}
