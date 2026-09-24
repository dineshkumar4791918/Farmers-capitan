import type { Batch, Farm, GrowthCurve, GrowthCurvePoint } from '../db/types'
import type { Snapshot } from './snapshot'
import i18n, { type TranslationKey } from '../i18n'
import type { TargetSummary } from './summary'
import { daysBetween } from './dates'
import { lastDayOnFarm } from './headcount'

/** Weight of a day-old chick; the curve is anchored here at day 0. */
export const CHICK_WEIGHT_KG = 0.042

export const COBB500_ID = 'cobb500'
export const GENERIC_BROILER_ID = 'generic-broiler'
/** Stored on a batch to switch the comparison off. */
export const NO_CURVE_ID = 'none'

/** Cobb 500 as-hatched, approximate, from the published performance guide (see docs/PRODUCT_PLAN.md). */
export const COBB500_CURVE: GrowthCurve = {
  id: COBB500_ID,
  name: 'Cobb 500',
  points: [
    { day: 7, weightKg: 0.19, fcr: 0.9, mortalityPct: 1.0 },
    { day: 14, weightKg: 0.49, fcr: 1.1, mortalityPct: 1.5 },
    { day: 21, weightKg: 0.95, fcr: 1.25, mortalityPct: 2.0 },
    { day: 28, weightKg: 1.52, fcr: 1.4, mortalityPct: 2.5 },
    { day: 35, weightKg: 2.16, fcr: 1.52, mortalityPct: 3.0 },
    { day: 42, weightKg: 2.85, fcr: 1.65, mortalityPct: 3.5 },
  ],
}

/** A slower, less efficient broiler for other breeds: about 8 % lighter, 5 % worse FCR, a little more loss. */
export const GENERIC_BROILER_CURVE: GrowthCurve = {
  id: GENERIC_BROILER_ID,
  name: 'Generic broiler',
  points: [
    { day: 7, weightKg: 0.17, fcr: 0.95, mortalityPct: 1.2 },
    { day: 14, weightKg: 0.45, fcr: 1.15, mortalityPct: 1.8 },
    { day: 21, weightKg: 0.87, fcr: 1.32, mortalityPct: 2.4 },
    { day: 28, weightKg: 1.4, fcr: 1.48, mortalityPct: 3.0 },
    { day: 35, weightKg: 1.98, fcr: 1.6, mortalityPct: 3.6 },
    { day: 42, weightKg: 2.62, fcr: 1.74, mortalityPct: 4.2 },
  ],
}

export const BUILTIN_CURVES: GrowthCurve[] = [COBB500_CURVE, GENERIC_BROILER_CURVE]

export function isBuiltInCurve(id: string): boolean {
  return BUILTIN_CURVES.some((c) => c.id === id)
}

/**
 * Built-in curves that carry a name of ours rather than a breed's. Cobb 500 is a breed: it is
 * written the same in both languages and is not here. The name stored on an edited copy of a
 * built-in, and every name the farmer typed, is left exactly as it is.
 */
const BUILTIN_CURVE_NAME_KEYS: Record<string, TranslationKey> = {
  [GENERIC_BROILER_ID]: 'onTrack.nameGenericBroiler',
}

/**
 * A curve's name as it should be read on the screen: translated only while the curve still carries
 * the built-in name. Rename it in Settings and the name you typed is what you see, in both languages.
 */
export function curveName(curve: Pick<GrowthCurve, 'id' | 'name'>): string {
  const builtIn = BUILTIN_CURVES.some((b) => b.id === curve.id && b.name === curve.name)
  const key = builtIn ? BUILTIN_CURVE_NAME_KEYS[curve.id] : undefined
  return key ? i18n.t(key) : curve.name
}

/** Points sorted by day with empty or duplicate days dropped, so lookups can assume order. */
export function normalizePoints(points: GrowthCurvePoint[]): GrowthCurvePoint[] {
  const byDay = new Map<number, GrowthCurvePoint>()
  for (const p of points) {
    if (!(p.day > 0) || !(p.weightKg > 0)) continue
    byDay.set(p.day, {
      day: p.day,
      weightKg: p.weightKg,
      fcr: Math.max(0, p.fcr || 0),
      mortalityPct: Math.max(0, p.mortalityPct || 0),
    })
  }
  return [...byDay.values()].sort((a, b) => a.day - b.day)
}

