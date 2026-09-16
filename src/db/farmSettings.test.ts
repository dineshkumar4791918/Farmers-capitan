import { describe, expect, it } from 'vitest'
import { farmChangesFor } from './farmSettings'

describe('farm settings by role (item 7)', () => {
  const all = { name: 'Hill farm', currency: 'INR', language: 'ta' as const, speciesWeights: { goat: 1 }, marketRates: { goat: { perKgLive: 50000, enteredOn: '2026-09-16' } } }
  it('the owner writes every field', () => {
    expect(farmChangesFor('owner', all)).toEqual(all)
  })
  it('a worker writes only the language; nothing when no language was chosen', () => {
    expect(farmChangesFor('worker', all)).toEqual({ language: 'ta' })
    expect(farmChangesFor('worker', { name: 'Renamed', currency: 'USD' })).toEqual({})
  })
})
