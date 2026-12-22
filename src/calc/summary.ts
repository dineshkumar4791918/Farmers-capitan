import type { Snapshot, Target } from './snapshot'
import { allTargets, targetKey } from './snapshot'
import {
  batchEventsOf,
  costShareOn,
  currentCount,
  daysOnFarm,
  headDays,
  isCropTarget,
  targetsInPenOn,
  weightedHeadDays,
  weightedHeadDaysInPen,
} from './headcount'
import { isCropBatch, isTree } from '../db/types'
import type { Expense, FeedLog, FeedPurchase, HealthLog, OutputLog, Session, WeightLog } from '../db/types'
import { feedCoster } from './feed'
import { grownPurchases } from './fodder'
import { feedLogDryKg } from './ration'
import { productBook } from './products'

export interface WeightPoint {
  date: string
  kg: number
}

export interface TargetSummary {
  type: 'animal' | 'batch'
  id: string
  name: string
  species: string
  active: boolean
  daysOnFarm: number
  purchasePrice: number
  feedCost: number
  feedQtyKg: number
  healthCost: number
  directExpense: number
  sharedExpense: number
  outputRevenue: number
  saleRevenue: number
  revenue: number
  costBeforeShared: number
  profitBefore: number
  profitAfter: number
  firstWeight?: WeightPoint
  lastWeight?: WeightPoint
  weightGainedKg?: number
  adgKg?: number
  fcr?: number
  // batch only
  currentCount?: number
  initialCount?: number
  deaths?: number
  soldCount?: number
  addedCount?: number
  mortalityPct?: number
  costPerHead?: number
  liveWeightEstimateKg?: number
}

export interface FarmSummary {
  targets: Map<string, TargetSummary>
  activeAnimals: number
  activeBatches: number
  activeBirds: number
  /** Seasons growing and groves standing (items 15, 16); never counted among the batches or the birds. */
  activeCrops: number
  /** Trees standing: a grove's palms plus every palm tagged on its own (item 16). */
  activePalms: number
  totalRevenue: number
  totalCost: number
  totalProfit: number
  /** What the farm's products sold for (item 22). In `totalRevenue`, and in no target's revenue. */
  productRevenue: number
  /**
   * What making products added: bought and plain-cost inputs, and bought feed stock used up. In
   * `totalCost`. The farm's own milk, harvest and home-grown fodder are not in it, because the
   * animals and the crop lots already carry what those cost; nor is an input whose amount nobody
   * entered.
   */
  productCost: number
  unallocatedFeedCost: number
  unallocatedExpense: number
  feedLoggedToday: Record<Session, boolean>
  /**
   * The cuttings the farm fed itself, as the purchases they stand for (item 17), so a screen
   * that prices feed logs on its own — a timeline, the sell signal, the feed report — prices
   * them the way this summary did. Empty on a farm that grows no fodder.
   */
  grownPurchases: FeedPurchase[]
  best?: TargetSummary
  worst?: TargetSummary
}

/** What keeping one target cost: its feed, its health, its own expenses and its share of the farm's. */
export interface KeepingAcc {
  feedCost: number
  feedQtyKg: number
  healthCost: number
  directExpense: number
  sharedExpense: number
}

function acc(): KeepingAcc {
  return { feedCost: 0, feedQtyKg: 0, healthCost: 0, directExpense: 0, sharedExpense: 0 }
}

export interface FeedShare {
  feedCost: number
  feedQtyKg: number
}

/**
 * Allocate feed logs to targets: direct logs go to their animal/batch; pen logs are split across
 * the targets in that pen on the log date in proportion to head count. Logs that reach nobody
 * are summed into `unallocatedCost`.
 */
