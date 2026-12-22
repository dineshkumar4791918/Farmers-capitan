// Backlog item 14, fault 3: "though an animal is exited, the pen shows the same old count".
//
// Two questions live in this file and they differ on exactly one day — the exit day:
//   * countOn / headDays / weightedHeadDaysInPen answer the costing question ("how many head
//     were here on this date"), and an animal sold this morning was here today, ate today's
//     feed and must keep its share of today's shared costs;
//   * headsNow / targetsInPenNow answer what the Log and Pens screens ask ("who is standing in
//     the pen"), and there the answer drops the moment the exit is recorded.
// The tests below pin both, and the last block pins that the costing answers did not move.

import { describe, expect, it } from 'vitest'
import { computeFarm } from './summary'
import type { Snapshot, Target } from './snapshot'
import { allTargets, targetKey } from './snapshot'
import {
  countOn,
  headDays,
  headsNow,
  isOnFarmNow,
  lastDayOnFarm,
  targetsInPenNow,
  targetsInPenOn,
  weightedHeadDaysInPen,
} from './headcount'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type Batch, type BatchCountEvent } from '../db/types'

const farmId = 'f1'
const TODAY = '2026-09-17'
const YESTERDAY = '2026-09-16'
const TOMORROW = '2026-09-18'

function goat(id: string, extra: Partial<Animal> = {}): Animal {
  return {
    id,
    farmId,
    tagNo: id,
    species: 'goat',
    sex: 'female',
    entryDate: '2026-09-01',
    entryType: 'purchased',
    purchasePrice: 500000,
    status: 'active',
    penId: 'p1',
    ...extra,
  }
}

function batch(id: string, extra: Partial<Batch> = {}): Batch {
  return {
    id,
    farmId,
    name: id,
    species: 'chicken',
    entryDate: '2026-09-01',
    initialCount: 10,
    purchasePrice: 100000,
    status: 'active',
    penId: 'p1',
    ...extra,
  }
}

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'Test',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
    },
    pens: [
      { id: 'p1', farmId, name: 'Shed A' },
      { id: 'p2', farmId, name: 'Shed B' },
    ],
    animals: [],
    batches: [],
    batchEvents: [],
    feedItems: [],
    feedPurchases: [],
    feedLogs: [],
    weightLogs: [],
    outputLogs: [],
    healthLogs: [],
    expenses: [],
    breedings: [],
    penMoves: [],
    cropTypes: [],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}

/** What the Log and Pens screens show for a pen: the heads standing in it now. */
function penHeadsNow(s: Snapshot, penId: string): number {
  const targets = allTargets(s)
  return targetsInPenNow(s, penId, targets).reduce((a, t) => a + headsNow(s, t), 0)
}

const tagsInPenNow = (s: Snapshot, penId: string): string[] =>
  targetsInPenNow(s, penId, allTargets(s)).map((t) => ('tagNo' in t.row ? t.row.tagNo : t.row.name))

describe('what the pen shows now', () => {
  it('drops an animal exited today from the pen on the day of the exit', () => {
    const s = snap({ animals: [goat('a1', { status: 'sold', exitDate: TODAY, exitType: 'meat' }), goat('a2')] })
    expect(penHeadsNow(s, 'p1')).toBe(1)
    expect(tagsInPenNow(s, 'p1')).toEqual(['a2'])
    // the costing view keeps it for the exit day, which is what fed the stale screen
    expect(countOn(s, { type: 'animal', row: s.animals[0] }, TODAY)).toBe(1)
    expect(targetsInPenOn(s, 'p1', TODAY, allTargets(s))).toHaveLength(2)
  })

  it('drops an animal exited yesterday (as it already did)', () => {
    const s = snap({ animals: [goat('a1', { status: 'sold', exitDate: YESTERDAY, exitType: 'meat' }), goat('a2')] })
    expect(penHeadsNow(s, 'p1')).toBe(1)
    expect(tagsInPenNow(s, 'p1')).toEqual(['a2'])
  })

  it('drops an animal whose recorded exit date is in the future', () => {
    // The exit sheet clamps the date to today, but a synced or restored row can carry a later
    // one. The status is what the farmer recorded, so the animal is out of the pen either way.
    const s = snap({ animals: [goat('a1', { status: 'transferred', exitDate: TOMORROW, exitType: 'transferred' })] })
    expect(isOnFarmNow({ type: 'animal', row: s.animals[0] })).toBe(false)
    expect(penHeadsNow(s, 'p1')).toBe(0)
    expect(lastDayOnFarm({ type: 'animal', row: s.animals[0] }, TODAY)).toBe(TOMORROW)
  })

  it('drops a batch closed today, with all of its birds', () => {
    const s = snap({ batches: [batch('b1', { status: 'closed', closedDate: TODAY }), batch('b2')] })
    expect(penHeadsNow(s, 'p1')).toBe(10)
    expect(tagsInPenNow(s, 'p1')).toEqual(['b2'])
    expect(countOn(s, { type: 'batch', row: s.batches[0] }, TODAY)).toBe(10) // costing view unchanged
  })

  it('shows an empty pen once every animal in it has left today', () => {
    const s = snap({
      animals: [
        goat('a1', { status: 'sold', exitDate: TODAY, exitType: 'meat' }),
        goat('a2', { status: 'dead', exitDate: TODAY, exitType: 'dead' }),
      ],
    })
    expect(penHeadsNow(s, 'p1')).toBe(0)
    expect(targetsInPenNow(s, 'p1', allTargets(s))).toEqual([])
  })

  it('still counts an active animal, and follows a pen move', () => {
    const s = snap({
      animals: [goat('a1', { penId: 'p2' })],
      penMoves: [
        { id: 'm1', farmId, targetType: 'animal', targetId: 'a1', date: YESTERDAY, fromPenId: 'p1', penId: 'p2' },
      ],
    })
    expect(penHeadsNow(s, 'p1')).toBe(0)
    expect(penHeadsNow(s, 'p2')).toBe(1)
  })

  it('counts an active batch by its remaining birds', () => {
    const events: BatchCountEvent[] = [
      { id: 'e1', farmId, batchId: 'b1', date: YESTERDAY, type: 'died', count: 2 },
      { id: 'e2', farmId, batchId: 'b1', date: TODAY, type: 'sold', count: 3 },
    ]
    const s = snap({ batches: [batch('b1')], batchEvents: events })
    expect(penHeadsNow(s, 'p1')).toBe(5)
  })
})

