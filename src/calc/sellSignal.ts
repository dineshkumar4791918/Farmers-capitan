import type { Snapshot, Target } from './snapshot'
import { targetKey } from './snapshot'
import { allocateFeed } from './summary'
import { addDays, daysBetween } from './dates'
import type { Animal, Farm, FeedPurchase } from '../db/types'

/** Gain and feed are measured over this many days ending today. */
export const SELL_WINDOW_DAYS = 30
/** A market rate older than this many days is shown grey with a prompt to update it. */
export const RATE_STALE_DAYS = 30
/** The two weighings used for the gain must be at least this far apart. */
export const MIN_WEIGH_GAP_DAYS = 7
/** Gain value must exceed feed cost by this factor to count as "paying". */
export const PAYING_RATIO = 1.2

export type MarketRate = NonNullable<Farm['marketRates']>[string]

/** Species that get a sell signal. */
export const SELL_SPECIES = ['goat', 'sheep'] as const
export type SellSpecies = (typeof SELL_SPECIES)[number]

export type SellVerdict = 'paying' | 'breakeven' | 'costing' | 'noData'
/** Why there is no verdict: no market rate for the species, or fewer than two usable weighings. */
export type NoDataReason = 'noRate' | 'needWeighings'

export interface WeightPoint {
  date: string
  kg: number
}

export interface SellSignal {
  animalId: string
  species: string
  /** First day of the window; feed logs from this date to today are counted. */
  windowStart: string
  today: string
  /** Baseline weighing: closest on or before windowStart, else the earliest inside the window. */
  fromWeight?: WeightPoint
  /** Latest weighing on or before today, used as the end point of the gain. */
  toWeight?: WeightPoint
  /** Latest weighing on or before today, even when there is no usable pair. */
  lastWeight?: WeightPoint
  /** Days between the two weighings used. */
  gainDays?: number
  /** toWeight − fromWeight, only when both exist and are ≥ MIN_WEIGH_GAP_DAYS apart. */
  gainKg?: number
  /** Direct + pen-shared feed cost for logs dated inside the window (paise). */
  feedCost: number
  /** Feed cost ÷ kg gained (paise per kg); undefined when gain is not positive. */
  feedCostPerKg?: number
  rate?: MarketRate
  /** Days since the rate was entered. */
  rateAgeDays?: number
  rateStale: boolean
  /** gainKg × rate (paise). */
  gainValue?: number
  /** last weight × rate (paise). */
  valueOnHand?: number
  verdict: SellVerdict
  noDataReason?: NoDataReason
}

export function isSellSpecies(species: string): species is SellSpecies {
  return (SELL_SPECIES as readonly string[]).includes(species)
}

export function marketRateFor(farm: Farm, species: string): MarketRate | undefined {
  const r = farm.marketRates?.[species]
  return r && r.perKgLive > 0 ? r : undefined
}

export function rateAge(rate: MarketRate, today: string): number {
  return daysBetween(rate.enteredOn, today)
}

/** True once the rate is more than RATE_STALE_DAYS days old. */
export function isRateStale(rate: MarketRate | undefined, today: string): boolean {
  return !!rate && rateAge(rate, today) > RATE_STALE_DAYS
}

/** Decide the verdict from the value of the gain and the feed cost that produced it. */
export function verdictFor(gainValue: number, feedCost: number): Exclude<SellVerdict, 'noData'> {
  if (gainValue > feedCost * PAYING_RATIO) return 'paying'
  if (gainValue >= feedCost) return 'breakeven'
  return 'costing'
}

/**
 * Pick the two weighings the window is judged on. The baseline is the closest weighing on or
 * before the window start; failing that, the earliest one inside the window. The end point is the
 * latest weighing up to today. Returns undefined when they are fewer than MIN_WEIGH_GAP_DAYS apart.
 */
