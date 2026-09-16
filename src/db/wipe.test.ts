// "Delete all data on this phone" (Privacy page) must forget the cloud link as well as the
// rows: a stale syncState row would make the next farm set up on this phone sync into the old
// cloud farm, and keep a worker's money-dropping write hooks on a farm the phone now owns.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from './db'
import { getRole } from '../sync/role'
import { wipeAllTables } from './wipe'

const farm = (id: string) => ({
  id,
  name: 'Farm',
  currency: 'INR',
  language: 'en' as const,
  speciesWeights: {},
  createdAt: '2026-01-01T00:00:00.000Z',
})

describe('wipeAllTables', () => {
  it('clears the rows, the sync link and the worker role, so the next farm on this phone is its own', async () => {
    await db.farms.add(farm('old'))
    await db.pens.add({ id: 'p', farmId: 'old', name: 'A' })
    await db.syncState.put({
      farmId: 'old',
      role: 'worker',
      userId: 'u-worker',
      lastPulledAt: null,
      lastPushedAt: null,
    })
    db.role = 'worker'

    await wipeAllTables()

    expect(await db.farms.count()).toBe(0)
    expect(await db.pens.count()).toBe(0)
    expect(await db.syncState.count()).toBe(0)
    expect(db.role).toBe('owner')
    expect(getRole()).toBe('owner')
    expect(db.dirty).toBe(false)

    // A farm set up afterwards keeps its purchase prices: the hooks no longer treat this as a worker's phone.
    await db.farms.add(farm('new'))
    await db.animals.add({
      id: 'a',
      farmId: 'new',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-09-01',
      entryType: 'purchased',
      purchasePrice: 50000,
      status: 'active',
    })
    expect((await db.animals.get('a'))!.purchasePrice).toBe(50000)
  })
})