describe('the costing head count is untouched by the display rule', () => {
  // One pen, one feed day. a1 is sold today, a2 stays. The shared-cost split for today must
  // still be half each: the sold goat ate this morning's feed.
  const s = snap({
    animals: [goat('a1', { status: 'sold', exitDate: TODAY, exitType: 'meat' }), goat('a2')],
  })
  const t = (i: number): Target => ({ type: 'animal', row: s.animals[i] })

  it('counts an animal sold today for the whole of the exit day', () => {
    expect(countOn(s, t(0), TODAY)).toBe(1)
    expect(countOn(s, t(0), TOMORROW)).toBe(0)
    expect(headDays(s, t(0), '2026-09-01', TODAY)).toBe(17)
    expect(headDays(s, t(1), '2026-09-01', TODAY)).toBe(17)
  })

  it('splits a pen day equally between the animal sold today and the one that stays', () => {
    const members = targetsInPenOn(s, 'p1', TODAY, allTargets(s))
    const counts = members.map((m) => countOn(s, m, TODAY))
    const total = counts.reduce((a, b) => a + b, 0)
    expect(total).toBe(2)
    expect(counts.map((c) => c / total)).toEqual([0.5, 0.5])
  })

  it('splits a pen feed log on the exit day between both, through computeFarm', () => {
    // 10 kg of maize at ₹20/kg fed to the pen today: ₹200 (20,000 paise), half to each, though
    // a1 was sold today and no longer shows in the pen. Run against the whole summary, not the
    // helpers, so the allocation is proved end to end.
    const withFeed = snap({
      animals: s.animals,
      feedItems: [{ id: 'fi1', farmId, name: 'Maize', unit: 'kg' }],
      feedPurchases: [{ id: 'fp1', farmId, feedItemId: 'fi1', date: '2026-09-01', qty: 100, totalCost: 200000 }],
      feedLogs: [
        {
          id: 'fl1',
          farmId,
          date: TODAY,
          targetType: 'pen',
          targetId: 'p1',
          feedItemId: 'fi1',
          qty: 10,
          session: 'morning',
        },
      ],
    })
    const farm = computeFarm(withFeed)
    expect(farm.targets.get(targetKey('animal', 'a1'))?.feedCost).toBe(10000)
    expect(farm.targets.get(targetKey('animal', 'a2'))?.feedCost).toBe(10000)
    expect(farm.unallocatedFeedCost).toBe(0)
  })

  it('keeps the weighted head-days a target spent in a pen', () => {
    expect(weightedHeadDaysInPen(s, t(0), 'p1', '2026-09-01', TODAY)).toBe(17)
    expect(weightedHeadDaysInPen(s, t(1), 'p1', '2026-09-01', TODAY)).toBe(17)
    // Asking past today adds nothing for either: the sold goat stops at its exit date and the
    // active one stops at today (lastDayOnFarm), so tomorrow's costs belong to neither yet.
    expect(weightedHeadDaysInPen(s, t(0), 'p1', '2026-09-01', TOMORROW)).toBe(17)
    expect(weightedHeadDaysInPen(s, t(1), 'p1', '2026-09-01', TOMORROW)).toBe(17)
  })
})
