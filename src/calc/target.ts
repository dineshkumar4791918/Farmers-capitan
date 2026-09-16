import { addDays } from './dates'

/**
 * Progress towards an animal's target sale weight (backlog item 12, "Entry weight").
 *
 *   progress %      = last weight ÷ target × 100
 *   still to gain   = target − last weight
 *   days to target  = ceil(still to gain ÷ daily gain)
 *   projected date  = the last weighing date + days to target
 *
 * Nothing is stored: the target lives on the Animal row, the weight comes from the weight logs
 * and the daily gain from the animal's summary. Without a weight there is no figure at all
 * (the page shows nothing rather than a broken one), and without a gain — one weighing only, or
 * an animal that has not grown — there is a percentage but no projected date.
 */
export interface TargetProgress {
  /** The target from the animal row (kg). */
  targetKg: number
  /** Last logged weight (kg) and the date it was taken. */
  currentKg: number
  onDate: string
  /** Last weight ÷ target × 100; can exceed 100 once the target is passed. */
  pct: number
  /** Kilos still to gain; 0 once the target is reached. */
  remainingKg: number
  /** True once the animal is at or over the target. */
  reached: boolean
  /** Daily gain used for the projection (kg/day); missing when there is none to use. */
  adgKg?: number
  /** Days from the last weighing to the target, and the date that falls on. */
  daysToTarget?: number
  projectedDate?: string
}

export function targetProgress(
  targetKg: number | undefined,
  lastWeight: { date: string; kg: number } | undefined,
  adgKg: number | undefined,
): TargetProgress | undefined {
  if (targetKg === undefined || !(targetKg > 0) || !lastWeight) return undefined
  const currentKg = lastWeight.kg
  const remainingKg = Math.max(0, targetKg - currentKg)
  const reached = remainingKg === 0
  const base: TargetProgress = {
    targetKg,
    currentKg,
    onDate: lastWeight.date,
    pct: (currentKg / targetKg) * 100,
    remainingKg,
    reached,
  }
  if (reached || adgKg === undefined || !(adgKg > 0)) return base
  const daysToTarget = Math.ceil(remainingKg / adgKg)
  return { ...base, adgKg, daysToTarget, projectedDate: addDays(lastWeight.date, daysToTarget) }
}