export function allocateFeed(
  s: Snapshot,
  logs: FeedLog[],
  targets: Target[],
  purchases: FeedPurchase[] = s.feedPurchases,
): { byTarget: Map<string, FeedShare>; unallocatedCost: number } {
  const byTarget = new Map<string, FeedShare>()
  for (const t of targets) byTarget.set(targetKey(t.type, t.row.id), { feedCost: 0, feedQtyKg: 0 })
  const costOf = feedCoster(s, purchases)
  let unallocatedCost = 0
  // Who is in a pen on a date, and each one's share, is the same for every session logged on
  // that pen that day, so it is worked out once per pen and day. Undefined = nobody there.
  const penDay = new Map<string, { keys: string[]; shares: number[] } | undefined>()
  for (const log of logs) {
    // Kg for FCR: the quantity of a kg item, the dry-equivalent kg of a ration, 0 for the rest,
    // and 0 for feed that spoiled: it cost what it cost, but nobody gained on it.
    const kg = log.wasted ? 0 : feedLogDryKg(s, log)
    if (log.targetType === 'pen') {
      const k = `${log.targetId}|${log.date}`
      let pd = penDay.get(k)
      if (pd === undefined && !penDay.has(k)) {
        const members = targetsInPenOn(s, log.targetId, log.date, targets)
        // Head count in a pen, acres on a plot (src/calc/headcount.ts costShareOn): a sack of
        // fertiliser spread over a field is drawn on by the crops in proportion to their area.
        const counts = members.map((m) => costShareOn(s, m, log.date))
        const total = counts.reduce((a, b) => a + b, 0)
        pd =
          total === 0
            ? undefined
            : { keys: members.map((m) => targetKey(m.type, m.row.id)), shares: counts.map((c) => c / total) }
        penDay.set(k, pd)
      }
      if (!pd) {
        unallocatedCost += costOf(log)
        continue
      }
      const cost = costOf(log)
      pd.keys.forEach((key, i) => {
        const a = byTarget.get(key)!
        a.feedCost += cost * pd.shares[i]
        a.feedQtyKg += kg * pd.shares[i]
      })
    } else {
      const a = byTarget.get(targetKey(log.targetType, log.targetId))
      if (!a) {
        unallocatedCost += costOf(log)
        continue
      }
      a.feedCost += costOf(log)
      a.feedQtyKg += kg
    }
  }
  return { byTarget, unallocatedCost }
}

/**
 * How much is on the farm right now. Reads the herd and the batch events only, both of which a
 * windowed snapshot holds whole (src/db/loaders.ts), so the morning screen can show the counts
 * without loading a lifetime of logs to get them.
 */
export function activeCounts(s: Snapshot): {
  activeAnimals: number
  activeBatches: number
  activeBirds: number
  activeCrops: number
  activePalms: number
} {
  let activeAnimals = 0
  let activeBatches = 0
  let activeBirds = 0
  let activeCrops = 0
  let activePalms = 0
  for (const a of s.animals) {
    if (a.status !== 'active') continue
    // A tagged palm is an animal row (item 16) but it is not livestock: it is counted with the
    // trees, so "on the farm" never reads sixty when the farm has six goats and a grove.
    if (isTree(a)) activePalms += 1
    else activeAnimals += 1
  }
  for (const b of s.batches) {
    if (b.status !== 'active') continue
    // A season of a crop or a grove is a batch underneath (items 15, 16), but neither is a flock
    // and its plants are not birds: they are counted on their own so the tiles stay true.
    if (isCropBatch(b)) {
      activeCrops += 1
      if (b.kind === 'grove') activePalms += currentCount(s, { type: 'batch', row: b })
      continue
    }
    activeBatches += 1
    activeBirds += currentCount(s, { type: 'batch', row: b })
  }
  return { activeAnimals, activeBatches, activeBirds, activeCrops, activePalms }
}

/** Which of today's sessions have feed against them. Today's logs are in every window. */
export function feedLoggedToday(s: Snapshot): Record<Session, boolean> {
  const out: Record<Session, boolean> = { morning: false, noon: false, evening: false }
  for (const l of s.feedLogs) if (l.date === s.today) out[l.session] = true
  return out
}

