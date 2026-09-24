import type { Snapshot, Target } from './snapshot'
import { allTargets, targetKey } from './snapshot'
import { headsNow, penOn, targetsInPenNow } from './headcount'
import { isPlot } from './plots'
import { isCropBatch, isTree, type FeedLog, type Session, type Species } from '../db/types'

/**
 * The feed round on Home (docs/REDESIGN.md): who is to be fed this session, and who has been.
 *
 * A row is a pen with animals in it, or an animal or batch kept in no pen. A plot is not fed
 * and a crop is not fed twice a day, so neither appears (a crop takes inputs from the Log tab).
 * A pen counts as fed when it was logged as a pen this session today, or when every animal and
 * batch in it was logged on its own; the latest such log says who did it and when.
 */
export interface RoundRow {
  type: 'pen' | 'animal' | 'batch'
  id: string
  name: string
  /** "Pen · 12 nos", "Goat", "Chicken · 240 nos". */
  sub: string
  /** The picture on the row: the species of an animal or batch, or of most of a pen. */
  species?: Species
  done: boolean
  /** The log that fed it, for who and when. */
  log?: FeedLog
}

export interface FeedRound {
  rows: RoundRow[]
  fed: number
  total: number
}

const isFeedable = (t: Target): boolean =>
  t.type === 'batch' ? !isCropBatch(t.row) : t.type === 'animal' ? !isTree(t.row) : false

/** The most common species among a pen's occupants, for its picture. */
function mainSpecies(members: Target[]): Species | undefined {
  const counts = new Map<Species, number>()
  for (const m of members) {
    const sp = m.row.species as Species
    counts.set(sp, (counts.get(sp) ?? 0) + 1)
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0]
}

export function feedRound(
  s: Snapshot,
  session: Session,
  labels: { pen: string; count: string; species: (sp: Species) => string },
): FeedRound {
  const targets = allTargets(s).filter((t) => isFeedable(t) && headsNow(s, t) > 0)
  // Today's feed logs of this session, latest write first, by target.
  const logs = new Map<string, FeedLog>()
  for (const l of s.feedLogs) {
    if (l.date !== s.today || l.session !== session) continue
    const k = targetKey(l.targetType, l.targetId)
    const prev = logs.get(k)
    if (!prev || (l.updatedAt ?? '') > (prev.updatedAt ?? '')) logs.set(k, l)
  }
  const rows: RoundRow[] = []
  for (const p of s.pens) {
    if (isPlot(p)) continue
    const members = targetsInPenNow(s, p.id, targets)
    const heads = members.reduce((a, m) => a + headsNow(s, m), 0)
    if (heads === 0) continue
    const own = logs.get(targetKey('pen', p.id))
    const each = members.map((m) => logs.get(targetKey(m.type, m.row.id)))
    const allEach = members.length > 0 && each.every(Boolean)
    const log =
      own ?? (allEach ? each.sort((a, b) => ((b?.updatedAt ?? '') > (a?.updatedAt ?? '') ? 1 : -1))[0] : undefined)
    rows.push({
      type: 'pen',
      id: p.id,
      name: p.name,
      sub: `${labels.pen} · ${heads} ${labels.count}`,
      species: mainSpecies(members),
      done: !!log,
      log,
    })
  }
  for (const t of targets) {
    if (penOn(s, t, s.today)) continue
    const log = logs.get(targetKey(t.type, t.row.id))
    const sp = t.row.species as Species
    rows.push({
      type: t.type,
      id: t.row.id,
      name: t.type === 'animal' ? t.row.tagNo : t.row.name,
      sub: t.type === 'batch' ? `${labels.species(sp)} · ${headsNow(s, t)} ${labels.count}` : labels.species(sp),
      species: sp,
      done: !!log,
      log,
    })
  }
  return { rows, fed: rows.filter((r) => r.done).length, total: rows.length }
}

/** The session a farmer opening Home is most likely in the middle of. */
export function sessionNow(hour = new Date().getHours()): Session {
  return hour < 14 ? 'morning' : 'evening'
}