/** All curves available on a farm: built-ins (replaced by an edited copy of the same id) plus custom ones. */
export function curvesFor(farm: Pick<Farm, 'growthCurves'>): GrowthCurve[] {
  const custom = farm.growthCurves ?? []
  const out = BUILTIN_CURVES.map((b) => custom.find((c) => c.id === b.id) ?? b)
  for (const c of custom) if (!isBuiltInCurve(c.id)) out.push(c)
  return out
}

/** The curve id a batch is compared against, before resolving it: chicken defaults to Cobb 500; a laying flock to none, it is not growing for the table. */
export function curveIdFor(batch: Pick<Batch, 'species' | 'growthCurveId' | 'kind'>): string {
  if (batch.growthCurveId) return batch.growthCurveId
  if (batch.kind === 'layer') return NO_CURVE_ID
  return batch.species === 'chicken' ? COBB500_ID : NO_CURVE_ID
}

export function curveForBatch(
  farm: Pick<Farm, 'growthCurves'>,
  batch: Pick<Batch, 'species' | 'growthCurveId' | 'kind'>,
): GrowthCurve | undefined {
  const id = curveIdFor(batch)
  if (id === NO_CURVE_ID) return undefined
  const c = curvesFor(farm).find((x) => x.id === id)
  if (!c || normalizePoints(c.points).length === 0) return undefined
  // The batch page and its chart legend read this name straight off the curve, so it comes out
  // translated here. Nothing is stored: curvesFor still hands the saved name to the editor.
  const shown = curveName(c)
  return shown === c.name ? c : { ...c, name: shown }
}

/** Age in days of a batch on a date: days since entry plus the age it arrived at. */
export function batchAge(batch: Pick<Batch, 'entryDate' | 'ageAtArrivalDays'>, date: string): number {
  return daysBetween(batch.entryDate, date) + (batch.ageAtArrivalDays ?? 0)
}

function lerp(a: number, b: number, f: number): number {
  return a + (b - a) * f
}

/**
 * Expected values at an age. Linear between rows; before the first row the weight runs from the
 * day-0 chick weight and mortality from 0, while FCR holds the first row's value; after the last
 * row the last segment's slope continues.
 */
export function expectedAt(curve: GrowthCurve, day: number): GrowthCurvePoint {
  const pts = normalizePoints(curve.points)
  if (pts.length === 0) return { day, weightKg: CHICK_WEIGHT_KG, fcr: 0, mortalityPct: 0 }
  const d = Math.max(0, day)
  const first = pts[0]
  const last = pts[pts.length - 1]
  if (d <= first.day) {
    const f = first.day === 0 ? 1 : d / first.day
    return {
      day: d,
      weightKg: lerp(CHICK_WEIGHT_KG, first.weightKg, f),
      fcr: first.fcr,
      mortalityPct: lerp(0, first.mortalityPct, f),
    }
  }
  if (d >= last.day) {
    const prev =
      pts.length > 1 ? pts[pts.length - 2] : { day: 0, weightKg: CHICK_WEIGHT_KG, fcr: last.fcr, mortalityPct: 0 }
    const span = last.day - prev.day || 1
    const f = (d - last.day) / span
    return {
      day: d,
      weightKg: last.weightKg + (last.weightKg - prev.weightKg) * f,
      fcr: last.fcr + (last.fcr - prev.fcr) * f,
      mortalityPct: last.mortalityPct + (last.mortalityPct - prev.mortalityPct) * f,
    }
  }
  let i = 1
  while (pts[i].day < d) i += 1
  const a = pts[i - 1],
    b = pts[i]
  const f = (d - a.day) / (b.day - a.day)
  return {
    day: d,
    weightKg: lerp(a.weightKg, b.weightKg, f),
    fcr: lerp(a.fcr, b.fcr, f),
    mortalityPct: lerp(a.mortalityPct, b.mortalityPct, f),
  }
}

export type Verdict = 'ok' | 'warn' | 'bad'

/** Green within 5 % behind, amber up to 15 % behind, red beyond. Being ahead is always green. */
export function verdictFor(behindPct: number): Verdict {
  if (behindPct <= 5) return 'ok'
  if (behindPct <= 15) return 'warn'
  return 'bad'
}

