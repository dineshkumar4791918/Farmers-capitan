import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import { farmChangesFor } from './farmSettings'
import { schedulesFor, DEFAULT_HEALTH_SCHEDULES } from '../calc/healthSchedule'

describe('health schedules on the farm row (item 8)', () => {
  it('"Reset to defaults" removes the field so the defaults apply again, and the row is re-stamped for sync', async () => {
    const db = new FarmDB(`farm-settings-test-${Date.now()}`)
    await db.farms.add({ id: 'f', name: 'F', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '' })
    await db.farms.update('f', { healthSchedules: [] })
    expect(schedulesFor((await db.farms.get('f'))!)).toEqual([])
    const before = (await db.farms.get('f'))!.updatedAt!
    await new Promise((r) => setTimeout(r, 3))
    await db.farms.update('f', { healthSchedules: undefined })
    const after = (await db.farms.get('f'))!
    expect('healthSchedules' in after).toBe(false)
    expect(schedulesFor(after)).toBe(DEFAULT_HEALTH_SCHEDULES)
    expect(after.updatedAt! > before).toBe(true)
  })
})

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
