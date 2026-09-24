// The dairy shape (docs/PRODUCT_PLAN.md, Deferred: livestock shapes). A cow or a buffalo is an
// asset with recurring input and recurring output, so it is judged on the milk against the
// feed, not on what it weighs: the layers shape with litres for eggs, and a lactation to count
// the days of.
//
//   litres a day     the last 7 days, against the last 28, so a drop shows before the month ends
//   days in milk     since the last calving the app recorded (a delivered breeding), else since
//                    the first milk logged
//   feed per litre   the animal's feed over 28 days ÷ the litres those days gave
//   verdict          the milk's value against the feed, the sell signal's rule (item 3)
//   dry              two weeks without a milk log after milking: dried off, or somebody stopped
//                    writing it down, and either is worth a look
//   lactation curve  litres a day by week since calving, for the small chart on the page
//
// Nothing new is stored: the milk log (requirements item 11) and the birth record (item 15)
// were there already.

import { allTargets, targetKey, type Snapshot } from './snapshot'
import type { TargetSummary } from './summary'
import { allocateFeed } from './summary'
import { addDays, daysBetween } from './dates'
import { verdictFor, type SellVerdict } from './sellSignal'
import type { Animal, FeedPurchase, OutputLog } from '../db/types'
import { isTree } from '../db/types'

export const MILK_WINDOW_DAYS = 28
export const MILK_RECENT_DAYS = 7
/** Days without a milk log after which a milking animal reads as dry. */
export const DRY_AFTER_DAYS = 14

export const DAIRY_SPECIES = ['cow', 'buffalo'] as const

/** An animal read as dairy: a cow or buffalo, or anything else that has had milk logged. */
export function isDairy(s: Snapshot, a: Animal): boolean {
  if (isTree(a)) return false
  if ((DAIRY_SPECIES as readonly string[]).includes(a.species)) return true
  return s.outputLogs.some((o) => o.type === 'milk' && o.targetType === 'animal' && o.targetId === a.id)
}

export interface LactationWeek {
  /** Weeks since the lactation started, 1 being the first. */
  week: number
  litresPerDay: number
}

export interface DairyYear {
  animal: Animal
  active: boolean
  /** The day the current lactation started: the last recorded calving, else the first milk log. Missing with no milk at all. */
  lactationFrom?: string
  /** True when it started at a calving the app recorded. */
  fromCalving: boolean
  daysInMilk?: number
  /** Litres a day over the last 7 days and the last 28. */
  litresPerDay7?: number
  litresPerDay28?: number
  /** Litres over the window. */
  litres28: number
  /** Litres since the lactation started. */
  lactationLitres: number
  lifetimeLitres: number
  /** The animal's feed over her life ÷ every litre she gave, paise. */
  feedPerLitreLife?: number
  lastMilkDate?: string
  /** Milked before, nothing logged for DRY_AFTER_DAYS: dried off, or not written down. */
  dry: boolean
  daysDry?: number
  /** Feed over the window, direct and pen-shared, paise. */
  feedCost: number
  feedPerLitre?: number
  /** What a litre fetched over the window (sold milk), else over the animal's life; missing when none was ever sold. */
  milkPrice?: number
  milkValue?: number
  verdict: SellVerdict
  noDataReason?: 'noMilk' | 'noPrice'
  curve: LactationWeek[]
}

function milkOf(s: Snapshot, animalId: string): OutputLog[] {
  return s.outputLogs
    .filter((o) => o.type === 'milk' && o.targetType === 'animal' && o.targetId === animalId && o.date <= s.today)
    .sort((a, b) => a.date.localeCompare(b.date))
}

/** The last calving the app recorded for this mother, on or before today. */
export function lastCalving(s: Snapshot, animalId: string): string | undefined {
  let latest: string | undefined
  for (const b of s.breedings) {
    if (b.motherId !== animalId || b.status !== 'delivered' || !b.birthDate || b.birthDate > s.today) continue
    if (!latest || b.birthDate > latest) latest = b.birthDate
  }
  return latest
}

/**
 * One dairy animal's month and lactation. `sum` is its TargetSummary from computeFarm; the
 * window's feed is allocated here from the window's logs, as the sell signal does it.
 */