export type CheckKind = 'weight' | 'mortality' | 'fcr'

export interface Check {
  kind: CheckKind
  /** Age the comparison is made at (the sample's age for weight, today for mortality). */
  day: number
  expected: number
  /** Missing when the batch has not logged what the check needs. */
  actual?: number
  /** Positive = worse than the curve (lighter, more deaths, more feed per kg); negative = better. */
  behindPct?: number
  verdict?: Verdict
}

export interface OnTrack {
  curve: GrowthCurve
  /** Age today (or on the day the batch closed). */
  day: number
  weight: Check
  mortality: Check
  fcr: Check
}

/** Percent by which `actual` is worse than `expected`; `higherIsWorse` flips the sign for mortality and FCR. */
export function behindPct(actual: number, expected: number, higherIsWorse: boolean): number {
  if (expected <= 0) return actual > 0 && higherIsWorse ? 100 : 0
  const gap = ((expected - actual) / expected) * 100
  return higherIsWorse ? -gap : gap
}

function finish(c: Check, actual: number | undefined, higherIsWorse: boolean): Check {
  if (actual === undefined) return c
  const b = behindPct(actual, c.expected, higherIsWorse)
  return { ...c, actual, behindPct: b, verdict: verdictFor(b) }
}

/**
 * Compares a batch against its curve. Weight uses the last sample at the sample's own age; mortality
 * uses today's cumulative loss; FCR reuses the summary's cumulative FCR (two samples) or, with one sample,
 * feed kg over gain from chick weight, both compared at the last sample's age.
 */
export function checkBatch(
  s: Snapshot,
  batch: Batch,
  sum?: Pick<
    TargetSummary,
    'fcr' | 'feedQtyKg' | 'mortalityPct' | 'currentCount' | 'soldCount' | 'deaths' | 'initialCount' | 'addedCount'
  >,
): OnTrack | undefined {
  const curve = curveForBatch(s.farm, batch)
  if (!curve) return undefined
  const asOf = lastDayOnFarm({ type: 'batch', row: batch }, s.today)
  const day = batchAge(batch, asOf)

  const samples = s.weightLogs
    .filter((w) => w.targetType === 'batch' && w.targetId === batch.id)
    .sort((a, b) => a.date.localeCompare(b.date))
  const last = samples[samples.length - 1]
  const sampleDay = last ? batchAge(batch, last.date) : day
  const atSample = expectedAt(curve, sampleDay)
  const weight = finish({ kind: 'weight', day: sampleDay, expected: atSample.weightKg }, last?.weightKg, false)

  let deaths = 0,
    added = 0,
    sold = 0
  for (const e of s.batchEvents) {
    if (e.batchId !== batch.id) continue
    if (e.type === 'died') deaths += e.count
    else if (e.type === 'added') added += e.count
    else sold += e.count
  }
  const heads = batch.initialCount + added
  const mortalityActual = sum?.mortalityPct ?? (heads > 0 ? (deaths / heads) * 100 : 0)
  const mortality = finish(
    { kind: 'mortality', day, expected: expectedAt(curve, day).mortalityPct },
    mortalityActual,
    true,
  )

  let fcrActual = sum?.fcr
  if (fcrActual === undefined && last && sum && sum.feedQtyKg > 0) {
    const birds = (sum.currentCount ?? Math.max(0, heads - deaths - sold)) + (sum.soldCount ?? sold)
    const gain = (last.weightKg - CHICK_WEIGHT_KG) * birds
    if (gain > 0) fcrActual = sum.feedQtyKg / gain
  }
  const fcr = finish({ kind: 'fcr', day: sampleDay, expected: atSample.fcr }, fcrActual, true)

  return { curve, day, weight, mortality, fcr }
}

/** Reference weights for a chart, one point per day from `from` to `to`. */
export function referenceWeights(curve: GrowthCurve, from: number, to: number): { day: number; weightKg: number }[] {
  const out: { day: number; weightKg: number }[] = []
  for (let d = Math.max(0, Math.floor(from)); d <= to; d += 1)
    out.push({ day: d, weightKg: expectedAt(curve, d).weightKg })
  return out
}
