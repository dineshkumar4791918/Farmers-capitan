import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SPECIES_WEIGHTS } from '../db/types'
import { softDelete } from '../db/db'
import { RPC } from './contract'
import { SyncEngine, SyncError, type SyncApi } from './engine'
import { FakeServer } from './fakeServer'
import { assertWorkerTrafficClean, freshDb, OWNER, runCorrectionScenario, runDoneLine, sleep, WORKER, workerTraffic } from './testScenario'

const HOUR = 3_600_000

/** A server whose clock is `skewMs` ahead of this process (the phone). */
function server(skewMs = 0): FakeServer {
  const s = new FakeServer(() => new Date(Date.now() + skewMs))
  s.addUser(OWNER); s.addUser(WORKER)
  return s
}

const quiet = { isOnline: () => true, log: () => {} }
const farmRow = { id: 'f', name: 'Farm', currency: 'INR', language: 'en' as const, speciesWeights: {}, createdAt: '2026-01-01T00:00:00.000Z' }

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

  describe('clock skew (the server stamps updated_at with its own clock)', () => {
    it('a phone whose clock lags the server by 2 h still gets its edits accepted', async () => {
      const s = server(2 * HOUR)
      const db1 = freshDb('lag')
      const p1 = new SyncEngine(db1, s.as(OWNER), quiet)
      await db1.farms.add(farmRow)
      await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
      await p1.uploadFarm(OWNER.id)
      await sleep(5)
      await db1.pens.update('pen', { name: 'renamed on the slow phone' })
      const r = await p1.sync('f')
      expect(r.rejected).toEqual([])
      expect(r.pushed).toBe(1)
      expect(s.farms.get('f')!.tables.get('pens')!.get('pen')!.name).toBe('renamed on the slow phone')
      expect(await db1.pens.get('pen')).toMatchObject({ name: 'renamed on the slow phone' })
      expect(await p1.countPending('f')).toBe(0)
    })

    it('a phone whose clock runs 2 h ahead does not beat a newer edit made on a correct clock', async () => {
      const s = server(-2 * HOUR) // the server (and the other phone) keep the correct time; this phone is ahead
      const db1 = freshDb('ahead')
      const p1 = new SyncEngine(db1, s.as(OWNER), quiet)
      await db1.farms.add(farmRow)
      await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
      await p1.uploadFarm(OWNER.id)
      await sleep(5)
      await db1.pens.update('pen', { name: 'older edit, fast clock' }) // offline for now
      await sleep(5)
      // The owner's other phone, on a correct clock, edits the same pen later and syncs first.
      const correctNow = new Date(Date.now() - 2 * HOUR).toISOString()
      await s.as(OWNER).rpc(RPC.pushChanges, { p_farm_id: 'f', p_changes: { pens: [{ id: 'pen', client_updated_at: correctNow, name: 'newer edit, correct clock' }] } })
      await sleep(5)
      const r = await p1.sync('f')
      expect(r.rejected).toEqual([{ table: 'pens', id: 'pen', reason: 'stale' }])
      expect(s.farms.get('f')!.tables.get('pens')!.get('pen')!.name).toBe('newer edit, correct clock')
      expect(await db1.pens.get('pen')).toMatchObject({ name: 'newer edit, correct clock' })
    })

    it('a write made while a run is in flight is kept and pushed by the next run, whatever the clocks', async () => {
      const s = server(2 * HOUR)
      const db1 = freshDb('inflight')
      const base = s.as(OWNER)
      let typed = false
      const api: SyncApi = {
        rpc: async (name, args) => {
          // A pull takes a moment on a real link; the user types while it is on the wire.
          if (name === RPC.pullChanges && !typed) { typed = true; await sleep(5); await db1.pens.update('pen', { name: 'typed during sync' }) }
          return base.rpc(name, args)
        },
      }
      const p1 = new SyncEngine(db1, api, quiet)
      await db1.farms.add(farmRow)
      await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
      await p1.uploadFarm(OWNER.id) // the pull of this run lands after the in-flight write
      expect(await db1.pens.get('pen')).toMatchObject({ name: 'typed during sync' })
      expect(await p1.countPending('f')).toBe(1)
      await sleep(5)
      const r = await p1.sync('f')
      expect(r.rejected).toEqual([])
      expect(r.pushed).toBe(1)
      expect(s.farms.get('f')!.tables.get('pens')!.get('pen')!.name).toBe('typed during sync')
      expect(await p1.countPending('f')).toBe(0)
    })
  })

  it('a long-offline phone pushes in chunks, resumes after a failed chunk, and sends every row exactly once', async () => {
    const s = server()
    const db1 = freshDb('chunks')
    const base = s.as(OWNER)
    let pushes = 0
    let dropOnce = true
    const api: SyncApi = {
      rpc: async (name, args) => {
        if (name === RPC.pushChanges) { pushes++; if (pushes === 3 && dropOnce) { dropOnce = false; throw new Error('network dropped') } }
        return base.rpc(name, args)
      },
    }
    const p1 = new SyncEngine(db1, api, { ...quiet, pushChunkRows: 4 })
    await db1.farms.add(farmRow)
    await p1.uploadFarm(OWNER.id)
    expect(pushes).toBe(1)
    await sleep(5)
    for (let i = 0; i < 10; i++) { await db1.pens.add({ id: `pen-${i}`, farmId: 'f', name: `Pen ${i}` }); await sleep(3) }
    expect(await p1.countPending('f')).toBe(10)
    // The owner's other phone lands a pen-0 first; this phone's older pen-0 will be refused as stale.
    await base.rpc(RPC.pushChanges, { p_farm_id: 'f', p_changes: { pens: [{ id: 'pen-0', client_updated_at: new Date().toISOString(), name: 'pen 0 from the other phone' }] } })
    await sleep(5)

    // Chunk 1 (pen-0..3) lands, chunk 2 dies on the wire: the run fails, the cursor has moved past chunk 1.
    await expect(p1.sync('f')).rejects.toMatchObject({ name: 'SyncError', message: 'network dropped' })
    expect(pushes).toBe(3)
    expect(await p1.countPending('f')).toBe(6)
    expect(s.farms.get('f')!.tables.get('pens')!.size).toBe(4)

    // The retry sends only the rest, in two chunks, and reports the stale pen-0 of the failed run.
    const r = await p1.sync('f')
    expect(pushes).toBe(5)
    expect(r.pushed).toBe(6)
    expect(r.rejected).toEqual([{ table: 'pens', id: 'pen-0', reason: 'stale' }])
    expect(await db1.pens.get('pen-0')).toMatchObject({ name: 'pen 0 from the other phone' })
    expect(await p1.countPending('f')).toBe(0)
    const sent = s.calls
      .filter((c) => c.name === RPC.pushChanges && c.user === OWNER.id && c.result !== undefined)
      .flatMap((c) => ((c.args.p_changes as PushChanges).pens ?? []).map((p) => p.id))
    expect([...sent].sort()).toEqual(['pen-0', ...Array.from({ length: 10 }, (_, i) => `pen-${i}`)].sort()) // pen-0 once from each phone
    expect(s.farms.get('f')!.tables.get('pens')!.size).toBe(10)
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
