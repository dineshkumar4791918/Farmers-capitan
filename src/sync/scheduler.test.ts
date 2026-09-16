import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveFeedLog } from '../db/logs'
import { RPC } from './contract'
import { SyncEngine, type SyncApi } from './engine'
import { FakeServer } from './fakeServer'
import {
  BACKOFF_MS,
  EVERY_MS,
  PENDING_DEBOUNCE_MS,
  QUIET_MS,
  SyncScheduler,
  VISIBLE_STALE_MS,
  type SchedulerHost,
} from './scheduler'
import { freshDb, OWNER } from './testScenario'

/** A stand-in for window/document: flags the test flips and events it fires. */
function fakeHost(db: { onWrite(fn: () => void): () => void }) {
  const listeners = { online: new Set<() => void>(), visibilitychange: new Set<() => void>() }
  const host: SchedulerHost & {
    online: () => boolean
    visible: () => boolean
    fire: (e: 'online' | 'visibilitychange') => void
    isOnline: boolean
    isVisible: boolean
  } = {
    isOnline: true,
    isVisible: true,
    online: () => host.isOnline,
    visible: () => host.isVisible,
    on: (event, fn) => {
      listeners[event].add(fn)
      return () => {
        listeners[event].delete(fn)
      }
    },
    onWrite: (fn) => db.onWrite(fn),
    fire: (e) => {
      for (const fn of listeners[e]) fn()
    },
  }
  return host
}

/** Wraps an api: every call is stamped with the (fake) clock, and `broken` makes it throw. */
function flaky(api: SyncApi) {
  const state = { broken: false, times: [] as number[] }
  const wrapped: SyncApi = {
    rpc: async (name, args) => {
      if (name === RPC.pushChanges || name === RPC.pullChanges) {
        state.times.push(Date.now())
        if (state.broken) throw new Error('server down')
      }
      return api.rpc(name, args)
    },
  }
  return { api: wrapped, state }
}

async function setup() {
  const server = new FakeServer()
  server.addUser(OWNER)
  const db = freshDb('sched')
  await db.farms.add({
    id: 'f',
    name: 'Farm',
    currency: 'INR',
    language: 'en',
    speciesWeights: {},
    createdAt: '2026-01-01T00:00:00.000Z',
  })
  await db.feedItems.add({ id: 'feed', farmId: 'f', name: 'Cake', unit: 'kg' })
  await db.animals.add({
    id: 'g',
    farmId: 'f',
    tagNo: 'G-1',
    species: 'goat',
    sex: 'female',
    entryDate: '2026-08-01',
    entryType: 'purchased',
    purchasePrice: 0,
    status: 'active',
  })
  const host = fakeHost(db)
  const { api, state: net } = flaky(server.as(OWNER))
  const engine = new SyncEngine(db, api, { isOnline: () => host.isOnline, log: () => {} })
  await engine.uploadFarm(OWNER.id)
  const scheduler = new SyncScheduler(engine, 'f', host)
  return { server, db, host, engine, scheduler, net }
}

/** Lets the (fake) clock move on so the next write is stamped after the last push. */
const tick = () => vi.advanceTimersByTimeAsync(1000)
const feedLog = (qty: number) => ({
  farmId: 'f',
  date: '2026-09-16',
  session: 'morning' as const,
  feedItemId: 'feed',
  qty,
  costAtLog: 0,
  targetType: 'animal' as const,
  targetId: 'g',
})

