import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { afterEach, describe, expect, it } from 'vitest'
import { FarmDB } from './db'

const NAME = 'upgrade-test'

afterEach(async () => {
  await Dexie.delete(NAME)
})

describe('Dexie upgrade to version 5 (products, item 22)', () => {
  it('forgets the pull cursor, so rows the old app pulled past and could not store come down again', async () => {
    const old = new Dexie(NAME)
    old.version(4).stores({ farms: 'id', syncState: 'farmId' })
    await old.table('syncState').add({
      farmId: 'f',
      role: 'worker',
      userId: 'u',
      lastPulledAt: '2026-12-20T00:00:00.000Z',
      lastPushedAt: '2026-12-19T00:00:00.000Z',
      clockOffsetMs: 1200,
    })
    old.close()

    const db = new FarmDB(NAME)
    // Only the pull cursor: what this phone still has to push is as it was.
    expect(await db.syncState.get('f')).toEqual({
      farmId: 'f',
      role: 'worker',
      userId: 'u',
      lastPulledAt: null,
      lastPushedAt: '2026-12-19T00:00:00.000Z',
      clockOffsetMs: 1200,
    })
    await db.syncState.update('f', { lastPulledAt: '2026-12-22T00:00:00.000Z' })
    db.close()

    // Once only: opening the app again keeps the cursor.
    const again = new FarmDB(NAME)
    expect((await again.syncState.get('f'))!.lastPulledAt).toBe('2026-12-22T00:00:00.000Z')
    again.close()
  })
})