export function pickWindowWeights(
  weights: WeightPoint[],
  windowStart: string,
  today: string,
): { from: WeightPoint; to: WeightPoint } | undefined {
  const sorted = weights.filter((w) => w.date <= today).sort((a, b) => a.date.localeCompare(b.date))
  if (sorted.length < 2) return undefined
  const to = sorted[sorted.length - 1]
  let from: WeightPoint | undefined
  for (const w of sorted) if (w.date <= windowStart) from = w
  if (!from) from = sorted.find((w) => w.date > windowStart && w !== to)
  if (!from || from === to) return undefined
  if (daysBetween(from.date, to.date) < MIN_WEIGH_GAP_DAYS) return undefined
  return { from, to }
}

/** Sell signals for every active goat and sheep, keyed by animal id. */
export function computeSellSignals(s: Snapshot, purchases: FeedPurchase[] = s.feedPurchases): Map<string, SellSignal> {
  const out = new Map<string, SellSignal>()
  const windowStart = addDays(s.today, -SELL_WINDOW_DAYS)
  const candidates = s.animals.filter((a) => a.status === 'active' && isSellSpecies(a.species))
  if (candidates.length === 0) return out

  // Feed in the window, allocated across every target so pen shares are split correctly.
  const targets: Target[] = [
    ...s.animals.map((row) => ({ type: 'animal' as const, row })),
    ...s.batches.map((row) => ({ type: 'batch' as const, row })),
  ]
  const logs = s.feedLogs.filter((l) => l.date >= windowStart && l.date <= s.today)
  const feed = allocateFeed(s, logs, targets, purchases)

  const weightsByAnimal = new Map<string, WeightPoint[]>()
  for (const w of s.weightLogs) {
    if (w.targetType !== 'animal') continue
    let list = weightsByAnimal.get(w.targetId)
    if (!list) {
      list = []
      weightsByAnimal.set(w.targetId, list)
    }
    list.push({ date: w.date, kg: w.weightKg })
  }

  for (const a of candidates) {
    out.set(
      a.id,
      signalFor(
        s,
        a,
        windowStart,
        weightsByAnimal.get(a.id) ?? [],
        feed.byTarget.get(targetKey('animal', a.id))?.feedCost ?? 0,
      ),
    )
  }
  return out
}

function signalFor(s: Snapshot, a: Animal, windowStart: string, weights: WeightPoint[], feedCost: number): SellSignal {
  const rate = marketRateFor(s.farm, a.species)
  const rateAgeDays = rate ? rateAge(rate, s.today) : undefined
  const rateStale = isRateStale(rate, s.today)
  const sig: SellSignal = {
    animalId: a.id,
    species: a.species,
    windowStart,
    today: s.today,
    feedCost,
    rate,
    rateAgeDays,
    rateStale,
    verdict: 'noData',
  }

  const sorted = weights.filter((w) => w.date <= s.today).sort((x, y) => x.date.localeCompare(y.date))
  const last = sorted[sorted.length - 1]
  if (last) sig.lastWeight = last
  if (last && rate) sig.valueOnHand = last.kg * rate.perKgLive

  const pair = pickWindowWeights(sorted, windowStart, s.today)
  if (pair) {
    sig.fromWeight = pair.from
    sig.toWeight = pair.to
    sig.gainDays = daysBetween(pair.from.date, pair.to.date)
    sig.gainKg = pair.to.kg - pair.from.kg
    if (sig.gainKg > 0) sig.feedCostPerKg = feedCost / sig.gainKg
  }

  if (!rate) {
    sig.noDataReason = 'noRate'
    return sig
  }
  if (!pair || sig.gainKg === undefined) {
    sig.noDataReason = 'needWeighings'
    return sig
  }
  sig.gainValue = sig.gainKg * rate.perKgLive
  sig.verdict = verdictFor(sig.gainValue, feedCost)
  return sig
}

/** Number of signals per species with the "costing" verdict. */
export function costingCounts(signals: Iterable<SellSignal>): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const sig of signals) if (sig.verdict === 'costing') counts[sig.species] = (counts[sig.species] ?? 0) + 1
  return counts
}

const VERDICT_ORDER: Record<SellVerdict, number> = { costing: 0, breakeven: 1, paying: 2, noData: 3 }

/** Sort key for "verdict" ordering: costing first, then break-even, paying, and no verdict last. */
export function verdictRank(sig: SellSignal | undefined): number {
  return sig ? VERDICT_ORDER[sig.verdict] : VERDICT_ORDER.noData + 1
}