/**
 * The farm, priced. On a farm that grows its own fodder this runs twice (item 17): the first
 * pass prices everything from what was bought and so works out what each fodder lot cost; the
 * second re-prices with the cuttings fed back added as purchases at that cost, so a goat's feed
 * cost carries what the grass cost to grow. A fodder lot eats fertiliser, not grass, so its own
 * cost is the same in both passes and the second one is settled, not approximate. A farm that
 * grows no fodder pays for one pass, as before.
 *
 * Products (item 22) are added after the last pass, so they are counted once.
 */
export function computeFarm(s: Snapshot): FarmSummary {
  const first = computeFarmWith(s, s.feedPurchases, [])
  const grown = grownPurchases(s, first.targets)
  return addProducts(s, grown.length === 0 ? first : computeFarmWith(s, [...s.feedPurchases, ...grown], grown))
}

/**
 * Adds what products brought in and cost to the farm's totals; no target's figures change.
 *
 * Neither total depends on what the farm's own raw material cost, so that is not worked out here:
 * over years of batches it is most of the time this would take. The book must be given `f`, or a
 * fodder stock input would have it ask computeFarm for one and never finish.
 */
function addProducts(s: Snapshot, f: FarmSummary): FarmSummary {
  if (s.productLogs.length === 0) return f
  const book = productBook(s, { full: { s, f }, rawCost: false })
  f.productRevenue = book.revenue
  f.productCost = book.cashOut + book.stockCost - book.grownStockCost
  f.totalRevenue += f.productRevenue
  f.totalCost += f.productCost
  f.totalProfit = f.totalRevenue - f.totalCost
  return f
}

/**
 * Every feed log, health log and expense in `rows` charged to the targets it fell on. The farm's
 * summary passes everything it has; the cost of a litre (calc/keeping.ts) passes four weeks.
 */
export function allocateCosts(
  s: Snapshot,
  rows: { feedLogs: FeedLog[]; healthLogs: HealthLog[]; expenses: Expense[] },
  targets: Target[],
  purchases: FeedPurchase[],
): { byTarget: Map<string, KeepingAcc>; unallocatedFeedCost: number; unallocatedExpense: number } {
  const accs = new Map<string, KeepingAcc>()
  for (const t of targets) accs.set(targetKey(t.type, t.row.id), acc())
  const get = (type: string, id: string) => accs.get(targetKey(type, id))

  let unallocatedExpense = 0

  // Feed: direct to animal/batch, or split across a pen by head count on that date.
  const feed = allocateFeed(s, rows.feedLogs, targets, purchases)
  for (const [key, share] of feed.byTarget) {
    const a = accs.get(key)!
    a.feedCost = share.feedCost
    a.feedQtyKg = share.feedQtyKg
  }

  // Health: direct, or split across a pen by head count on that date.
  for (const h of rows.healthLogs) {
    if (h.targetType === 'pen') {
      const members = targetsInPenOn(s, h.targetId, h.date, targets)
      const counts = members.map((m) => costShareOn(s, m, h.date))
      const total = counts.reduce((a, b) => a + b, 0)
      if (total === 0) {
        unallocatedExpense += h.cost ?? 0
        continue
      }
      members.forEach((m, i) => {
        get(m.type, m.row.id)!.healthCost += (h.cost ?? 0) * (counts[i] / total)
      })
    } else {
      const a = get(h.targetType, h.targetId)
      if (a) a.healthCost += h.cost ?? 0
      else unallocatedExpense += h.cost ?? 0
    }
  }

  // Expenses: farm-wide by weighted head-days, pen by weighted head-days of members, else direct.
  for (const e of rows.expenses) {
    if (e.targetType === 'animal' || e.targetType === 'batch') {
      const a = get(e.targetType, e.targetId ?? '')
      if (a) a.directExpense += e.amount
      else unallocatedExpense += e.amount
      continue
    }
    const inPen = e.targetType === 'pen'
    const weigh = (pool: Target[]) =>
      pool.map((t) =>
        inPen
          ? weightedHeadDaysInPen(s, t, e.targetId ?? '', e.periodStart, e.periodEnd)
          : weightedHeadDays(s, t, e.periodStart, e.periodEnd),
      )
    // A pen or a plot expense is split between whoever was on it. A farm-wide one is split
    // between the animals: a goat's head-days and a groundnut lot's acres are not the same
    // unit, so dividing the wages between them by one number would be a guess dressed up as a
    // figure (item 15). On a farm that keeps only crops there is nothing else to carry the
    // cost, so the lots take it, by acre-days. A mixed farm that wants the groundnut to carry
    // part of the wages charges that expense to the plot or to the lot, which the form offers.
    let pool = inPen ? targets : targets.filter((t) => !isCropTarget(t))
    let weights = weigh(pool)
    let total = weights.reduce((a, b) => a + b, 0)
    if (total === 0 && !inPen) {
      pool = targets
      weights = weigh(pool)
      total = weights.reduce((a, b) => a + b, 0)
    }
    if (total === 0) {
      unallocatedExpense += e.amount
      continue
    }
    pool.forEach((t, i) => {
      if (weights[i] === 0) return
      const a = get(t.type, t.row.id)!
      const share = e.amount * (weights[i] / total)
      if (inPen) a.directExpense += share
      else a.sharedExpense += share
    })
  }

  return { byTarget: accs, unallocatedFeedCost: feed.unallocatedCost, unallocatedExpense }
}

