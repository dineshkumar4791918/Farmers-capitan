// The "done line" of backlog item 4 as one scenario, run by engine.test.ts against the
// in-memory server (fakeServer.ts) and by e2e.test.ts against the real SQL in PGlite:
// an owner phone and a worker phone log feed on the same farm while offline, then sync,
// and both end up with both entries; the worker's phone never holds a price.

import { expect } from 'vitest'
import { FarmDB, LOCAL_MONEY_FIELDS, TABLE_NAMES } from '../db/db'
import { DEFAULT_SPECIES_WEIGHTS } from '../db/types'
import { canDeleteLog, canEditLog, deleteLog, findDuplicateFeed, saveFeedLog } from '../db/logs'
import { MONEY_COLUMNS, RPC, WORKER_HIDDEN_TABLES, type FarmMembership } from './contract'
import { SyncEngine, type SyncApi } from './engine'

export interface User {
  id: string
  email: string
}
export const OWNER: User = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@x.test' }
export const WORKER: User = { id: '22222222-2222-4222-8222-222222222222', email: 'worker@x.test' }

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
let n = 0
export const freshDb = (tag: string) => new FarmDB(`test-${tag}-${Date.now()}-${++n}`)

/** Every key at any depth of a JSON value. */
export function allKeys(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => allKeys(x, out))
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) {
      out.add(k)
      allKeys(x, out)
    }
  return out
}
export const ALL_MONEY_KEYS = new Set(Object.values(MONEY_COLUMNS).flat())

/** Scans every row of every table: no money field may be present with a non-null value, and no hidden table may have rows. */
export async function assertNoMoney(db: FarmDB): Promise<void> {
  for (const t of TABLE_NAMES) {
    const rows = (await db.table(t).toArray()) as Record<string, unknown>[]
    if (t === 'feedPurchases' || t === 'expenses') {
      expect(rows, t).toEqual([])
      continue
    }
    for (const row of rows) {
      for (const k of LOCAL_MONEY_FIELDS[t] ?? []) expect(row[k], `${t}.${k} on ${row.id}`).toBeUndefined()
    }
  }
}

/**
 * Runs the whole story. `apiFor` returns a SyncApi authenticated as the user.
 * Returns the two databases and engines for extra assertions.
 */
