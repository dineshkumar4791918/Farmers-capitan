import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SPECIES_WEIGHTS } from '../db/types'
import { softDelete, TABLE_NAMES, type FarmDB } from '../db/db'
import { entriesOn } from '../db/logs'
import { feedCoster, feedStocks } from '../calc/feed'
import { penOn } from '../calc/headcount'
import { feedUsage } from '../calc/reports'
import { allTargets, type Snapshot } from '../calc/snapshot'
import { computeFarm } from '../calc/summary'
import { RPC, type PushChanges } from './contract'
import { SyncEngine, SyncError, type PhotoStore, type SyncApi } from './engine'
import { FakeServer } from './fakeServer'
import { roleFromState } from './role'
import {
  assertNoMoney,
  assertWorkerTrafficClean,
  freshDb,
  OWNER,
  runCorrectionScenario,
  runDoneLine,
  sleep,
  WORKER,
  workerTraffic,
} from './testScenario'

const HOUR = 3_600_000

/** The app's snapshot (useSnapshot.ts) over a test database: live rows only. */
async function snapshotOf(db: FarmDB, today: string): Promise<Snapshot> {
  const live = <T extends { deletedAt?: string }>(rows: T[]) => rows.filter((r) => !r.deletedAt)
  const t: Record<string, unknown[]> = {}
  for (const name of TABLE_NAMES) t[name] = live(await db.table(name).toArray())
  return {
    farm: t.farms[0],
    pens: t.pens,
    animals: t.animals,
    batches: t.batches,
    batchEvents: t.batchEvents,
    feedItems: t.feedItems,
    feedPurchases: t.feedPurchases,
    feedLogs: t.feedLogs,
    weightLogs: t.weightLogs,
    outputLogs: t.outputLogs,
    healthLogs: t.healthLogs,
    expenses: t.expenses,
    breedings: t.breedings,
    penMoves: t.penMoves,
    cropTypes: t.cropTypes,
    products: t.products,
    productLogs: t.productLogs,
    today,
  } as Snapshot
}

/** A server whose clock is `skewMs` ahead of this process (the phone). */
function server(skewMs = 0): FakeServer {
  const s = new FakeServer(() => new Date(Date.now() + skewMs))
  s.addUser(OWNER)
  s.addUser(WORKER)
  return s
}

const quiet = { isOnline: () => true, log: () => {} }
const farmRow = {
  id: 'f',
  name: 'Farm',
  currency: 'INR',
  language: 'en' as const,
  speciesWeights: {},
  createdAt: '2026-01-01T00:00:00.000Z',
}