export function dairyYear(
  s: Snapshot,
  a: Animal,
  sum: TargetSummary,
  purchases: FeedPurchase[] = s.feedPurchases,
): DairyYear {
  const asOf = a.status === 'active' ? s.today : (a.exitDate ?? s.today)
  const milk = milkOf(s, a.id)
  const first = milk[0]?.date
  const calving = lastCalving(s, a.id)
  // A calving before the first milk log still starts the lactation; one after the last milk
  // log means the animal has not been milked since, which the days-in-milk then say.
  const lactationFrom = calving ?? first
  const windowStart = addDays(asOf, -(MILK_WINDOW_DAYS - 1))
  const recentStart = addDays(asOf, -(MILK_RECENT_DAYS - 1))
  let litres28 = 0
  let litres7 = 0
  let lactationLitres = 0
  let lifetimeLitres = 0
  let soldL = 0
  let soldV = 0
  let soldLifeL = 0
  let soldLifeV = 0
  for (const o of milk) {
    lifetimeLitres += o.qty
    if (lactationFrom && o.date >= lactationFrom) lactationLitres += o.qty
    const inWindow = o.date >= windowStart && o.date <= asOf
    if (inWindow) litres28 += o.qty
    if (o.date >= recentStart && o.date <= asOf) litres7 += o.qty
    if (o.disposition === 'sold' && o.pricePerUnit) {
      soldLifeL += o.qty
      soldLifeV += o.qty * o.pricePerUnit
      if (inWindow) {
        soldL += o.qty
        soldV += o.qty * o.pricePerUnit
      }
    }
  }
  const last = milk[milk.length - 1]?.date
  const daysSinceMilk = last ? daysBetween(last, asOf) : undefined
  const dry = daysSinceMilk !== undefined && daysSinceMilk >= DRY_AFTER_DAYS
  const logs = s.feedLogs.filter((l) => l.date >= windowStart && l.date <= asOf)
  const feed = allocateFeed(s, logs, allTargets(s), purchases)
  const feedCost = feed.byTarget.get(targetKey('animal', a.id))?.feedCost ?? 0
  const milkPrice = soldL > 0 ? soldV / soldL : soldLifeL > 0 ? soldLifeV / soldLifeL : undefined
  const milkValue = milkPrice !== undefined ? litres28 * milkPrice : undefined

  // Litres a day by week since the lactation started, for the curve.
  const curve: LactationWeek[] = []
  if (lactationFrom) {
    const byWeek = new Map<number, number>()
    for (const o of milk) {
      if (o.date < lactationFrom) continue
      const week = Math.floor(daysBetween(lactationFrom, o.date) / 7) + 1
      byWeek.set(week, (byWeek.get(week) ?? 0) + o.qty)
    }
    const weeksSoFar = Math.floor(daysBetween(lactationFrom, asOf) / 7) + 1
    for (let w = 1; w <= weeksSoFar; w++) {
      const days = w < weeksSoFar ? 7 : (daysBetween(lactationFrom, asOf) % 7) + 1
      curve.push({ week: w, litresPerDay: (byWeek.get(w) ?? 0) / days })
    }
  }

  const out: DairyYear = {
    animal: a,
    active: a.status === 'active',
    lactationFrom,
    fromCalving: calving !== undefined,
    daysInMilk: lactationFrom ? daysBetween(lactationFrom, asOf) + 1 : undefined,
    litresPerDay7: milk.length ? litres7 / MILK_RECENT_DAYS : undefined,
    litresPerDay28: milk.length ? litres28 / MILK_WINDOW_DAYS : undefined,
    litres28,
    lactationLitres,
    lifetimeLitres,
    feedPerLitreLife: lifetimeLitres > 0 ? sum.feedCost / lifetimeLitres : undefined,
    lastMilkDate: last,
    dry,
    daysDry: dry ? daysSinceMilk : undefined,
    feedCost,
    feedPerLitre: litres28 > 0 ? feedCost / litres28 : undefined,
    milkPrice,
    milkValue,
    verdict: 'noData',
    curve,
  }
  if (litres28 === 0) out.noDataReason = 'noMilk'
  else if (milkValue === undefined) out.noDataReason = 'noPrice'
  else out.verdict = verdictFor(milkValue, feedCost)
  return out
}

/** Every active dairy animal with its month, for Home. */
export function dairyYears(
  s: Snapshot,
  targets: Map<string, TargetSummary>,
  purchases: FeedPurchase[] = s.feedPurchases,
): DairyYear[] {
  const out: DairyYear[] = []
  for (const a of s.animals) {
    if (a.status !== 'active' || !isDairy(s, a)) continue
    const sum = targets.get(`animal:${a.id}`)
    if (sum) out.push(dairyYear(s, a, sum, purchases))
  }
  return out
}
