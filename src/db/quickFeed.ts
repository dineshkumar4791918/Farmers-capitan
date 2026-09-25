import type { Snapshot } from '../calc/snapshot'
import { allTargets } from '../calc/snapshot'
import { costPerUnitOf } from '../calc/feed'
import { isGrownItem } from '../calc/fodder'
import { headsNow, targetsInPenNow } from '../calc/headcount'
import { isRation, rationLogCost } from '../calc/ration'
import type { FarmDB } from './db'
import { findDuplicateFeed, saveFeedLog } from './logs'
import type { FeedLog, Session, TargetType } from './types'

export type QuickTarget = { type: TargetType; id: string }

/**
 * "Same as last time", in one gesture (docs/REDESIGN.md: swipe right on a row of Home's round).
 *
 * The plan is pure: the entries the swipe would write, priced the way the feed form prices them
 * (calc/feed.ts, calc/ration.ts; grass the farm grew stays unpriced and the owner's summary
 * prices it), or a reason there is nothing to write. `nothing` means no earlier log to repeat,
 * so the swipe opens the form instead; `already` means this session was logged after the round
 * was drawn, so there is nothing to add. A pen that was never fed as a pen but whose animals
 * were fed one by one (the round counts it fed the same way, calc/round.ts) repeats each of them.
 */
export type QuickFeedPlan =
  { kind: 'log'; logs: Omit<FeedLog, 'id'>[] } | { kind: 'nothing' } | { kind: 'already'; existing: FeedLog }

/** The latest entry for one target, or nothing. */
function lastFor(s: Snapshot, target: QuickTarget): FeedLog | undefined {
  return [...s.feedLogs]
    .filter((l) => l.targetType === target.type && l.targetId === target.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))[0]
}

/** The entry that repeats `last` today, this session, priced as the feed form would price it. */
function repeat(s: Snapshot, last: FeedLog, session: Session): Omit<FeedLog, 'id'> | undefined {
  const item = s.feedItems.find((f) => f.id === last.feedItemId && !f.deletedAt)
  if (!item) return undefined
  const ration = isRation(item)
  const grown = isGrownItem(s, item.id) || (ration && (item.recipe ?? []).some((r) => isGrownItem(s, r.feedItemId)))
  const cost = grown
    ? undefined
    : ration
      ? rationLogCost(s, item, last.qty)
      : Math.round(last.qty * costPerUnitOf(s, item.id))
  return {
    farmId: s.farm.id,
    date: s.today,
    session,
    feedItemId: item.id,
    qty: last.qty,
    costAtLog: cost,
    targetType: last.targetType,
    targetId: last.targetId,
  }
}

export function quickFeedPlan(s: Snapshot, target: QuickTarget, session: Session): QuickFeedPlan {
  const dup = (t: QuickTarget) =>
    findDuplicateFeed(s.feedLogs, { targetType: t.type, targetId: t.id, date: s.today, session })
  const existing = dup(target)
  if (existing) return { kind: 'already', existing }
  const last = lastFor(s, target)
  if (last) {
    const log = repeat(s, last, session)
    return log ? { kind: 'log', logs: [log] } : { kind: 'nothing' }
  }
  if (target.type === 'pen') {
    const members = targetsInPenNow(
      s,
      target.id,
      allTargets(s).filter((t) => headsNow(s, t) > 0),
    )
    const logs: Omit<FeedLog, 'id'>[] = []
    let already: FeedLog | undefined
    for (const m of members) {
      const t = { type: m.type, id: m.row.id }
      const found = dup(t)
      if (found) {
        already = already ?? found
        continue
      }
      const l = lastFor(s, t)
      const log = l && repeat(s, l, session)
      if (log) logs.push(log)
    }
    if (logs.length > 0) return { kind: 'log', logs }
    if (already) return { kind: 'already', existing: already }
  }
  return { kind: 'nothing' }
}

/** Writes the plan when there is one to write. Returns what happened, for the toast. */
export async function quickFeed(
  db: FarmDB,
  s: Snapshot,
  target: QuickTarget,
  session: Session,
): Promise<QuickFeedPlan['kind']> {
  const plan = quickFeedPlan(s, target, session)
  if (plan.kind === 'log') for (const log of plan.logs) await saveFeedLog(db, log, {})
  return plan.kind
}