export async function runDoneLine(apiFor: (u: User) => SyncApi) {
  const ownerDb = freshDb('owner')
  const workerDb = freshDb('worker')
  const owner = new SyncEngine(ownerDb, apiFor(OWNER), { isOnline: () => true, log: () => {} })
  const worker = new SyncEngine(workerDb, apiFor(WORKER), { isOnline: () => true, log: () => {} })

  // 1. The owner's single-phone farm, as before sync existed.
  const FARM = 'farm-1',
    PEN = 'pen-1',
    ANIMAL = 'animal-1',
    FEED = 'feed-1'
  await ownerDb.farms.add({
    id: FARM,
    name: 'Hill farm',
    currency: 'INR',
    language: 'ta',
    speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
    createdAt: '2026-01-01T00:00:00.000Z',
    marketRates: { goat: { perKgLive: 45000, enteredOn: '2026-09-01' } },
  })
  await ownerDb.pens.add({ id: PEN, farmId: FARM, name: 'Front pen' })
  await ownerDb.animals.add({
    id: ANIMAL,
    farmId: FARM,
    tagNo: 'G-1',
    species: 'goat',
    sex: 'female',
    entryDate: '2026-08-01',
    entryType: 'purchased',
    purchasePrice: 850000,
    source: 'Ooty market',
    penId: PEN,
    status: 'active',
  })
  await ownerDb.feedItems.add({ id: FEED, farmId: FARM, name: 'Groundnut cake', unit: 'kg' })
  await ownerDb.feedPurchases.add({
    id: 'fp-1',
    farmId: FARM,
    feedItemId: FEED,
    date: '2026-08-02',
    qty: 50,
    totalCost: 200000,
  })
  await ownerDb.expenses.add({
    id: 'exp-1',
    farmId: FARM,
    targetType: 'farm',
    category: 'labour',
    amount: 500000,
    periodStart: '2026-08-01',
    periodEnd: '2026-08-31',
  })
  await ownerDb.healthLogs.add({
    id: 'hl-1',
    farmId: FARM,
    date: '2026-08-05',
    targetType: 'animal',
    targetId: ANIMAL,
    type: 'deworm',
    name: 'Albendazole',
    cost: 4000,
  })
  await ownerDb.weightLogs.add({
    id: 'wl-1',
    farmId: FARM,
    date: '2026-08-05',
    targetType: 'animal',
    targetId: ANIMAL,
    weightKg: 18.5,
    method: 'scale',
  })
  expect((await ownerDb.animals.get(ANIMAL))!.updatedAt).toBeDefined() // the hook stamped it
  expect(ownerDb.dirty).toBe(true)

  // 2. Upload: create_farm + a full push, then a pull that normalises the local stamps.
  const up = await owner.uploadFarm(OWNER.id)
  expect(up.rejected.filter((r) => r.table !== 'farms')).toEqual([]) // the farms row itself is 'stale' after create_farm; that is fine
  expect(up.pushed).toBeGreaterThanOrEqual(7)
  expect(await ownerDb.syncState.get(FARM)).toMatchObject({ role: 'owner', userId: OWNER.id })
  expect(ownerDb.role).toBe('owner')
  expect(owner.status.state).toBe('ok')
  // Nothing is pending after the upload.
  await sleep(5)
  const idle = await owner.sync(FARM)
  expect(idle.pushed).toBe(0)
  expect(idle.rejected).toEqual([])
  expect(await ownerDb.animals.get(ANIMAL)).toMatchObject({
    purchasePrice: 850000,
    source: 'Ooty market',
    createdBy: OWNER.id,
  })

  // 3. Owner invites the worker; the worker signs in, accepts, and opens the farm on their phone.
  await owner.api.rpc(RPC.inviteMember, { p_farm_id: FARM, p_email: WORKER.email, p_role: 'worker' })
  expect(await worker.api.rpc<number>(RPC.acceptInvites)).toBe(1)
  const farms = await worker.api.rpc<FarmMembership[]>(RPC.myFarms)
  expect(farms).toEqual([expect.objectContaining({ farm_id: FARM, name: 'Hill farm', role: 'worker' })])
  await worker.openFarm(FARM, 'worker', WORKER.id)
  expect(workerDb.role).toBe('worker')
  expect(await workerDb.farms.get(FARM)).toMatchObject({ name: 'Hill farm', language: 'ta' })
  expect((await workerDb.farms.get(FARM))!.marketRates).toBeUndefined()
  expect(await workerDb.animals.get(ANIMAL)).toMatchObject({ tagNo: 'G-1', penId: PEN })
  expect(await workerDb.healthLogs.get('hl-1')).toMatchObject({ name: 'Albendazole' })
  await assertNoMoney(workerDb)

  // 4. Both phones log feed while offline (no sync in between).
  await sleep(5)
  await ownerDb.feedLogs.add({
    id: 'fl-owner',
    farmId: FARM,
    date: '2026-09-15',
    session: 'morning',
    feedItemId: FEED,
    qty: 2,
    costAtLog: 8000,
    targetType: 'animal',
    targetId: ANIMAL,
  })
  // The worker's UI computes cost 0 with no purchase history; the hook drops it before it is stored.
  await workerDb.feedLogs.add({
    id: 'fl-worker',
    farmId: FARM,
    date: '2026-09-15',
    session: 'evening',
    feedItemId: FEED,
    qty: 2.5,
    costAtLog: 0,
    targetType: 'animal',
    targetId: ANIMAL,
  })
  await workerDb.healthLogs.add({
    id: 'hl-worker',
    farmId: FARM,
    date: '2026-09-15',
    targetType: 'animal',
    targetId: ANIMAL,
    type: 'vaccine',
    name: 'PPR',
    cost: 0,
  })
  await workerDb.weightLogs.add({
    id: 'wl-worker',
    farmId: FARM,
    date: '2026-09-15',
    targetType: 'animal',
    targetId: ANIMAL,
    weightKg: 19.2,
    method: 'estimate',
  })
  expect('costAtLog' in (await workerDb.feedLogs.get('fl-worker'))!).toBe(false)
  expect('cost' in (await workerDb.healthLogs.get('hl-worker'))!).toBe(false)
  expect(await ownerDb.feedLogs.get('fl-worker')).toBeUndefined()
  expect(await workerDb.feedLogs.get('fl-owner')).toBeUndefined()

  // 5. Reconnect: both sync. Order: worker pushes, owner pushes and pulls the worker's, worker pulls the owner's.
  await sleep(5)
  const w1 = await worker.sync(FARM)
  expect(w1.rejected).toEqual([])
  expect(w1.pushed).toBe(3)
  const o1 = await owner.sync(FARM)
  expect(o1.rejected).toEqual([])
  const w2 = await worker.sync(FARM)
  expect(w2.rejected).toEqual([])

  const ownerLogs = (await ownerDb.feedLogs.toArray()).map((l) => l.id).sort()
  const workerLogs = (await workerDb.feedLogs.toArray()).map((l) => l.id).sort()
  expect(ownerLogs).toEqual(['fl-owner', 'fl-worker'])
  expect(workerLogs).toEqual(['fl-owner', 'fl-worker'])
  expect(await ownerDb.feedLogs.get('fl-worker')).toMatchObject({ qty: 2.5, createdBy: WORKER.id })
  expect((await ownerDb.feedLogs.get('fl-worker'))!.costAtLog).toBeUndefined() // priced by the owner's summary from purchases
  expect(await ownerDb.feedLogs.get('fl-owner')).toMatchObject({ qty: 2, costAtLog: 8000 })
  expect(await workerDb.feedLogs.get('fl-owner')).toMatchObject({ qty: 2, createdBy: OWNER.id })
  expect(await ownerDb.healthLogs.get('hl-worker')).toMatchObject({ name: 'PPR', cost: 0 }) // the server default
  await assertNoMoney(workerDb)

  // 6. The worker's attempted price edit: a tampered client writes a cost locally; the engine
  //    sends money as null (the only value the server accepts) and the next pull reverts it.
  await sleep(5)
  workerDb.role = 'owner' // bypass the hook, as a tampered client would
  await workerDb.feedLogs.update('fl-worker', { costAtLog: 999, qty: 3 })
  workerDb.role = 'worker'
  expect((await workerDb.feedLogs.get('fl-worker'))!.costAtLog).toBe(999)
  const w3 = await worker.sync(FARM)
  expect(w3.rejected).toEqual([])
  expect(await workerDb.feedLogs.get('fl-worker')).toMatchObject({ qty: 3 })
  expect((await workerDb.feedLogs.get('fl-worker'))!.costAtLog).toBeUndefined()
  await assertNoMoney(workerDb)
  // A raw push with a money value is refused outright by the server.
  await expect(
    worker.api.rpc(RPC.pushChanges, {
      p_farm_id: FARM,
      p_changes: { feed_logs: [{ id: 'fl-worker', client_updated_at: new Date().toISOString(), cost_at_log: 100 }] },
    }),
  ).rejects.toThrow('insufficient_privilege')

  // 7. The worker edits the owner's feed log and deletes their own: both rejected per row and reverted.
  await sleep(5)
  await workerDb.feedLogs.update('fl-owner', { qty: 99 })
  await workerDb.feedLogs.update('fl-worker', { deletedAt: new Date().toISOString() })
  const w4 = await worker.sync(FARM)
  expect(w4.rejected.map((r) => [r.id, r.reason]).sort()).toEqual([
    ['fl-owner', 'not created by caller'],
    ['fl-worker', 'workers cannot delete'],
  ])
  expect(await workerDb.feedLogs.get('fl-owner')).toMatchObject({ qty: 2 })
  expect((await workerDb.feedLogs.get('fl-worker'))!.deletedAt).toBeUndefined()
  await sleep(5)
  const w5 = await worker.sync(FARM)
  expect(w5.pushed).toBe(0) // the reverted rows are no longer pending
  expect(w5.rejected).toEqual([])

  // 8. A soft delete by the owner reaches the worker.
  await sleep(5)
  await ownerDb.feedLogs.update('fl-owner', { deletedAt: new Date().toISOString() })
  const o2 = await owner.sync(FARM)
  expect(o2.rejected).toEqual([])
  await worker.sync(FARM)
  expect((await workerDb.feedLogs.get('fl-owner'))!.deletedAt).toBeTruthy()
  expect((await ownerDb.feedLogs.get('fl-owner'))!.deletedAt).toBeTruthy()

  // 9. The overlap window re-applies recent rows harmlessly: nothing changes, nothing is pending.
  const before = JSON.stringify(await dump(workerDb))
  await sleep(5)
  const w6 = await worker.sync(FARM)
  expect(w6.pushed).toBe(0)
  expect(w6.rejected).toEqual([])
  expect(w6.pulled).toBeGreaterThan(0) // the last minute of rows came again
  const after = await dump(workerDb)
  expect(JSON.stringify(stripStamps(after))).toBe(JSON.stringify(stripStamps(JSON.parse(before))))
  await assertNoMoney(workerDb)

  // 10. Owner-side sanity: money is intact and both feed logs are there.
  expect(await ownerDb.animals.get(ANIMAL)).toMatchObject({ purchasePrice: 850000, source: 'Ooty market' })
  expect(await ownerDb.expenses.get('exp-1')).toMatchObject({ amount: 500000 })
  expect((await ownerDb.farms.get(FARM))!.marketRates).toEqual({ goat: { perKgLive: 45000, enteredOn: '2026-09-01' } })

  return { ownerDb, workerDb, owner, worker, FARM, ANIMAL, FEED }
}