function computeFarmWith(s: Snapshot, purchases: FeedPurchase[], grownPurchases: FeedPurchase[]): FarmSummary {
  const targets = allTargets(s)
  const { byTarget, unallocatedFeedCost, unallocatedExpense } = allocateCosts(s, s, targets, purchases)

  // Weights and outputs grouped by target once, instead of a scan of both tables per target.
  const weightsByTarget = groupByTarget(s.weightLogs)
  const outputsByTarget = groupByTarget(s.outputLogs)
  const summaries = new Map<string, TargetSummary>()
  for (const t of targets) {
    const key = targetKey(t.type, t.row.id)
    summaries.set(
      key,
      summarize(s, t, byTarget.get(key)!, weightsByTarget.get(key) ?? [], outputsByTarget.get(key) ?? []),
    )
  }

  let totalRevenue = 0
  let totalCost = 0
  let best: TargetSummary | undefined
  let worst: TargetSummary | undefined
  for (const sum of summaries.values()) {
    totalRevenue += sum.revenue
    totalCost += sum.costBeforeShared + sum.sharedExpense
    if (sum.active) {
      if (!best || sum.profitAfter > best.profitAfter) best = sum
      if (!worst || sum.profitAfter < worst.profitAfter) worst = sum
    }
  }
  totalCost += unallocatedFeedCost + unallocatedExpense

  const { activeAnimals, activeBatches, activeBirds, activeCrops, activePalms } = activeCounts(s)

  return {
    targets: summaries,
    activeAnimals,
    activeBatches,
    activeBirds,
    activeCrops,
    activePalms,
    totalRevenue,
    totalCost,
    totalProfit: totalRevenue - totalCost,
    productRevenue: 0,
    productCost: 0,
    unallocatedFeedCost,
    unallocatedExpense,
    feedLoggedToday: feedLoggedToday(s),
    grownPurchases,
    best,
    worst: best && worst && best !== worst ? worst : undefined,
  }
}

function groupByTarget<T extends { targetType: string; targetId: string }>(rows: T[]): Map<string, T[]> {
  const out = new Map<string, T[]>()
  for (const r of rows) {
    const k = targetKey(r.targetType, r.targetId)
    const list = out.get(k)
    if (list) list.push(r)
    else out.set(k, [r])
  }
  return out
}

