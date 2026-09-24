// Leaving a farm: what a phone keeps when it stops following a cloud farm.
//
// Two ways in. Signing out of a linked farm on a shared phone (Cloud.tsx calls leaveFarm before
// signOut, otherwise the next account to sign in here opens the previous farm, money included),
// and a member whose access the owner withdrew, whose phone would otherwise hold the herd and
// retry every five minutes for ever.
import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TABLE_NAMES, type FarmDB } from '../db/db'
import { saveFeedLog } from '../db/logs'
import { RPC } from './contract'
import { SyncEngine } from './engine'
import { FakeServer } from './fakeServer'
import { SyncScheduler, type SchedulerHost } from './scheduler'
import { freshDb, OWNER, WORKER } from './testScenario'

const FARM = 'farm-off'
const PEN = 'pen-off'
const FEED = 'feed-off'

function host(db: { onWrite(fn: () => void): () => void }): SchedulerHost {
  return { online: () => true, visible: () => true, on: () => () => {}, onWrite: (fn) => db.onWrite(fn) }
}

/** An owner's farm in the cloud with one worker on a second phone, both synced. */
async function twoPhones() {
  const server = new FakeServer()
  server.addUser(OWNER)
  server.addUser(WORKER)
  const ownerDb = freshDb('off-owner')
  const workerDb = freshDb('off-worker')
  const owner = new SyncEngine(ownerDb, server.as(OWNER), { isOnline: () => true, log: () => {} })
  const worker = new SyncEngine(workerDb, server.as(WORKER), { isOnline: () => true, log: () => {} })

  await ownerDb.farms.add({
    id: FARM,
    name: 'Hill farm',
    currency: 'INR',
    language: 'en',
    speciesWeights: {},
    createdAt: '2026-01-01T00:00:00.000Z',
    marketRates: { goat: { perKgLive: 45000, enteredOn: '2026-09-01' } },
  })
  await ownerDb.pens.add({ id: PEN, farmId: FARM, name: 'Front pen' })
  await ownerDb.feedItems.add({ id: FEED, farmId: FARM, name: 'Groundnut cake', unit: 'kg' })
  await ownerDb.feedPurchases.add({
    id: 'p-1',
    farmId: FARM,
    feedItemId: FEED,
    date: '2026-09-01',
    qty: 50,
    totalCost: 250000,
  })
  await owner.uploadFarm(OWNER.id)

  await server.as(OWNER).rpc(RPC.inviteMember, { p_farm_id: FARM, p_email: WORKER.email, p_role: 'worker' })
  await server.as(WORKER).rpc(RPC.acceptInvites)
  await worker.openFarm(FARM, 'worker', WORKER.id)
  return { server, ownerDb, workerDb, owner, worker }
}

const rowCount = async (db: FarmDB) => {
  let n = 0
  for (const t of TABLE_NAMES) n += await db.table(t).count()
  return n
}

describe('leaving a farm', () => {
  it('empties this phone and leaves the farm standing for everyone else', async () => {
    const { ownerDb, workerDb, owner, worker } = await twoPhones()
    expect(await rowCount(workerDb)).toBeGreaterThan(0)
    expect(await workerDb.syncState.count()).toBe(1)

    await worker.leaveFarm()

    expect(await rowCount(workerDb)).toBe(0)
    expect(await workerDb.syncState.count()).toBe(0)
    expect(workerDb.role).toBe('owner')
    expect(worker.status.state).toBe('idle')

    // The owner is untouched, and a fresh sync of theirs still finds the farm.
    expect(await rowCount(ownerDb)).toBeGreaterThan(0)
    await expect(owner.sync(FARM)).resolves.toBeTruthy()
  })

  it('leaves no money behind for the next account on a shared phone', async () => {
    const { ownerDb, owner } = await twoPhones()
    expect(await ownerDb.farms.get(FARM)).toMatchObject({ marketRates: expect.anything() })
    expect(await ownerDb.feedPurchases.count()).toBe(1)

    await owner.leaveFarm()

    expect(await ownerDb.farms.count()).toBe(0)
    expect(await ownerDb.feedPurchases.count()).toBe(0)
    // Nothing is left for a snapshot to read, so the app falls back to the welcome screen.
    expect(await rowCount(ownerDb)).toBe(0)
  })

  it('tells the server the worker has left, and never deletes the farm', async () => {
    const { server, worker } = await twoPhones()
    const before = server.calls.length
    await worker.leaveFarm()
    // One call: leave_farm, so the membership goes with the phone's copy (migration 0015).
    expect(server.calls.slice(before).map((c) => c.name)).toEqual([RPC.leaveFarm])
    expect(server.farms.get(FARM)).toBeTruthy()
    expect(server.farms.get(FARM)!.members.has(WORKER.id)).toBe(false)
  })

  it('still clears the phone when the server cannot be reached', async () => {
    const { server, workerDb } = await twoPhones()
    const offline = new SyncEngine(workerDb, {
      rpc: async () => {
        throw new TypeError('Failed to fetch')
      },
    })
    await offline.leaveFarm()
    expect(await rowCount(workerDb)).toBe(0)
    expect(server.farms.get(FARM)!.members.has(WORKER.id)).toBe(true) // unreached; the owner can still remove them
  })
})

describe('a member the owner removed', () => {
  // The same restricted fake clock as scheduler.test.ts: faking microtasks too would stall
  // fake-indexeddb, which every one of these writes goes through.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('stops retrying instead of asking every five minutes for ever, and can then leave', async () => {
    const { server, workerDb, worker } = await twoPhones()
    await saveFeedLog(workerDb, {
      farmId: FARM,
      date: '2026-09-10',
      session: 'morning',
      feedItemId: FEED,
      qty: 2,
      targetType: 'pen',
      targetId: PEN,
    })

    const scheduler = new SyncScheduler(worker, FARM, host(workerDb))
    const stop = scheduler.start()
    await scheduler.settled()
    expect(scheduler.revoked).toBe(false)

    await server.as(OWNER).rpc(RPC.removeMember, { p_farm_id: FARM, p_user_id: WORKER.id })

    await scheduler.run()
    await scheduler.settled()
    expect(worker.status.state).toBe('privilege')
    expect(scheduler.revoked).toBe(true)
    expect(scheduler.retryInMs).toBeUndefined()

    // Ten minutes of an old phone: the triggers are gone, so nothing more reaches the server.
    const calls = server.calls.length
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    await scheduler.settled()
    expect(server.calls.length).toBe(calls)

    stop()
    await worker.leaveFarm()
    expect(await rowCount(workerDb)).toBe(0)
    expect(await workerDb.syncState.count()).toBe(0)
  })
})
