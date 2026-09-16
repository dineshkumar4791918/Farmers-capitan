// File backup and restore next to the cloud link (scenario: restore over a linked farm).
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from './db'
import { exportBackup, importBackup } from './backup'
import { RPC } from '../sync/contract'
import { SyncEngine } from '../sync/engine'
import { FakeServer } from '../sync/fakeServer'
import { OWNER, sleep } from '../sync/testScenario'

const farm = { id: 'f', name: 'Farm', currency: 'INR', language: 'en' as const, speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z' }

describe('importBackup', () => {
  it('unlinks the phone, makes it its own owner, keeps the file\'s prices and re-stamps every row as a fresh local change', async () => {
    await db.farms.add(farm)
    await db.animals.add({ id: 'a', farmId: 'f', tagNo: 'G-1', species: 'goat', sex: 'female', entryDate: '2026-09-01', entryType: 'purchased', purchasePrice: 85000, status: 'active' })
    await db.expenses.add({ id: 'e', farmId: 'f', targetType: 'farm', category: 'rent', amount: 100, periodStart: '2026-09-01', periodEnd: '2026-09-30' })
    const file = await exportBackup()
    expect((file.tables.animals[0] as { purchasePrice: number }).purchasePrice).toBe(85000)

    // This phone was meanwhile linked as a worker.
    await db.syncState.put({ farmId: 'f', role: 'worker', userId: 'u-worker', lastPulledAt: null, lastPushedAt: null })
    db.role = 'worker'
    await sleep(3)
    const restoredAt = new Date().toISOString()
    await importBackup(file)

    expect(await db.syncState.count()).toBe(0)
    expect(db.role).toBe('owner')
    expect(await db.animals.get('a')).toMatchObject({ purchasePrice: 85000 })
    expect(await db.expenses.get('e')).toMatchObject({ amount: 100 })
    for (const row of await db.animals.toArray()) expect(row.updatedAt! >= restoredAt).toBe(true)
  })

  it('design hazard: relinking after a restore pushes the file\'s rows over newer cloud rows (the UI only offers Open, which wipes the restore)', async () => {
    const s = new FakeServer(); s.addUser(OWNER)
    const engine = new SyncEngine(db, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db.farms.clear(); await db.animals.clear(); await db.expenses.clear(); await db.pens.clear()
    await db.farms.add(farm)
    await db.pens.add({ id: 'pen', farmId: 'f', name: 'as backed up' })
    await engine.uploadFarm(OWNER.id)
    const file = await exportBackup()
    await sleep(3)
    // The owner's other phone renames the pen after the backup was taken.
    await s.as(OWNER).rpc(RPC.pushChanges, { p_farm_id: 'f', p_changes: { pens: [{ id: 'pen', client_updated_at: new Date().toISOString(), name: 'renamed later on another phone' }] } })
    await sleep(3)
    await importBackup(file)
    expect(await db.syncState.count()).toBe(0) // nothing is pushed until the farm is linked again
    await engine.link('f', 'owner', OWNER.id)  // not reachable from the Cloud page: it offers Open (wipe + pull) for a farm the account already has
    const r = await engine.sync('f')
    expect(r.rejected).toEqual([])
    expect(s.farms.get('f')!.tables.get('pens')!.get('pen')!.name).toBe('as backed up')
  })
})
