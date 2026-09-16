import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SPECIES_WEIGHTS } from '../db/types'
import { softDelete } from '../db/db'
import { RPC } from './contract'
import { SyncEngine, SyncError } from './engine'
import { FakeServer } from './fakeServer'
import { assertWorkerTrafficClean, freshDb, OWNER, runCorrectionScenario, runDoneLine, sleep, WORKER, workerTraffic } from './testScenario'

function server(): FakeServer {
  const s = new FakeServer()
  s.addUser(OWNER); s.addUser(WORKER)
  return s
}

describe('sync engine against the in-memory server', () => {
  it('owner and worker log feed offline, sync, and both see both entries; the worker never receives money', async () => {
    const s = server()
    await runDoneLine((u) => s.as(u))
    const { pulls, pushes } = workerTraffic(s.calls)
    assertWorkerTrafficClean(pulls, pushes)
  })

  it('a worker corrects a wrong quantity before syncing; the owner sees the corrected row with the worker as author; the owner\'s rows stay read-only for the worker', async () => {
    const s = server()
    await runCorrectionScenario((u) => s.as(u))
    const { pulls, pushes } = workerTraffic(s.calls)
    assertWorkerTrafficClean(pulls, pushes)
  })

  it('two phones of the owner converge to the server-later write (last writer wins)', async () => {
    const s = server()
    const db1 = freshDb('p1'), db2 = freshDb('p2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({ id: 'f', name: 'Farm', currency: 'INR', language: 'en', speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS }, createdAt: '2026-01-01T00:00:00.000Z' })
    await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    expect(await db2.pens.get('pen')).toMatchObject({ name: 'A' })

    await sleep(5); await db1.pens.update('pen', { name: 'from phone 1' })
    await sleep(5); await db2.pens.update('pen', { name: 'from phone 2' })
    await sleep(5)
    await p1.sync('f')                       // phone 1 lands first: the server's stamp is now later than phone 2's edit
    const r = await p2.sync('f')
    expect(r.rejected).toEqual([{ table: 'pens', id: 'pen', reason: 'stale' }])
    expect(await db2.pens.get('pen')).toMatchObject({ name: 'from phone 1' })
    await p1.sync('f')
    expect(await db1.pens.get('pen')).toMatchObject({ name: 'from phone 1' })

    // A later edit on phone 2 wins the next round.
    await sleep(5); await db2.pens.update('pen', { name: 'phone 2 again' })
    await sleep(5); await p2.sync('f'); await p1.sync('f')
    expect(await db1.pens.get('pen')).toMatchObject({ name: 'phone 2 again' })
  })

  it('a soft delete on the app database is pushed as deleted_at and pulled back on another phone', async () => {
    const s = server()
    const db1 = freshDb('d1'), db2 = freshDb('d2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({ id: 'f', name: 'Farm', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z' })
    await db1.expenses.add({ id: 'e', farmId: 'f', targetType: 'farm', category: 'rent', amount: 100, periodStart: '2026-09-01', periodEnd: '2026-09-30' })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    await sleep(5)
    await db1.transaction('rw', db1.expenses, async () => { await db1.expenses.update('e', { deletedAt: new Date().toISOString() }) })
    await p1.sync('f'); await p2.sync('f')
    expect((await db2.expenses.get('e'))!.deletedAt).toBeTruthy()
    expect(s.farms.get('f')!.tables.get('expenses')!.get('e')!.deleted_at).toBeTruthy()
    void softDelete // the app's helper does the same update on the app database
  })

  it('health schedules travel on the farm row; "Reset to defaults" on one phone clears them on the other (item 8)', async () => {
    const s = server()
    const db1 = freshDb('h1'), db2 = freshDb('h2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const rows = [{ id: 'x', species: 'goat' as const, type: 'vaccine' as const, name: 'PPR', firstDueDays: 150, basis: 'birth' as const, repeatDays: 365 }]
    await db1.farms.add({ id: 'f', name: 'Farm', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z', healthSchedules: rows })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    expect((await db2.farms.get('f'))!.healthSchedules).toEqual(rows)

    // Phone 2 switches the farm to "no schedules"; phone 1 sees [] (not the defaults).
    await sleep(5); await db2.farms.update('f', { healthSchedules: [] })
    await sleep(5); await p2.sync('f'); await p1.sync('f')
    expect((await db1.farms.get('f'))!.healthSchedules).toEqual([])

    // Phone 1 resets to the built-in defaults; phone 2 must fall back too (null on the server, absent locally).
    await sleep(5); await db1.farms.update('f', { healthSchedules: undefined })
    await sleep(5); await p1.sync('f'); await p2.sync('f')
    expect(s.farms.get('f')!.tables.get('farms')!.get('f')!.health_schedules).toBeNull()
    expect('healthSchedules' in (await db2.farms.get('f'))!).toBe(false)
  })

  it('reports offline, privilege and generic errors in its status and runs one sync at a time', async () => {
    const s = server()
    const db1 = freshDb('s1')
    let online = false
    const engine = new SyncEngine(db1, s.as(OWNER), { isOnline: () => online, log: () => {} })
    await db1.farms.add({ id: 'f', name: 'Farm', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z' })
    await engine.link('f', 'owner', OWNER.id)
    await expect(engine.sync('f')).rejects.toBeInstanceOf(SyncError)
    expect(engine.status.state).toBe('offline')

    online = true
    // Not a member yet (link without create_farm): the server raises insufficient_privilege.
    await expect(engine.sync('f')).rejects.toMatchObject({ kind: 'privilege' })
    expect(engine.status.state).toBe('privilege')

    const broken = new SyncEngine(db1, { rpc: async () => { throw new Error('boom') } }, { isOnline: () => true, log: () => {} })
    await expect(broken.sync('f')).rejects.toMatchObject({ kind: 'error', message: 'boom' })
    expect(broken.status.state).toBe('error')

    await s.as(OWNER).rpc(RPC.createFarm, { p_farm: { id: 'f', name: 'Farm' } })
    const a = engine.sync('f'), b = engine.sync('f')
    expect(a).toBe(b)
    await a
    expect(engine.status.state).toBe('ok')
    expect(s.calls.filter((c) => c.name === RPC.pullChanges).length).toBe(1)
  })

  it('deleteFarm removes the farm on the server and wipes the phone', async () => {
    const s = server()
    const db1 = freshDb('x1')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({ id: 'f', name: 'Farm', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z' })
    await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
    await p1.uploadFarm(OWNER.id)
    await p1.deleteFarm('f')
    expect(s.farms.has('f')).toBe(false)
    expect(await db1.farms.count()).toBe(0)
    expect(await db1.pens.count()).toBe(0)
    expect(await db1.syncState.count()).toBe(0)
  })
})