describe('sync scheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('a log saved offline is pending; the online event syncs it without any manual call', async () => {
    const { server, host, engine, scheduler, net } = await setup()
    host.isOnline = false
    const stop = scheduler.start()
    await scheduler.settled()
    expect(engine.status.state).toBe('ok') // the upload's status; start() skipped the run while offline
    const before = net.times.length

    await tick()
    await saveFeedLog(engine.db, feedLog(3))
    await vi.advanceTimersByTimeAsync(PENDING_DEBOUNCE_MS)
    await scheduler.settled()
    expect(engine.status.pendingCount).toBe(1)
    // The quiet-period trigger fires but the phone is offline: nothing leaves, nothing blocks.
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    await scheduler.settled()
    expect(net.times.length).toBe(before)
    expect(server.farms.get('f')!.tables.get('feed_logs')!.size).toBe(0)
    expect(engine.status.pendingCount).toBe(1)

    host.isOnline = true
    host.fire('online')
    await scheduler.settled()
    expect(server.farms.get('f')!.tables.get('feed_logs')!.size).toBe(1)
    expect(engine.status.state).toBe('ok')
    expect(engine.status.pendingCount).toBe(0)
    stop()
  })

  it('retries a failed run with backoff 30 s, 1 min, 2 min, then every 5 min, and resets on success', async () => {
    const { host, engine, scheduler, net } = await setup()
    net.broken = true
    const stop = scheduler.start()
    await scheduler.settled()
    expect(engine.status.state).toBe('error')
    expect(scheduler.failures).toBe(1)
    const t0 = net.times[net.times.length - 1]
    const gaps: number[] = []
    let last = t0
    for (const expected of [...BACKOFF_MS, 300_000, 300_000]) {
      const count = net.times.length
      await vi.advanceTimersByTimeAsync(expected - 1)
      expect(net.times.length).toBe(count) // not yet
      await vi.advanceTimersByTimeAsync(1)
      await scheduler.settled()
      expect(net.times.length).toBe(count + 1)
      gaps.push(net.times[net.times.length - 1] - last)
      last = net.times[net.times.length - 1]
    }
    expect(gaps).toEqual([30_000, 60_000, 120_000, 300_000, 300_000, 300_000])
    expect(scheduler.retryInMs).toBe(300_000)

    net.broken = false
    await vi.advanceTimersByTimeAsync(300_000)
    await scheduler.settled()
    expect(engine.status.state).toBe('ok')
    expect(scheduler.failures).toBe(0)
    expect(scheduler.retryInMs).toBeUndefined()

    // The next failure starts the sequence again from 30 s.
    net.broken = true
    await tick()
    await saveFeedLog(engine.db, feedLog(1))
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    await scheduler.settled()
    expect(scheduler.failures).toBe(1)
    expect(scheduler.retryInMs).toBe(30_000)
    expect(engine.status.pendingCount).toBe(1) // refreshed after the failed run
    // Coming back online also restarts the backoff and runs at once.
    net.broken = false
    host.fire('online')
    await scheduler.settled()
    expect(engine.status.state).toBe('ok')
    expect(engine.status.pendingCount).toBe(0)
    stop()
  })

  it('syncs when the app becomes visible after 30 s, and on the 5-minute interval', async () => {
    const { host, scheduler, net } = await setup()
    const stop = scheduler.start()
    await scheduler.settled()
    const afterStart = net.times.length
    host.fire('visibilitychange')
    await scheduler.settled()
    expect(net.times.length).toBe(afterStart) // just synced: nothing to do
    await vi.advanceTimersByTimeAsync(VISIBLE_STALE_MS)
    host.isVisible = false
    host.fire('visibilitychange')
    await scheduler.settled()
    expect(net.times.length).toBe(afterStart) // going to the background does not sync
    host.isVisible = true
    host.fire('visibilitychange')
    await scheduler.settled()
    expect(net.times.length).toBeGreaterThan(afterStart)
    const afterVisible = net.times.length
    await vi.advanceTimersByTimeAsync(EVERY_MS)
    await scheduler.settled()
    expect(net.times.length).toBeGreaterThan(afterVisible)
    stop()
    const afterStop = net.times.length
    await vi.advanceTimersByTimeAsync(EVERY_MS * 2)
    await scheduler.settled()
    expect(net.times.length).toBe(afterStop)
  })

  it('pendingCount counts unpushed rows across tables and is refreshed after a write', async () => {
    const { engine, scheduler } = await setup()
    const stop = scheduler.start()
    await scheduler.settled()
    expect(engine.status.pendingCount).toBe(0)
    expect(await engine.countPending('f')).toBe(0)
    await tick()
    await saveFeedLog(engine.db, feedLog(2))
    await engine.db.weightLogs.add({
      id: 'w',
      farmId: 'f',
      date: '2026-09-16',
      targetType: 'animal',
      targetId: 'g',
      weightKg: 20,
      method: 'scale',
    })
    await engine.db.pens.add({ id: 'p', farmId: 'f', name: 'Pen' })
    expect(await engine.countPending('f')).toBe(3)
    await vi.advanceTimersByTimeAsync(PENDING_DEBOUNCE_MS)
    await scheduler.settled()
    expect(engine.status.pendingCount).toBe(3)
    await vi.advanceTimersByTimeAsync(QUIET_MS)
    await scheduler.settled()
    expect(engine.status.pendingCount).toBe(0)
    stop()
  })
})