async function dump(db: FarmDB): Promise<Record<string, unknown[]>> {
  const out: Record<string, unknown[]> = {}
  for (const t of TABLE_NAMES)
    out[t] = (await db.table(t).toArray()).sort((a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id))
  return out
}

/** Rows without their local updatedAt (which moves to the run start on every re-apply). */
function stripStamps(d: Record<string, unknown[]>): Record<string, unknown[]> {
  return Object.fromEntries(
    Object.entries(d).map(([t, rows]) => [
      t,
      rows.map((r) => {
        const { updatedAt: _u, ...rest } = r as { updatedAt?: string }
        return rest
      }),
    ]),
  )
}

/**
 * For the API-level assertion: every pull the worker received and every push the engine sent
 * on their behalf (calls the server refused, like the deliberate raw push with a price in
 * step 6, have no result and are left out).
 */
export function workerTraffic(
  calls: { user: string; name: string; args: Record<string, unknown>; result?: unknown }[],
) {
  const ok = calls.filter((c) => c.user === WORKER.id && c.result !== undefined)
  const pulls = ok.filter((c) => c.name === RPC.pullChanges).map((c) => c.result)
  const pushes = ok
    .filter((c) => c.name === RPC.pushChanges)
    .map((c) => c.args.p_changes as Record<string, Record<string, unknown>[]>)
  return { pulls, pushes }
}

