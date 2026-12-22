import { describe, expect, it } from 'vitest'
import { computeFarm } from './summary'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal } from '../db/types'
import { penOn } from './headcount'
import { dueHealthItems } from './health'
import { buildOffspring, expectedBirths, expectedDateFor, suggestKidTags } from './breeding'

const farmId = 'f1'
function goat(id: string, extra: Partial<Animal> = {}): Animal {
  return {
    id,
    farmId,
    tagNo: id,
    species: 'goat',
    sex: 'female',
    entryDate: '2026-03-01',
    entryType: 'purchased',
    purchasePrice: 500000,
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
      { id: 'p1', farmId, name: 'A' },
      { id: 'p2', farmId, name: 'B' },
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
    today: '2026-03-30',
    ...over,
  }
}

describe('pen history', () => {
  it('reconstructs the pen an animal was in on a date', () => {
    const s = snap({
      animals: [goat('a1', { penId: 'p2' })],
      penMoves: [
        { id: 'm1', farmId, targetType: 'animal', targetId: 'a1', date: '2026-03-15', fromPenId: 'p1', penId: 'p2' },
      ],
    })
    const t = { type: 'animal' as const, row: s.animals[0] }
    expect(penOn(s, t, '2026-03-10')).toBe('p1')
    expect(penOn(s, t, '2026-03-15')).toBe('p2')
    expect(penOn(s, t, '2026-03-20')).toBe('p2')
  })
  it('gives pen feed only to animals that were in the pen on that date', () => {
    const s = snap({
      feedItems: [{ id: 'fi', farmId, name: 'C', unit: 'kg' }],
      animals: [goat('a1', { penId: 'p2' }), goat('a2')],
      penMoves: [
        { id: 'm1', farmId, targetType: 'animal', targetId: 'a1', date: '2026-03-15', fromPenId: 'p1', penId: 'p2' },
      ],
      feedLogs: [
        {
          id: 'l1',
          farmId,
          date: '2026-03-10',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 1000,
          targetType: 'pen',
          targetId: 'p1',
        },
        {
          id: 'l2',
          farmId,
          date: '2026-03-20',
          session: 'morning',
          feedItemId: 'fi',
          qty: 4,
          costAtLog: 1000,
          targetType: 'pen',
          targetId: 'p1',
        },
      ],
    })
    const f = computeFarm(s)
    expect(f.targets.get('animal:a1')!.feedCost).toBe(500)
    expect(f.targets.get('animal:a2')!.feedCost).toBe(1500)
  })
  it('splits a pen-tagged expense by head-days spent in that pen', () => {
    const s = snap({
      animals: [goat('a1', { penId: 'p2' }), goat('a2')],
      penMoves: [
        { id: 'm1', farmId, targetType: 'animal', targetId: 'a1', date: '2026-03-16', fromPenId: 'p1', penId: 'p2' },
      ],
      expenses: [
        {
          id: 'x',
          farmId,
          targetType: 'pen',
          targetId: 'p1',
          category: 'electricity',
          amount: 4500,
          periodStart: '2026-03-01',
          periodEnd: '2026-03-30',
        },
      ],
    })
    const f = computeFarm(s)
    // a1: 15 days in p1, a2: 30 days → 1/3 and 2/3
    expect(f.targets.get('animal:a1')!.directExpense).toBeCloseTo(1500, 5)
    expect(f.targets.get('animal:a2')!.directExpense).toBeCloseTo(3000, 5)
  })
})

describe('health reminders', () => {
  it('lists the latest due item per target and treatment, with overdue status', () => {
    const s = snap({
      animals: [goat('a1'), goat('a2', { status: 'sold', exitDate: '2026-03-20', exitType: 'live' })],
      healthLogs: [
        {
          id: 'h1',
          farmId,
          date: '2026-01-01',
          targetType: 'animal',
          targetId: 'a1',
          type: 'deworm',
          name: 'Albendazole',
          cost: 0,
          nextDueDate: '2026-03-01',
        },
        {
          id: 'h2',
          farmId,
          date: '2026-03-01',
          targetType: 'animal',
          targetId: 'a1',
          type: 'deworm',
          name: 'albendazole',
          cost: 0,
          nextDueDate: '2026-03-28',
        },
        {
          id: 'h3',
          farmId,
          date: '2026-03-01',
          targetType: 'animal',
          targetId: 'a1',
          type: 'vaccine',
          name: 'PPR',
          cost: 0,
          nextDueDate: '2026-06-01',
        },
        {
          id: 'h4',
          farmId,
          date: '2026-03-01',
          targetType: 'animal',
          targetId: 'a2',
          type: 'deworm',
          name: 'X',
          cost: 0,
          nextDueDate: '2026-03-25',
        },
      ],
    })
    const due = dueHealthItems(s)
    expect(due).toHaveLength(1)
    expect(due[0].log.id).toBe('h2')
    expect(due[0].status).toBe('overdue')
    expect(due[0].daysLeft).toBe(-2)
  })
})

describe('breeding', () => {
  it('suggests an expected date from species gestation', () => {
    expect(expectedDateFor('goat', '2026-01-01')).toBe('2026-05-31')
    expect(expectedDateFor('cow', '2026-01-01')).toBe('2026-10-11')
  })
  it('builds offspring rows linked to the mother', () => {
    const m = goat('m1', { breed: 'Boer', penId: 'p2' })
    const kids = buildOffspring(
      m,
      '2026-03-20',
      [
        { tagNo: 'm1-K1', sex: 'female' },
        { tagNo: 'm1-K2', sex: 'male' },
      ],
      ['k1', 'k2'],
    )
    expect(kids).toHaveLength(2)
    expect(kids[0]).toMatchObject({
      id: 'k1',
      motherId: 'm1',
      entryType: 'born',
      purchasePrice: 0,
      dob: '2026-03-20',
      entryDate: '2026-03-20',
      breed: 'Boer',
      penId: 'p2',
      species: 'goat',
    })
  })
  it('skips taken tags when suggesting kid tags', () => {
    expect(suggestKidTags('G1', 2, new Set(['g1-k1']))).toEqual(['G1-K2', 'G1-K3'])
  })
  it('lists expected births within the horizon', () => {
    const s = snap({
      animals: [goat('m1')],
      breedings: [
        { id: 'b1', farmId, motherId: 'm1', status: 'expecting', matingDate: '2025-11-01', expectedDate: '2026-04-05' },
        { id: 'b2', farmId, motherId: 'm1', status: 'expecting', matingDate: '2026-01-01', expectedDate: '2026-05-31' },
      ],
    })
    const e = expectedBirths(s)
    expect(e.map((x) => x.breeding.id)).toEqual(['b1'])
    expect(e[0].daysLeft).toBe(6)
  })
})
