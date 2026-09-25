import { describe, expect, it } from 'vitest'
import { quickFeedPlan } from './quickFeed'
import { MAIZE, snapshot, TODAY } from '../test/fixtures'
import type { Animal, FeedLog } from './types'

const log = (over: Partial<FeedLog>): FeedLog => ({
  id: 'l',
  farmId: 'farm-1',
  date: '2026-09-10',
  session: 'morning',
  feedItemId: MAIZE.id,
  qty: 3,
  targetType: 'pen',
  targetId: 'shed',
  ...over,
})

describe('the swipe on a row of the round (same as last time, in one gesture)', () => {
  it('repeats the latest entry for the target, priced at the current cost per unit', () => {
    const s = snapshot({
      feedLogs: [log({ id: 'a', date: '2026-09-01', qty: 2 }), log({ id: 'b', date: '2026-09-10', qty: 3 })],
    })
    const plan = quickFeedPlan(s, { type: 'pen', id: 'shed' }, 'evening')
    expect(plan.kind).toBe('log')
    if (plan.kind !== 'log') return
    expect(plan.logs).toHaveLength(1)
    expect(plan.logs[0]).toMatchObject({
      date: TODAY,
      session: 'evening',
      feedItemId: MAIZE.id,
      qty: 3,
      targetId: 'shed',
    })
    expect(plan.logs[0].costAtLog).toBe(3 * 2000) // maize is ₹20 a kilo in the fixture
  })

  it('a pen fed animal by animal repeats each animal, skipping one already logged this session', () => {
    const goat = (id: string): Animal => ({
      id,
      farmId: 'farm-1',
      tagNo: id,
      species: 'goat',
      sex: 'female',
      entryDate: '2026-01-01',
      entryType: 'purchased',
      purchasePrice: 0,
      status: 'active',
      penId: 'shed',
    })
    const s = snapshot({
      pens: [{ id: 'shed', farmId: 'farm-1', name: 'Shed' }],
      animals: [goat('G-1'), goat('G-2')],
      feedLogs: [
        log({ id: 'a', targetType: 'animal', targetId: 'G-1', qty: 1 }),
        log({ id: 'b', targetType: 'animal', targetId: 'G-2', qty: 2 }),
        log({ id: 'c', targetType: 'animal', targetId: 'G-2', qty: 2, date: TODAY, session: 'evening' }),
      ],
    })
    const plan = quickFeedPlan(s, { type: 'pen', id: 'shed' }, 'evening')
    expect(plan.kind).toBe('log')
    if (plan.kind !== 'log') return
    expect(plan.logs.map((l) => [l.targetId, l.qty])).toEqual([['G-1', 1]])
  })

  it('has nothing to repeat for a pen never fed, and nothing to add when this session is already logged', () => {
    expect(quickFeedPlan(snapshot(), { type: 'pen', id: 'shed' }, 'morning').kind).toBe('nothing')
    const s = snapshot({ feedLogs: [log({ id: 'today', date: TODAY, session: 'morning' })] })
    const plan = quickFeedPlan(s, { type: 'pen', id: 'shed' }, 'morning')
    expect(plan.kind).toBe('already')
    // The other session of the same day is still open.
    expect(quickFeedPlan(s, { type: 'pen', id: 'shed' }, 'evening').kind).toBe('log')
  })
})