export function assertWorkerTrafficClean(pulls: unknown[], pushes: Record<string, Record<string, unknown>[]>[]): void {
  expect(pulls.length).toBeGreaterThan(0)
  for (const p of pulls) {
    const keys = allKeys(p)
    for (const k of ALL_MONEY_KEYS) expect([...keys], k).not.toContain(k)
    for (const t of WORKER_HIDDEN_TABLES)
      expect((p as { tables: Record<string, unknown> }).tables).not.toHaveProperty(t)
  }
  for (const push of pushes) {
    for (const [t, rows] of Object.entries(push)) {
      for (const r of rows)
        for (const c of MONEY_COLUMNS[t as keyof typeof MONEY_COLUMNS] ?? [])
          expect(r[c] ?? null, `${t}.${c}`).toBeNull()
    }
  }
}

/**
 * Backlog item 6's done line, on the same server: a worker logs qty 10 by mistake, corrects it
 * to 1 through the app's save path and syncs; the owner pulls and sees qty 1 attributed to the
 * worker. The worker may not edit the owner's row (the permission helper says no, and the
 * server refuses it when a tampered client pushes it anyway).
 */
export async function runCorrectionScenario(apiFor: (u: User) => SyncApi) {
  const ownerDb = freshDb('owner6')
  const workerDb = freshDb('worker6')
  const owner = new SyncEngine(ownerDb, apiFor(OWNER), { isOnline: () => true, log: () => {} })
  const worker = new SyncEngine(workerDb, apiFor(WORKER), { isOnline: () => true, log: () => {} })
  const FARM = 'farm-6',
    ANIMAL = 'animal-6',
    FEED = 'feed-6'
  await ownerDb.farms.add({
    id: FARM,
    name: 'Hill farm',
    currency: 'INR',
    language: 'en',
    speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
    createdAt: '2026-01-01T00:00:00.000Z',
  })
  await ownerDb.animals.add({
    id: ANIMAL,
    farmId: FARM,
    tagNo: 'G-1',
    species: 'goat',
    sex: 'female',
    entryDate: '2026-08-01',
    entryType: 'purchased',
    purchasePrice: 850000,
    status: 'active',
  })
  await ownerDb.feedItems.add({ id: FEED, farmId: FARM, name: 'Groundnut cake', unit: 'kg' })
  await owner.uploadFarm(OWNER.id)
  await owner.api.rpc(RPC.inviteMember, { p_farm_id: FARM, p_email: WORKER.email, p_role: 'worker' })
  await worker.api.rpc(RPC.acceptInvites)
  await worker.openFarm(FARM, 'worker', WORKER.id)

  // 1. The worker logs 10 kg by mistake and corrects it to 1 kg before syncing: one row, qty 1.
  await sleep(5)
  const input = {
    farmId: FARM,
    date: '2026-09-16',
    session: 'morning' as const,
    feedItemId: FEED,
    qty: 10,
    costAtLog: 0,
    targetType: 'animal' as const,
    targetId: ANIMAL,
  }
  const id = await saveFeedLog(workerDb, input)
  expect(findDuplicateFeed(await workerDb.feedLogs.toArray(), input)?.id).toBe(id) // what the Replace prompt would find
  await saveFeedLog(workerDb, { ...input, qty: 1 }, { replaceId: id })
  expect((await workerDb.feedLogs.toArray()).filter((l) => !l.deletedAt)).toHaveLength(1)
  expect(canEditLog((await workerDb.feedLogs.get(id))!, 'worker', WORKER.id)).toBe(true) // no createdBy yet: own row
  await sleep(5)
  const w1 = await worker.sync(FARM)
  expect(w1.rejected).toEqual([])
  expect(w1.pushed).toBe(1)

  // 2. The owner pulls: qty 1, created by the worker.
  const o1 = await owner.sync(FARM)
  expect(o1.rejected).toEqual([])
  expect(await ownerDb.feedLogs.get(id)).toMatchObject({ qty: 1, createdBy: WORKER.id })
  expect(canEditLog((await ownerDb.feedLogs.get(id))!, 'owner', OWNER.id)).toBe(true)

  // 3. A later correction after the sync (own row, createdBy known) also goes through.
  await sleep(5)
  await saveFeedLog(workerDb, { ...input, qty: 1.5 }, { replaceId: id })
  await sleep(5)
  expect((await worker.sync(FARM)).rejected).toEqual([])
  await owner.sync(FARM)
  expect(await ownerDb.feedLogs.get(id)).toMatchObject({ qty: 1.5, createdBy: WORKER.id })

  // 4. The owner logs a row; on the worker's phone it is read-only, and a forced edit is refused and reverted.
  await sleep(5)
  const ownerRow = await saveFeedLog(ownerDb, { ...input, session: 'evening', qty: 2, costAtLog: 8000 })
  await sleep(5)
  await owner.sync(FARM)
  await worker.sync(FARM)
  const theirs = (await workerDb.feedLogs.get(ownerRow))!
  expect(theirs).toMatchObject({ qty: 2, createdBy: OWNER.id })
  expect(canEditLog(theirs, 'worker', WORKER.id)).toBe(false)
  expect(canDeleteLog(theirs, 'worker', WORKER.id)).toBe(false)
  expect(canDeleteLog((await workerDb.feedLogs.get(id))!, 'worker', WORKER.id)).toBe(false) // already on the server: the owner deletes
  await sleep(5)
  await saveFeedLog(workerDb, { ...input, session: 'evening', qty: 99 }, { replaceId: ownerRow }) // forced past the UI
  const w3 = await worker.sync(FARM)
  expect(w3.rejected).toEqual([{ table: 'feed_logs', id: ownerRow, reason: 'not created by caller' }])
  expect(await workerDb.feedLogs.get(ownerRow)).toMatchObject({ qty: 2 })
  await owner.sync(FARM)
  expect(await ownerDb.feedLogs.get(ownerRow)).toMatchObject({ qty: 2 })

  // 5. The owner deletes the worker's corrected row while the worker, offline and still holding
  //    the live row, edits it once more. The delete wins: the server refuses the edit ('deleted')
  //    and the worker's phone takes the tombstone; the row is not resurrected on the owner's phone.
  await sleep(5)
  await deleteLog(ownerDb, { kind: 'feed', row: (await ownerDb.feedLogs.get(id))! })
  await owner.sync(FARM)
  await sleep(5)
  await saveFeedLog(workerDb, { ...input, qty: 2.5 }, { replaceId: id })
  const w4 = await worker.sync(FARM)
  expect(w4.rejected).toEqual([{ table: 'feed_logs', id, reason: 'deleted' }])
  expect((await workerDb.feedLogs.get(id))!.deletedAt).toBeTruthy()
  await owner.sync(FARM)
  expect(await ownerDb.feedLogs.get(id)).toMatchObject({ qty: 1.5 })
  expect((await ownerDb.feedLogs.get(id))!.deletedAt).toBeTruthy()
  await sleep(5)
  expect((await worker.sync(FARM)).pushed).toBe(0) // the refused edit is no longer pending
  await assertNoMoney(workerDb)
  return { ownerDb, workerDb, FARM, id, ownerRow }
}