describe('sync engine against the in-memory server', () => {
  it('owner and worker log feed offline, sync, and both see both entries; the worker never receives money', async () => {
    const s = server()
    await runDoneLine((u) => s.as(u))
    const { pulls, pushes } = workerTraffic(s.calls)
    assertWorkerTrafficClean(pulls, pushes)
  })

  it("a worker corrects a wrong quantity before syncing; the owner sees the corrected row with the worker as author; the owner's rows stay read-only for the worker", async () => {
    const s = server()
    await runCorrectionScenario((u) => s.as(u))
    const { pulls, pushes } = workerTraffic(s.calls)
    assertWorkerTrafficClean(pulls, pushes)
  })

  it('two phones of the owner converge to the server-later write (last writer wins)', async () => {
    const s = server()
    const db1 = freshDb('p1'),
      db2 = freshDb('p2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({
      id: 'f',
      name: 'Farm',
      currency: 'INR',
      language: 'en',
      speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    expect(await db2.pens.get('pen')).toMatchObject({ name: 'A' })

    await sleep(5)
    await db1.pens.update('pen', { name: 'from phone 1' })
    await sleep(5)
    await db2.pens.update('pen', { name: 'from phone 2' })
    await sleep(5)
    await p1.sync('f') // phone 1 lands first: the server's stamp is now later than phone 2's edit
    const r = await p2.sync('f')
    expect(r.rejected).toEqual([{ table: 'pens', id: 'pen', reason: 'stale' }])
    expect(await db2.pens.get('pen')).toMatchObject({ name: 'from phone 1' })
    await p1.sync('f')
    expect(await db1.pens.get('pen')).toMatchObject({ name: 'from phone 1' })

    // A later edit on phone 2 wins the next round.
    await sleep(5)
    await db2.pens.update('pen', { name: 'phone 2 again' })
    await sleep(5)
    await p2.sync('f')
    await p1.sync('f')
    expect(await db1.pens.get('pen')).toMatchObject({ name: 'phone 2 again' })
  })

  it('a soft delete on the app database is pushed as deleted_at and pulled back on another phone', async () => {
    const s = server()
    const db1 = freshDb('d1'),
      db2 = freshDb('d2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({
      id: 'f',
      name: 'Farm',
      currency: 'INR',
      language: 'en',
      speciesWeights: {},
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await db1.expenses.add({
      id: 'e',
      farmId: 'f',
      targetType: 'farm',
      category: 'rent',
      amount: 100,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
    })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    await sleep(5)
    await db1.transaction('rw', db1.expenses, async () => {
      await db1.expenses.update('e', { deletedAt: new Date().toISOString() })
    })
    await p1.sync('f')
    await p2.sync('f')
    expect((await db2.expenses.get('e'))!.deletedAt).toBeTruthy()
    expect(s.farms.get('f')!.tables.get('expenses')!.get('e')!.deleted_at).toBeTruthy()
    void softDelete // the app's helper does the same update on the app database
  })

  it('health schedules travel on the farm row; "Reset to defaults" on one phone clears them on the other (item 8)', async () => {
    const s = server()
    const db1 = freshDb('h1'),
      db2 = freshDb('h2')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const p2 = new SyncEngine(db2, s.as(OWNER), { isOnline: () => true, log: () => {} })
    const rows = [
      {
        id: 'x',
        species: 'goat' as const,
        type: 'vaccine' as const,
        name: 'PPR',
        firstDueDays: 150,
        basis: 'birth' as const,
        repeatDays: 365,
      },
    ]
    await db1.farms.add({
      id: 'f',
      name: 'Farm',
      currency: 'INR',
      language: 'en',
      speciesWeights: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      healthSchedules: rows,
    })
    await p1.uploadFarm(OWNER.id)
    await p2.openFarm('f', 'owner', OWNER.id)
    expect((await db2.farms.get('f'))!.healthSchedules).toEqual(rows)

    // Phone 2 switches the farm to "no schedules"; phone 1 sees [] (not the defaults).
    await sleep(5)
    await db2.farms.update('f', { healthSchedules: [] })
    await sleep(5)
    await p2.sync('f')
    await p1.sync('f')
    expect((await db1.farms.get('f'))!.healthSchedules).toEqual([])

    // Phone 1 resets to the built-in defaults; phone 2 must fall back too (null on the server, absent locally).
    await sleep(5)
    await db1.farms.update('f', { healthSchedules: undefined })
    await sleep(5)
    await p1.sync('f')
    await p2.sync('f')
    expect(s.farms.get('f')!.tables.get('farms')!.get('f')!.health_schedules).toBeNull()
    expect('healthSchedules' in (await db2.farms.get('f'))!).toBe(false)
  })

  it('reports offline, privilege and generic errors in its status and runs one sync at a time', async () => {
    const s = server()
    const db1 = freshDb('s1')
    let online = false
    const engine = new SyncEngine(db1, s.as(OWNER), { isOnline: () => online, log: () => {} })
    await db1.farms.add({
      id: 'f',
      name: 'Farm',
      currency: 'INR',
      language: 'en',
      speciesWeights: {},
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await engine.link('f', 'owner', OWNER.id)
    await expect(engine.sync('f')).rejects.toBeInstanceOf(SyncError)
    expect(engine.status.state).toBe('offline')

    online = true
    // Not a member yet (link without create_farm): the server raises insufficient_privilege.
    await expect(engine.sync('f')).rejects.toMatchObject({ kind: 'privilege' })
    expect(engine.status.state).toBe('privilege')

    const broken = new SyncEngine(
      db1,
      {
        rpc: async () => {
          throw new Error('boom')
        },
      },
      { isOnline: () => true, log: () => {} },
    )
    await expect(broken.sync('f')).rejects.toMatchObject({ kind: 'error', message: 'boom' })
    expect(broken.status.state).toBe('error')

    await s.as(OWNER).rpc(RPC.createFarm, { p_farm: { id: 'f', name: 'Farm' } })
    const a = engine.sync('f'),
      b = engine.sync('f')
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
      await s.as(OWNER).rpc(RPC.pushChanges, {
        p_farm_id: 'f',
        p_changes: { pens: [{ id: 'pen', client_updated_at: correctNow, name: 'newer edit, correct clock' }] },
      })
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
          if (name === RPC.pullChanges && !typed) {
            typed = true
            await sleep(5)
            await db1.pens.update('pen', { name: 'typed during sync' })
          }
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

  it('a product repriced after its batches still reaches the server before them, whatever the chunk (item 22)', async () => {
    const s = server()
    const db1 = freshDb('reprice')
    const p1 = new SyncEngine(db1, s.as(OWNER), { ...quiet, pushChunkRows: 3 })
    await db1.farms.add(farmRow)
    await db1.products.add({ id: 'paneer', farmId: 'f', name: 'Paneer', unit: 'kg', rawType: 'milk' })
    const logs = ['b1', 'b2', 'b3']
    for (const id of logs) {
      await sleep(3)
      await db1.productLogs.add({
        id,
        farmId: 'f',
        date: '2026-12-10',
        productId: 'paneer',
        type: 'made',
        qty: 5,
        inputs: [{ id: 'i1', kind: 'bought', qty: 10, unit: 'litre' }],
        inputCosts: { i1: 42000 },
      })
    }
    await sleep(3)
    await db1.products.update('paneer', { salePrice: 40000 })

    const r = await p1.uploadFarm(OWNER.id)
    // create_farm made the farm row, so only its own older copy may be refused.
    expect(r.rejected.filter((x) => x.table !== 'farms')).toEqual([])
    await p1.sync('f')
    for (const id of logs) expect((await db1.productLogs.get(id))!.deletedAt, id).toBeUndefined()
    const cloud = s.farms.get('f')!.tables
    expect([...cloud.get('product_logs')!.keys()].sort()).toEqual(logs)
    expect(cloud.get('products')!.get('paneer')!.sale_price).toBe(40000)
    expect(await p1.countPending('f')).toBe(0)
    // Sent ahead, the product is not sent again in the chunk its own stamp falls in.
    const sent = s.calls
      .filter((c) => c.name === RPC.pushChanges)
      .flatMap((c) => ((c.args.p_changes as PushChanges).products ?? []).map((p) => p.id))
    expect(sent).toEqual(['paneer'])
  })

  it.each([2, 500])(
    'every kind of log waits for the pen, animal, batch and feed item it names (chunks of %i)',
    async (pushChunkRows) => {
      const s = server()
      const db1 = freshDb('parents')
      const p1 = new SyncEngine(db1, s.as(OWNER), { ...quiet, pushChunkRows })
      const at = { farmId: 'f', date: '2026-09-10' }
      await db1.farms.add(farmRow)
      await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
      await db1.feedItems.add({ id: 'corn', farmId: 'f', name: 'Corn', unit: 'kg' })
      await db1.animals.add({
        id: 'goat',
        farmId: 'f',
        tagNo: 'G-1',
        species: 'goat',
        sex: 'female',
        entryDate: '2026-08-01',
        entryType: 'purchased',
        purchasePrice: 0,
        status: 'active',
      })
      await db1.batches.add({
        id: 'lot',
        farmId: 'f',
        name: 'Lot',
        species: 'chicken',
        entryDate: '2026-08-01',
        initialCount: 100,
        purchasePrice: 0,
        status: 'active',
      })
      await sleep(3)
      const goat = { targetType: 'animal' as const, targetId: 'goat' }
      await db1.feedLogs.add({ ...at, ...goat, id: 'fl', session: 'morning', feedItemId: 'corn', qty: 2 })
      await sleep(3)
      await db1.weightLogs.add({ ...at, ...goat, id: 'wl', weightKg: 20, method: 'scale' })
      await sleep(3)
      await db1.penMoves.add({ ...at, ...goat, id: 'pm', penId: 'pen' })
      await sleep(3)
      await db1.batchEvents.add({ ...at, id: 'be', batchId: 'lot', type: 'died', count: 1 })
      await sleep(3)
      // All four are edited after the logs that name them.
      await db1.pens.update('pen', { name: 'Shed A' })
      await db1.feedItems.update('corn', { name: 'Maize' })
      await db1.animals.update('goat', { notes: 'limps' })
      await db1.batches.update('lot', { notes: 'loud' })

      const r = await p1.uploadFarm(OWNER.id)
      expect(r.rejected.filter((x) => x.table !== 'farms')).toEqual([])
      for (const t of ['feed_logs', 'weight_logs', 'pen_moves', 'batch_events'] as const)
        expect(s.farms.get('f')!.tables.get(t)!.size, t).toBe(1)
    },
  )

  it('a log written before its product was deleted still lands, and the delete after it', async () => {
    const s = server()
    const db1 = freshDb('then-deleted')
    const p1 = new SyncEngine(db1, s.as(OWNER), { ...quiet, pushChunkRows: 1 })
    await db1.farms.add(farmRow)
    await db1.products.add({ id: 'ghee', farmId: 'f', name: 'Ghee', unit: 'kg', rawType: 'milk' })
    await p1.uploadFarm(OWNER.id)
    await sleep(5)
    await db1.productLogs.add({ id: 'last', farmId: 'f', date: '2026-12-10', productId: 'ghee', type: 'sold', qty: 1 })
    await sleep(3)
    await db1.products.update('ghee', { deletedAt: new Date().toISOString() })
    expect((await p1.sync('f')).rejected).toEqual([])
    const cloud = s.farms.get('f')!.tables
    expect(cloud.get('product_logs')!.has('last')).toBe(true)
    expect(cloud.get('products')!.get('ghee')!.deleted_at).toBeTruthy()
  })

  it('a product sent ahead by a run that died is not sent, or reported as refused, by the next', async () => {
    const s = server()
    const db1 = freshDb('ahead-died')
    const base = s.as(OWNER)
    let drop = true
    const api: SyncApi = {
      rpc: async (name, args) => {
        if (drop && name === RPC.pushChanges && (args!.p_changes as PushChanges).product_logs) {
          drop = false
          throw new Error('network dropped')
        }
        return base.rpc(name, args)
      },
    }
    const p1 = new SyncEngine(db1, api, { ...quiet, pushChunkRows: 1 })
    await db1.farms.add(farmRow)
    await sleep(3)
    await db1.productLogs.add({ id: 'b1', farmId: 'f', date: '2026-12-10', productId: 'curd', type: 'sold', qty: 1 })
    await sleep(3)
    await db1.products.add({ id: 'curd', farmId: 'f', name: 'Curd', unit: 'kg', rawType: 'milk' })
    await expect(p1.uploadFarm(OWNER.id)).rejects.toMatchObject({ message: 'network dropped' })
    const r = await p1.sync('f')
    expect(r.rejected.filter((x) => x.table !== 'farms')).toEqual([])
    expect(s.farms.get('f')!.tables.get('product_logs')!.has('b1')).toBe(true)
    expect(await p1.countPending('f')).toBe(0)
  })

  it('a long-offline phone pushes in chunks, resumes after a failed chunk, and sends every row exactly once', async () => {
    const s = server()
    const db1 = freshDb('chunks')
    const base = s.as(OWNER)
    let pushes = 0
    let dropOnce = true
    const api: SyncApi = {
      rpc: async (name, args) => {
        if (name === RPC.pushChanges) {
          pushes++
          if (pushes === 3 && dropOnce) {
            dropOnce = false
            throw new Error('network dropped')
          }
        }
        return base.rpc(name, args)
      },
    }
    const p1 = new SyncEngine(db1, api, { ...quiet, pushChunkRows: 4 })
    await db1.farms.add(farmRow)
    await p1.uploadFarm(OWNER.id)
    expect(pushes).toBe(1)
    await sleep(5)
    for (let i = 0; i < 10; i++) {
      await db1.pens.add({ id: `pen-${i}`, farmId: 'f', name: `Pen ${i}` })
      await sleep(3)
    }
    expect(await p1.countPending('f')).toBe(10)
    // The owner's other phone lands a pen-0 first; this phone's older pen-0 will be refused as stale.
    await base.rpc(RPC.pushChanges, {
      p_farm_id: 'f',
      p_changes: {
        pens: [{ id: 'pen-0', client_updated_at: new Date().toISOString(), name: 'pen 0 from the other phone' }],
      },
    })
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

  it("an owner's photo reaches the worker, a cleared one leaves, and a pulled row never wipes the local copy", async () => {
    const s = server()
    const store = new Map<string, Blob>()
    const photos: PhotoStore = {
      put: async (p, b) => void store.set(p, b),
      get: async (p) => store.get(p) ?? null,
      remove: async (p) => void store.delete(p),
    }
    const ownerDb = freshDb('photo-owner'),
      workerDb = freshDb('photo-worker')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), { ...quiet, photos })
    const worker = new SyncEngine(workerDb, s.as(WORKER), { ...quiet, photos })
    const jpeg = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' })
    await ownerDb.farms.add(farmRow)
    await ownerDb.animals.add({
      id: 'g',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-09-01',
      entryType: 'purchased',
      purchasePrice: 1000,
      status: 'active',
      photo: jpeg,
      photoAt: '2026-09-01T10:00:00.000Z',
      photoPending: true,
    })
    const up = await owner.uploadFarm(OWNER.id)
    expect(up.photos).toBe(1)
    expect(store.has('f/g')).toBe(true)
    const mine = (await ownerDb.animals.get('g'))!
    expect(mine.photo).toBeInstanceOf(Blob) // the pull of its own row did not wipe it
    expect(mine.photoSynced).toBe('2026-09-01T10:00:00.000Z')
    expect(mine.photoPending).toBe(false)
    expect(s.farms.get('f')!.tables.get('animals')!.get('g')).not.toHaveProperty('photo_synced')

    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email })
    await worker.api.rpc(RPC.acceptInvites, {})
    const first = await worker.openFarm('f', 'worker', WORKER.id)
    expect(first.photos).toBe(1)
    const theirs = (await workerDb.animals.get('g'))!
    expect(new Uint8Array(await theirs.photo!.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]))
    expect(theirs.photoSynced).toBe('2026-09-01T10:00:00.000Z')
    expect(await worker.countPending('f')).toBe(0) // fetching a photo is not a change to push

    // The owner clears it: the object goes, and the worker's copy goes on the next pull.
    await sleep(5)
    await ownerDb.animals.update('g', { photo: undefined, photoAt: '2026-09-02T10:00:00.000Z', photoPending: true })
    const cleared = await owner.sync('f')
    expect(cleared.photos).toBe(1)
    expect(store.has('f/g')).toBe(false)
    const after = await worker.sync('f')
    expect(after.photos).toBe(1)
    expect((await workerDb.animals.get('g'))!.photo).toBeUndefined()
    expect((await workerDb.animals.get('g'))!.photoSynced).toBe('2026-09-02T10:00:00.000Z')
    // Without a store, nothing moves and nothing fails.
    const plain = new SyncEngine(freshDb('photo-none'), s.as(WORKER), quiet)
    expect((await plain.openFarm('f', 'worker', WORKER.id)).photos).toBe(0)
  })

  it('a rejection carried by a failed run survives a restart of the app in between', async () => {
    const s = server()
    const db1 = freshDb('carried')
    const base = s.as(OWNER)
    let pushes = 0
    const api: SyncApi = {
      rpc: async (name, args) => {
        if (name === RPC.pushChanges && ++pushes === 3) throw new Error('network dropped')
        return base.rpc(name, args)
      },
    }
    const p1 = new SyncEngine(db1, api, { ...quiet, pushChunkRows: 4 })
    await db1.farms.add(farmRow)
    await p1.uploadFarm(OWNER.id)
    await sleep(5)
    for (let i = 0; i < 6; i++) {
      await db1.pens.add({ id: `pen-${i}`, farmId: 'f', name: `Pen ${i}` })
      await sleep(3)
    }
    await base.rpc(RPC.pushChanges, {
      p_farm_id: 'f',
      p_changes: { pens: [{ id: 'pen-0', client_updated_at: new Date().toISOString(), name: 'from the other phone' }] },
    })
    await sleep(5)
    await expect(p1.sync('f')).rejects.toMatchObject({ message: 'network dropped' })
    // The stale pen-0 of chunk 1 is on disk, not only in the engine that died with the run.
    expect((await db1.syncState.get('f'))!.carried).toEqual([{ table: 'pens', id: 'pen-0', reason: 'stale' }])
    expect(await db1.pens.get('pen-0')).toMatchObject({ name: 'Pen 0' })

    // The app restarts: a new engine, no memory of the last run.
    const p2 = new SyncEngine(db1, base, { ...quiet, pushChunkRows: 4 })
    const r = await p2.sync('f')
    expect(r.rejected).toEqual([{ table: 'pens', id: 'pen-0', reason: 'stale' }])
    expect(await db1.pens.get('pen-0')).toMatchObject({ name: 'from the other phone' })
    expect((await db1.syncState.get('f'))!.carried).toBeUndefined()
    expect(await p2.countPending('f')).toBe(0)
  })

  it('a large farm comes down in pages, every row once, and a worker leaving gives up the membership', async () => {
    const s = server()
    const ownerDb = freshDb('pages-owner')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), quiet)
    await ownerDb.farms.add(farmRow)
    for (let i = 0; i < 7; i++) await ownerDb.pens.add({ id: `pen-${i}`, farmId: 'f', name: `Pen ${i}` })
    for (let i = 0; i < 4; i++)
      await ownerDb.feedItems.add({ id: `feed-${i}`, farmId: 'f', name: `Feed ${i}`, unit: 'kg' })
    await owner.uploadFarm(OWNER.id)
    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email })
    const workerDb = freshDb('pages-worker')
    const worker = new SyncEngine(workerDb, s.as(WORKER), { ...quiet, pullPageRows: 3 })
    await worker.api.rpc(RPC.acceptInvites, {})
    const r = await worker.openFarm('f', 'worker', WORKER.id)
    expect(r.pulled).toBe(12) // the farm, seven pens, four feed items
    expect((await workerDb.pens.toArray()).map((p) => p.id).sort()).toEqual(
      Array.from({ length: 7 }, (_, i) => `pen-${i}`),
    )
    expect(await workerDb.feedItems.count()).toBe(4)
    const pulls = s.calls.filter((c) => c.name === RPC.pullChanges && c.user === WORKER.id)
    expect(pulls.length).toBe(3) // pens need three pages of three; feed items two; the farm one
    expect(pulls[0].args.p_cursor).toBeNull()
    expect(pulls[1].args.p_cursor).toMatchObject({ pens: { id: 'pen-2' }, feed_items: { id: 'feed-2' } })
    expect(pulls[2].args.p_cursor).toEqual({ pens: { updated_at: expect.any(String), id: 'pen-5' } })

    // Leaving: the worker is no longer a member on the server, and the phone is clear.
    await worker.leaveFarm()
    expect(s.farms.get('f')!.members.has(WORKER.id)).toBe(false)
    expect(await workerDb.pens.count()).toBe(0)
    expect(await workerDb.syncState.count()).toBe(0)
    // The owner signing out of a phone keeps the farm: leaveFarm never asks the server for an owner.
    await owner.leaveFarm()
    expect(s.farms.get('f')!.members.get(OWNER.id)).toBe('owner')
  })

  it('a worker whose membership is removed: the push is refused, nothing on the phone is wiped or lost, and a re-invite pushes the held rows', async () => {
    const s = server()
    const ownerDb = freshDb('rm-owner'),
      workerDb = freshDb('rm-worker')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), quiet)
    const worker = new SyncEngine(workerDb, s.as(WORKER), quiet)
    await ownerDb.farms.add(farmRow)
    await ownerDb.animals.add({
      id: 'a',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 85000,
      status: 'active',
    })
    await ownerDb.feedItems.add({ id: 'feed', farmId: 'f', name: 'Corn', unit: 'kg' })
    await owner.uploadFarm(OWNER.id)
    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email, p_role: 'worker' })
    await worker.api.rpc(RPC.acceptInvites)
    await worker.openFarm('f', 'worker', WORKER.id)
    await sleep(5)
    await workerDb.feedLogs.add({
      id: 'fl',
      farmId: 'f',
      date: '2026-09-15',
      session: 'morning',
      feedItemId: 'feed',
      qty: 2,
      targetType: 'animal',
      targetId: 'a',
    })

    await owner.api.rpc(RPC.removeMember, { p_farm_id: 'f', p_user_id: WORKER.id })
    await expect(worker.sync('f')).rejects.toMatchObject({ kind: 'privilege' })
    expect(worker.status.state).toBe('privilege')
    // The phone keeps the farm (non-money rows) and the unsent log; nothing wipes it (design note: the scheduler keeps retrying).
    expect(await workerDb.farms.count()).toBe(1)
    expect(await workerDb.animals.get('a')).toMatchObject({ tagNo: 'G-1' })
    expect(await workerDb.feedLogs.get('fl')).toMatchObject({ qty: 2 })
    expect(await worker.countPending('f')).toBe(1)
    expect((await workerDb.syncState.get('f'))!.userId).toBe(WORKER.id)

    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email, p_role: 'worker' })
    expect(await worker.api.rpc<number>(RPC.acceptInvites)).toBe(1)
    const r = await worker.sync('f')
    expect(r).toMatchObject({ pushed: 1, rejected: [] })
    await owner.sync('f')
    expect(await ownerDb.feedLogs.get('fl')).toMatchObject({ qty: 2, createdBy: WORKER.id })
  })

  it('sign-out keeps the farm on the phone; another account on the same phone can read it (money included) but cannot link, upload or delete it', async () => {
    const s = server()
    const db1 = freshDb('other-user')
    const mine = new SyncEngine(db1, s.as(OWNER), quiet)
    await db1.farms.add(farmRow)
    await db1.animals.add({
      id: 'a',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 85000,
      status: 'active',
    })
    await mine.uploadFarm(OWNER.id)

    // Sign-out changes nothing locally; WORKER here is simply another account, not a member of the farm.
    const other = new SyncEngine(db1, s.as(WORKER), quiet)
    expect(await db1.animals.get('a')).toMatchObject({ purchasePrice: 85000 })
    expect(roleFromState(await db1.syncState.toArray(), 'f')).toBe('owner') // the cached role applies to whoever is signed in
    expect((await db1.syncState.get('f'))!.userId).toBe(OWNER.id) // so useLinkedFarm() shows the farm as not linked for them
    await expect(other.uploadFarm(WORKER.id)).rejects.toThrow(/already exists/)
    await expect(other.sync('f')).rejects.toMatchObject({ kind: 'privilege' })
    await expect(other.deleteFarm('f')).rejects.toThrow(/insufficient_privilege/)
    expect(await db1.animals.count()).toBe(1)
    expect(await db1.syncState.count()).toBe(1)
  })

  it("references broken by a delete elsewhere: the server refuses the worker's logs, the phone drops them, and an edit still lands", async () => {
    const s = server()
    const ownerDb = freshDb('dangle-owner'),
      workerDb = freshDb('dangle-worker')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), quiet)
    const worker = new SyncEngine(workerDb, s.as(WORKER), quiet)
    await ownerDb.farms.add({ ...farmRow, speciesWeights: { goat: 1 } })
    await ownerDb.pens.add({ id: 'pen-a', farmId: 'f', name: 'A' })
    await ownerDb.pens.add({ id: 'pen-b', farmId: 'f', name: 'B' })
    await ownerDb.animals.add({
      id: 'goat',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 85000,
      penId: 'pen-a',
      status: 'active',
    })
    await ownerDb.animals.add({
      id: 'goat2',
      farmId: 'f',
      tagNo: 'G-2',
      species: 'goat',
      sex: 'male',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 60000,
      penId: 'pen-a',
      status: 'active',
    })
    await ownerDb.feedItems.add({ id: 'corn', farmId: 'f', name: 'Corn', unit: 'kg' })
    await ownerDb.feedItems.add({
      id: 'ration',
      farmId: 'f',
      name: 'Sprouted corn',
      unit: 'bucket',
      kind: 'ration',
      recipe: [{ feedItemId: 'corn', dryKg: 10 }],
      yieldWetKg: 27,
      unitWetKg: 3,
    })
    await ownerDb.feedPurchases.add({
      id: 'fp',
      farmId: 'f',
      feedItemId: 'corn',
      date: '2026-08-02',
      qty: 100,
      totalCost: 300000,
    })
    await owner.uploadFarm(OWNER.id)
    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email, p_role: 'worker' })
    await worker.api.rpc(RPC.acceptInvites)
    await worker.openFarm('f', 'worker', WORKER.id)
    // One log of the worker's against pen B lands while the pen is still there, for the edit below.
    await workerDb.feedLogs.add({
      id: 'fl-old',
      farmId: 'f',
      date: '2026-09-10',
      session: 'morning',
      feedItemId: 'corn',
      qty: 2,
      targetType: 'pen',
      targetId: 'pen-b',
    })
    await worker.sync('f')

    // The owner deletes the ration, pen B and goat 2 (the pen while empty; the others have no UI delete today).
    await sleep(5)
    const gone = new Date().toISOString()
    await ownerDb.feedItems.update('ration', { deletedAt: gone })
    await ownerDb.pens.update('pen-b', { deletedAt: gone })
    await ownerDb.animals.update('goat2', { deletedAt: gone })
    await owner.sync('f')

    // The worker, offline with the old rows, logs against all three and moves goat 1 into pen B.
    await sleep(5)
    await workerDb.feedLogs.add({
      id: 'fl-ration',
      farmId: 'f',
      date: '2026-09-15',
      session: 'morning',
      feedItemId: 'ration',
      qty: 2,
      targetType: 'animal',
      targetId: 'goat',
    })
    await workerDb.feedLogs.add({
      id: 'fl-goat2',
      farmId: 'f',
      date: '2026-09-15',
      session: 'noon',
      feedItemId: 'corn',
      qty: 1,
      targetType: 'animal',
      targetId: 'goat2',
    })
    await workerDb.feedLogs.add({
      id: 'fl-pen-b',
      farmId: 'f',
      date: '2026-09-15',
      session: 'evening',
      feedItemId: 'corn',
      qty: 3,
      targetType: 'pen',
      targetId: 'pen-b',
    })
    await workerDb.weightLogs.add({
      id: 'wl-goat2',
      farmId: 'f',
      date: '2026-09-15',
      targetType: 'animal',
      targetId: 'goat2',
      weightKg: 20,
      method: 'scale',
    })
    await workerDb.penMoves.add({
      id: 'pm',
      farmId: 'f',
      targetType: 'animal',
      targetId: 'goat',
      date: '2026-09-15',
      fromPenId: 'pen-a',
      penId: 'pen-b',
    })
    await workerDb.animals.update('goat', { penId: 'pen-b' }) // what savePenMove also does; not pushed by a worker
    // And the log that was on the server before the pen went: the worker corrects it.
    await workerDb.feedLogs.update('fl-old', { qty: 3 })
    const w = await worker.sync('f')
    // The server checks what a new log points at (migration 0016): every row against the
    // deleted ration, goat or pen is refused and named; the edit of fl-old is not a new row and lands.
    expect(w.rejected.map((r) => [r.id, r.reason]).sort()).toEqual(
      [
        ['fl-goat2', 'missing reference: animals/goat2'],
        ['fl-pen-b', 'missing reference: pens/pen-b'],
        ['fl-ration', 'missing reference: feed_items/ration'],
        ['pm', 'missing reference: pens/pen-b'],
        ['wl-goat2', 'missing reference: animals/goat2'],
      ].sort(),
    )
    expect(w.pushed).toBe(1)
    expect((await workerDb.feedItems.get('ration'))!.deletedAt).toBeTruthy() // the deletes arrive with the same run
    // The refused rows are dropped on the worker's phone: soft-deleted, no longer pending, never shown against "?".
    for (const id of ['fl-ration', 'fl-goat2', 'fl-pen-b'])
      expect((await workerDb.feedLogs.get(id))!.deletedAt).toBeTruthy()
    expect((await workerDb.weightLogs.get('wl-goat2'))!.deletedAt).toBeTruthy()
    expect((await workerDb.penMoves.get('pm'))!.deletedAt).toBeTruthy()
    expect(await worker.countPending('f')).toBe(0)
    expect(worker.status.rejected).toHaveLength(5)

    await owner.sync('f')
    const snap = await snapshotOf(ownerDb, '2026-09-16')
    // The owner never sees a row about something the farm no longer has; the edited old log is there.
    expect(snap.feedLogs.map((l) => l.id)).toEqual(['fl-old'])
    expect(snap.feedLogs[0].qty).toBe(3)
    expect(snap.weightLogs).toEqual([])
    expect(snap.penMoves).toEqual([])
    expect(snap.feedItems.map((f) => f.id)).toEqual(['corn'])
    // And nothing dangles in the calculations: goat 1 is still in pen A, fed nothing but the old log.
    const summary = computeFarm(snap)
    expect(summary).toBeTruthy()
    const goat = allTargets(snap).find((t) => t.row.id === 'goat')!
    expect(penOn(snap, goat, '2026-09-16')).toBe('pen-a')
    expect(feedStocks(snap).find((st) => st.item.id === 'corn')!.usedQty).toBe(3)
    expect(feedUsage(snap, '2026-09-01', '2026-09-30').map((r) => r.itemId)).toEqual(['corn'])
    expect(
      entriesOn(snap, '2026-09-15')
        .map((e) => e.kind)
        .sort(),
    ).toEqual([])
    expect(feedCoster(snap)(snap.feedLogs[0])).toBe(9000) // 3 kg at ₹30
  })

  it("the owner's note written before the upload is still on the phone after it, and reaches the worker", async () => {
    const s = server()
    const ownerDb = freshDb('note-owner'),
      workerDb = freshDb('note-worker')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), quiet)
    const worker = new SyncEngine(workerDb, s.as(WORKER), quiet)
    await ownerDb.farms.add({ ...farmRow, note: 'Vet comes Thursday' })
    await owner.uploadFarm(OWNER.id)
    expect((await ownerDb.farms.get('f'))!.note).toBe('Vet comes Thursday')
    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email, p_role: 'worker' })
    await worker.api.rpc(RPC.acceptInvites)
    await worker.openFarm('f', 'worker', WORKER.id)
    expect((await workerDb.farms.get('f'))!.note).toBe('Vet comes Thursday')
  })

  it('products: the worker gets the batch without its cost, their own batch reaches the owner, and a log of a deleted product is refused (item 22)', async () => {
    const s = server()
    const ownerDb = freshDb('products-owner'),
      workerDb = freshDb('products-worker')
    const owner = new SyncEngine(ownerDb, s.as(OWNER), quiet)
    const worker = new SyncEngine(workerDb, s.as(WORKER), quiet)
    await ownerDb.farms.add({ ...farmRow, makesProducts: true })
    for (const [id, name] of [
      ['paneer', 'Paneer'],
      ['ghee', 'Ghee'],
    ])
      await ownerDb.products.add({
        id,
        farmId: 'f',
        name,
        unit: 'kg',
        rawType: 'milk',
        salePrice: 38000,
        rawPrice: 4500,
      })
    const batch = {
      farmId: 'f',
      date: '2026-12-10',
      productId: 'paneer',
      type: 'made' as const,
      qty: 7.5,
      inputs: [{ id: 'i1', kind: 'bought' as const, qty: 10, unit: 'litre' }],
    }
    await ownerDb.productLogs.add({ ...batch, id: 'made', inputCosts: { i1: 42000 } })
    await owner.uploadFarm(OWNER.id)
    expect((await ownerDb.farms.get('f'))!.makesProducts).toBe(true) // the first sync does not switch it off again
    await owner.api.rpc(RPC.inviteMember, { p_farm_id: 'f', p_email: WORKER.email, p_role: 'worker' })
    await worker.api.rpc(RPC.acceptInvites)
    await worker.openFarm('f', 'worker', WORKER.id)

    expect((await workerDb.farms.get('f'))!.makesProducts).toBe(true)
    expect((await workerDb.products.toArray()).map((p) => p.id).sort()).toEqual(['ghee', 'paneer'])
    expect((await workerDb.productLogs.get('made'))!.inputs).toEqual(batch.inputs)
    await assertNoMoney(workerDb)

    await sleep(5)
    await ownerDb.products.update('ghee', { deletedAt: new Date().toISOString() })
    await owner.sync('f')
    await workerDb.productLogs.add({ ...batch, id: 'w-made' })
    await workerDb.productLogs.add({ ...batch, id: 'w-ghee', productId: 'ghee' })
    const w = await worker.sync('f')
    expect(w.rejected.map((r) => [r.id, r.reason])).toEqual([['w-ghee', 'missing reference: products/ghee']])
    expect((await workerDb.productLogs.get('w-ghee'))!.deletedAt).toBeTruthy()

    await owner.sync('f')
    expect(await ownerDb.productLogs.get('w-made')).toMatchObject({ qty: 7.5, createdBy: WORKER.id })
    expect((await ownerDb.productLogs.get('made'))!.inputCosts).toEqual({ i1: 42000 })
    expect(await ownerDb.productLogs.get('w-ghee')).toBeUndefined()
  })

  it('a pulled row that fails the row schema is skipped and counted; the good rows land and the run completes (item 11)', async () => {
    const s = server()
    const db1 = freshDb('v1'),
      db2 = freshDb('v2')
    await db1.farms.add(farmRow)
    await db1.pens.add({ id: 'pen-a', farmId: 'f', name: 'A' })
    await db1.pens.add({ id: 'pen-b', farmId: 'f', name: 'B' })
    await db1.animals.add({
      id: 'goat',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-09-01',
      entryType: 'purchased',
      purchasePrice: 1000,
      status: 'active',
    })
    await new SyncEngine(db1, s.as(OWNER), quiet).uploadFarm(OWNER.id)

    // The server (or a newer app version) hands phone 2 one row it cannot store: a pen whose name is not text and an animal with a malformed date.
    let corrupt = true
    const real = s.as(OWNER)
    const api: SyncApi = {
      async rpc<T>(name: string, args?: Record<string, unknown>): Promise<T> {
        const r = await real.rpc<T>(name, args)
        if (corrupt && name === RPC.pullChanges) {
          const tables = (r as { tables: Record<string, Record<string, unknown>[]> }).tables
          for (const p of tables.pens) if (p.id === 'pen-b') p.name = 42
          for (const a of tables.animals) a.entry_date = '01/09/2026'
        }
        return r
      },
    }
    const logged: string[] = []
    const p2 = new SyncEngine(db2, api, { isOnline: () => true, log: (m) => logged.push(m) })
    const r = await p2.openFarm('f', 'owner', OWNER.id)
    expect(r.skipped).toBe(2)
    expect(r.pulled).toBe(2) // the farm and pen-a
    expect(await db2.pens.get('pen-a')).toMatchObject({ name: 'A' })
    expect(await db2.pens.get('pen-b')).toBeUndefined()
    expect(await db2.animals.get('goat')).toBeUndefined()
    expect(p2.status.state).toBe('ok')
    const state = (await db2.syncState.get('f'))!
    expect(state.lastSkipped).toEqual([
      { table: 'pens', id: 'pen-b', path: 'name', reason: expect.any(String) },
      { table: 'animals', id: 'goat', path: 'entryDate', reason: expect.any(String) },
    ])
    expect(logged.some((m) => m.includes('2 pulled row(s)'))).toBe(true)

    // Once the server sends the rows well-formed they land, and the record of skipped rows clears.
    corrupt = false
    await sleep(3)
    await db1.pens.update('pen-b', { name: 'B again' })
    await db1.animals.update('goat', { notes: 'fixed' })
    await sleep(3)
    await new SyncEngine(db1, s.as(OWNER), quiet).sync('f')
    const again = await p2.sync('f')
    expect(again.skipped).toBe(0)
    expect(await db2.pens.get('pen-b')).toMatchObject({ name: 'B again' })
    expect(await db2.animals.get('goat')).toMatchObject({ entryDate: '2026-09-01', notes: 'fixed' })
    expect((await db2.syncState.get('f'))!.lastSkipped).toBeUndefined()
  })

  it('deleteFarm removes the farm on the server and wipes the phone', async () => {
    const s = server()
    const db1 = freshDb('x1')
    const p1 = new SyncEngine(db1, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db1.farms.add({
      id: 'f',
      name: 'Farm',
      currency: 'INR',
      language: 'en',
      speciesWeights: {},
      createdAt: '2026-01-01T00:00:00.000Z',
    })
    await db1.pens.add({ id: 'pen', farmId: 'f', name: 'A' })
    await p1.uploadFarm(OWNER.id)
    await p1.deleteFarm('f')
    expect(s.farms.has('f')).toBe(false)
    expect(await db1.farms.count()).toBe(0)
    expect(await db1.pens.count()).toBe(0)
    expect(await db1.syncState.count()).toBe(0)
  })
})