/** `weightRows` and `outputRows` are the target's own logs, in snapshot order. */
function summarize(
  s: Snapshot,
  t: Target,
  a: KeepingAcc,
  weightRows: WeightLog[],
  outputRows: OutputLog[],
): TargetSummary {
  const weights = [...weightRows].sort((x, y) => x.date.localeCompare(y.date))
  const firstWeight = weights[0] ? { date: weights[0].date, kg: weights[0].weightKg } : undefined
  const lastW = weights[weights.length - 1]
  const lastWeight = lastW ? { date: lastW.date, kg: lastW.weightKg } : undefined

  let outputRevenue = 0
  for (const o of outputRows) {
    if (o.disposition !== 'sold') continue
    outputRevenue += o.qty * (o.pricePerUnit ?? 0)
  }

  const base = {
    type: t.type,
    id: t.row.id,
    species: t.row.species,
    daysOnFarm: daysOnFarm(t, s.today),
    // Missing on a worker's phone (the server strips money): treated as 0, never shown there.
    purchasePrice: t.row.purchasePrice ?? 0,
    feedCost: a.feedCost,
    feedQtyKg: a.feedQtyKg,
    healthCost: a.healthCost,
    directExpense: a.directExpense,
    sharedExpense: a.sharedExpense,
    outputRevenue,
    firstWeight,
    lastWeight,
  }

  if (t.type === 'animal') {
    const row = t.row
    const saleRevenue = row.status === 'sold' ? (row.exitPrice ?? 0) : 0
    const gained = firstWeight && lastWeight && weights.length > 1 ? lastWeight.kg - firstWeight.kg : undefined
    const span = firstWeight && lastWeight ? headDays(s, t, firstWeight.date, lastWeight.date) - 1 : 0
    const adg = gained !== undefined && span > 0 ? gained / span : undefined
    const fcr = gained !== undefined && gained > 0 && a.feedQtyKg > 0 ? a.feedQtyKg / gained : undefined
    return finish({
      ...base,
      name: row.tagNo,
      active: row.status === 'active',
      saleRevenue,
      weightGainedKg: gained,
      adgKg: adg,
      fcr,
    })
  }

  const row = t.row
  let deaths = 0,
    soldCount = 0,
    addedCount = 0,
    addedCost = 0,
    saleRevenue = 0
  for (const e of batchEventsOf(s, row.id)) {
    if (e.type === 'died') deaths += e.count
    else if (e.type === 'sold') {
      soldCount += e.count
      saleRevenue += e.price ?? 0
    } else {
      // Birds bought into a lot, or plants set into the gaps a season lost: what they cost
      // is purchase price, like the first lot's.
      addedCount += e.count
      addedCost += e.price ?? 0
    }
  }
  const count = currentCount(s, t)
  const heads = row.initialCount + addedCount
  const mortalityPct = heads > 0 ? (deaths / heads) * 100 : 0
  const gainedPerHead = firstWeight && lastWeight && weights.length > 1 ? lastWeight.kg - firstWeight.kg : undefined
  const span =
    firstWeight && lastWeight
      ? Math.max(0, (new Date(lastWeight.date).getTime() - new Date(firstWeight.date).getTime()) / 86_400_000)
      : 0
  const adg = gainedPerHead !== undefined && span > 0 ? gainedPerHead / span : undefined
  const totalGain = gainedPerHead !== undefined ? gainedPerHead * (count + soldCount) : undefined
  const fcr = totalGain !== undefined && totalGain > 0 && a.feedQtyKg > 0 ? a.feedQtyKg / totalGain : undefined
  const sum = finish({
    ...base,
    purchasePrice: base.purchasePrice + addedCost,
    name: row.name,
    active: row.status === 'active',
    saleRevenue,
    weightGainedKg: gainedPerHead,
    adgKg: adg,
    fcr,
    currentCount: count,
    initialCount: row.initialCount,
    deaths,
    soldCount,
    addedCount,
    mortalityPct,
    liveWeightEstimateKg: lastWeight ? lastWeight.kg * count : undefined,
  })
  sum.costPerHead = count > 0 ? (sum.costBeforeShared + sum.sharedExpense) / count : undefined
  return sum
}

type Partial = Omit<TargetSummary, 'revenue' | 'costBeforeShared' | 'profitBefore' | 'profitAfter'>

function finish(p: Partial): TargetSummary {
  const revenue = p.outputRevenue + p.saleRevenue
  const costBeforeShared = p.purchasePrice + p.feedCost + p.healthCost + p.directExpense
  const profitBefore = revenue - costBeforeShared
  return { ...p, revenue, costBeforeShared, profitBefore, profitAfter: profitBefore - p.sharedExpense }
}
