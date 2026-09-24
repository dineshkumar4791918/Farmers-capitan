import { describe, expect, it } from 'vitest'
import { feedRound, sessionNow } from './round'
import { snapshot } from '../test/fixtures'
import type { Animal, Batch, FeedLog, Pen } from '../db/types'

const TODAY = '2026-09-24'
const labels = { pen: 'Pen', count: 'nos', species: (sp: string) => sp }

function farm(over: { pens?: Pen[]; animals?: Animal[]; batches?: Batch[]; feedLogs?: FeedLog[] } = {}) {
  return snapshot({ ...over, today: TODAY })
}

const goat = (id: string, penId?: string): Animal => ({
  id,
  farmId: 'f',
  tagNo: id,
  species: 'goat',
  sex: 'female',
  entryDate: '2026-01-01',
  entryType: 'purchased',
  purchasePrice: 0,
  status: 'active',
  penId,
})
const feed = (
  id: string,
  targetType: 'pen' | 'animal',
  targetId: string,
  session: 'morning' | 'evening',
  at: string,
): FeedLog => ({
  id,
  farmId: 'f',
  date: TODAY,
  session,
  feedItemId: 'item',
  qty: 1,
  targetType,
  targetId,
  updatedAt: at,
})

describe('the feed round on Home', () => {
  it('lists pens with animals and the animals kept in no pen, and ticks what this session logged', () => {
    const s = farm({
      pens: [
        { id: 'shed', farmId: 'f', name: 'Shed' },
        { id: 'empty', farmId: 'f', name: 'Empty' },
        { id: 'field', farmId: 'f', name: 'Field', kind: 'plot' },
      ],
      animals: [goat('G-1', 'shed'), goat('G-2', 'shed'), goat('G-3')],
      feedLogs: [feed('l1', 'pen', 'shed', 'morning', '2026-09-24T06:00:00.000Z')],
    })
    const r = feedRound(s, 'morning', labels)
    expect(r.rows.map((x) => [x.name, x.done])).toEqual([
      ['Shed', true],
      ['G-3', false],
    ])
    expect(r.rows[0].sub).toBe('Pen · 2 nos')
    expect(r.rows[0].species).toBe('goat')
    expect(r.rows[0].log?.id).toBe('l1')
    expect(r.fed).toBe(1)
    expect(r.total).toBe(2)
    // The evening has not been logged.
    expect(feedRound(s, 'evening', labels).fed).toBe(0)
  })

  it('a pen counts as fed when every animal in it was logged on its own, by the latest of those logs', () => {
    const s = farm({
      pens: [{ id: 'shed', farmId: 'f', name: 'Shed' }],
      animals: [goat('G-1', 'shed'), goat('G-2', 'shed')],
      feedLogs: [feed('a', 'animal', 'G-1', 'morning', '2026-09-24T06:00:00.000Z')],
    })
    expect(feedRound(s, 'morning', labels).rows[0].done).toBe(false)
    const s2 = farm({
      pens: [{ id: 'shed', farmId: 'f', name: 'Shed' }],
      animals: [goat('G-1', 'shed'), goat('G-2', 'shed')],
      feedLogs: [
        feed('a', 'animal', 'G-1', 'morning', '2026-09-24T06:00:00.000Z'),
        feed('b', 'animal', 'G-2', 'morning', '2026-09-24T06:30:00.000Z'),
      ],
    })
    const row = feedRound(s2, 'morning', labels).rows[0]
    expect(row.done).toBe(true)
    expect(row.log?.id).toBe('b')
  })

  it('the session follows the clock: morning until two, then evening', () => {
    expect(sessionNow(6)).toBe('morning')
    expect(sessionNow(13)).toBe('morning')
    expect(sessionNow(14)).toBe('evening')
    expect(sessionNow(20)).toBe('evening')
  })
})
