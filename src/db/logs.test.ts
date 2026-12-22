import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import {
  canDeleteLog,
  canEditLog,
  dayKind,
  deleteLog,
  entriesOn,
  findDuplicateFeed,
  pickDay,
  findDuplicateOutput,
  findDuplicateWeight,
  isPending,
  saveFeedLog,
  saveOutputLog,
  savePenMove,
  saveWeightLog,
} from './logs'
import type { FeedLog, OutputLog, WeightLog } from './types'
import type { Snapshot } from '../calc/snapshot'
import { busyGate } from '../hooks/useBusy'

let n = 0
const fresh = () => new FarmDB(`logs-test-${Date.now()}-${++n}`)
const FARM = 'farm-1',
  GOAT = 'goat-1',
  FEED = 'feed-1'
const feedInput = (qty: number): Parameters<typeof saveFeedLog>[1] => ({
  farmId: FARM,
  date: '2026-09-16',
  session: 'morning',
  feedItemId: FEED,
  qty,
  costAtLog: 0,
  targetType: 'animal',
  targetId: GOAT,
})
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

const snapshotOf = (db: FarmDB): Promise<Snapshot> =>
  (async () => {
    const [feedLogs, weightLogs, outputLogs, healthLogs, batchEvents, penMoves, animals, batches, pens] =
      await Promise.all([
        db.feedLogs.toArray(),
        db.weightLogs.toArray(),
        db.outputLogs.toArray(),
        db.healthLogs.toArray(),
        db.batchEvents.toArray(),
        db.penMoves.toArray(),
        db.animals.toArray(),
        db.batches.toArray(),
        db.pens.toArray(),
      ])
    const live = <T extends { deletedAt?: string }>(rows: T[]) => rows.filter((r) => !r.deletedAt)
    return {
      farm: { id: FARM, name: 'F', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '' },
      pens: live(pens),
      animals: live(animals),
      batches: live(batches),
      batchEvents: live(batchEvents),
      feedItems: [],
      feedPurchases: [],
      feedLogs: live(feedLogs),
      weightLogs: live(weightLogs),
      outputLogs: live(outputLogs),
      healthLogs: live(healthLogs),
      expenses: [],
      breedings: [],
      penMoves: live(penMoves),
      cropTypes: [],
      products: [],
      productLogs: [],
      today: '2026-09-16',
    }
  })()

describe('double-tap guard', () => {
  it('two rapid calls to the feed save path create one row; a later call creates another', async () => {
    const db = fresh()
    const [a, b] = await Promise.all([saveFeedLog(db, feedInput(4)), saveFeedLog(db, feedInput(4))])
    expect(a).toBe(b)
    expect(await db.feedLogs.count()).toBe(1)
    await saveFeedLog(db, feedInput(4))
    expect(await db.feedLogs.count()).toBe(2)
  })

  it('busyGate runs one job at a time and ignores the second tap while the first runs', async () => {
    const states: boolean[] = []
    const gate = busyGate((b) => states.push(b))
    let calls = 0
    const job = async () => {
      calls++
      await sleep(10)
      return 'done'
    }
    const first = gate.run(job)
    expect(gate.isBusy()).toBe(true)
    const second = gate.run(job)
    expect(await second).toBeUndefined()
    expect(await first).toBe('done')
    expect(calls).toBe(1)
    expect(gate.isBusy()).toBe(false)
    expect(states).toEqual([true, false])
    expect(await gate.run(job)).toBe('done')
    expect(calls).toBe(2)
  })
})

describe('duplicate detection', () => {
  const base: FeedLog = {
    id: 'a',
    farmId: FARM,
    date: '2026-09-16',
    session: 'morning',
    feedItemId: FEED,
    qty: 4,
    targetType: 'animal',
    targetId: GOAT,
  }
  it('finds a feed log for the same target, session and date, not for another session, date, target or a deleted row', () => {
    const logs: FeedLog[] = [base, { ...base, id: 'del', deletedAt: '2026-09-16T10:00:00Z' }]
    expect(
      findDuplicateFeed(logs, { targetType: 'animal', targetId: GOAT, date: '2026-09-16', session: 'morning' })?.id,
    ).toBe('a')
    expect(
      findDuplicateFeed(logs, { targetType: 'animal', targetId: GOAT, date: '2026-09-16', session: 'evening' }),
    ).toBeUndefined()
    expect(
      findDuplicateFeed(logs, { targetType: 'animal', targetId: GOAT, date: '2026-09-15', session: 'morning' }),
    ).toBeUndefined()
    expect(
      findDuplicateFeed(logs, { targetType: 'pen', targetId: GOAT, date: '2026-09-16', session: 'morning' }),
    ).toBeUndefined()
    expect(
      findDuplicateFeed(logs, { targetType: 'animal', targetId: GOAT, date: '2026-09-16', session: 'morning' }, 'a'),
    ).toBeUndefined()
    expect(
      findDuplicateFeed([logs[1]], { targetType: 'animal', targetId: GOAT, date: '2026-09-16', session: 'morning' }),
    ).toBeUndefined()
  })
  it('matches output logs on type and session, and weight logs on target and date', () => {
    const milk: OutputLog = {
      id: 'm',
      farmId: FARM,
      date: '2026-09-16',
      session: 'morning',
      targetType: 'animal',
      targetId: GOAT,
      type: 'milk',
      qty: 1.5,
      unit: 'litre',
      disposition: 'sold',
    }
    expect(
      findDuplicateOutput([milk], {
        targetType: 'animal',
        targetId: GOAT,
        date: '2026-09-16',
        type: 'milk',
        session: 'morning',
      })?.id,
    ).toBe('m')
    expect(
      findDuplicateOutput([milk], {
        targetType: 'animal',
        targetId: GOAT,
        date: '2026-09-16',
        type: 'milk',
        session: 'evening',
      }),
    ).toBeUndefined()
    expect(
      findDuplicateOutput([milk], {
        targetType: 'animal',
        targetId: GOAT,
        date: '2026-09-16',
        type: 'manure',
        session: undefined,
      }),
    ).toBeUndefined()
    const w: WeightLog = {
      id: 'w',
      farmId: FARM,
      date: '2026-09-16',
      targetType: 'animal',
      targetId: GOAT,
      weightKg: 20,
      method: 'scale',
    }
    expect(findDuplicateWeight([w], { targetType: 'animal', targetId: GOAT, date: '2026-09-16' })?.id).toBe('w')
    expect(findDuplicateWeight([w], { targetType: 'animal', targetId: GOAT, date: '2026-09-17' })).toBeUndefined()
  })
  it('Replace updates the existing row instead of adding one', async () => {
    const db = fresh()
    const id = await saveFeedLog(db, feedInput(10))
    await saveFeedLog(db, feedInput(1), { replaceId: id })
    expect(await db.feedLogs.count()).toBe(1)
    expect((await db.feedLogs.get(id))!.qty).toBe(1)
    const wid = await saveWeightLog(db, {
      farmId: FARM,
      date: '2026-09-16',
      targetType: 'animal',
      targetId: GOAT,
      weightKg: 20,
      method: 'scale',
    })
    await saveWeightLog(
      db,
      { farmId: FARM, date: '2026-09-16', targetType: 'animal', targetId: GOAT, weightKg: 21, method: 'estimate' },
      { replaceId: wid },
    )
    expect(await db.weightLogs.toArray()).toMatchObject([{ id: wid, weightKg: 21, method: 'estimate' }])
    const oid = await saveOutputLog(db, {
      farmId: FARM,
      date: '2026-09-16',
      session: 'morning',
      targetType: 'animal',
      targetId: GOAT,
      type: 'milk',
      qty: 1,
      unit: 'litre',
      pricePerUnit: 6000,
      disposition: 'sold',
    })
    await saveOutputLog(
      db,
      {
        farmId: FARM,
        date: '2026-09-16',
        session: 'morning',
        targetType: 'animal',
        targetId: GOAT,
        type: 'milk',
        qty: 2,
        unit: 'litre',
        pricePerUnit: undefined,
        disposition: 'home',
      },
      { replaceId: oid },
    )
    const o = (await db.outputLogs.get(oid))!
    expect(o).toMatchObject({ qty: 2, disposition: 'home' })
    expect(o.pricePerUnit).toBeUndefined()
  })
})

describe('edit permission', () => {
  const me = 'u-worker',
    other = 'u-owner'
  it("a worker edits own rows and rows without an author, not another member's; an owner edits anything", () => {
    expect(canEditLog({ createdBy: me }, 'worker', me)).toBe(true)
    expect(canEditLog({}, 'worker', me)).toBe(true)
    expect(canEditLog({ createdBy: other }, 'worker', me)).toBe(false)
    expect(canEditLog({ createdBy: other }, 'owner', 'u-owner')).toBe(true)
    expect(canEditLog({ createdBy: me }, 'owner', 'u-owner')).toBe(true)
    expect(canEditLog({ createdBy: other }, 'owner', undefined)).toBe(true) // unlinked phone
  })
  it('a worker deletes only rows the server has not seen yet; an owner deletes anything', () => {
    expect(canDeleteLog({}, 'worker', me)).toBe(true)
    expect(canDeleteLog({ createdBy: me }, 'worker', me)).toBe(false)
    expect(canDeleteLog({ createdBy: other }, 'worker', me)).toBe(false)
    expect(canDeleteLog({ createdBy: other }, 'owner', 'u-owner')).toBe(true)
  })
})

describe('pending mark and today list', () => {
  it('a row is pending when written after the last push; never on an unlinked farm', () => {
    const state = { lastPushedAt: '2026-09-16T10:00:00.000Z' }
    expect(isPending({ updatedAt: '2026-09-16T10:00:01.000Z' }, state)).toBe(true)
    expect(isPending({ updatedAt: '2026-09-16T09:59:59.000Z' }, state)).toBe(false)
    expect(isPending({}, state)).toBe(true)
    expect(isPending({ updatedAt: '2026-09-16T09:59:59.000Z' }, { lastPushedAt: null })).toBe(true)
    expect(isPending({ updatedAt: '2026-09-16T10:00:01.000Z' }, undefined)).toBe(false)
  })
  it('lists every kind dated today, newest write first, and leaves deleted rows out', async () => {
    const db = fresh()
    const a = await saveFeedLog(db, feedInput(4))
    await sleep(3)
    const w = await saveWeightLog(db, {
      farmId: FARM,
      date: '2026-09-16',
      targetType: 'animal',
      targetId: GOAT,
      weightKg: 20,
      method: 'scale',
    })
    await saveFeedLog(db, { ...feedInput(4), date: '2026-09-15' })
    const gone = await saveFeedLog(db, { ...feedInput(2), session: 'evening' })
    await deleteLog(db, { kind: 'feed', row: (await db.feedLogs.get(gone))! })
    expect((await db.feedLogs.get(gone))!.deletedAt).toBeTruthy()
    const s = await snapshotOf(db)
    expect(entriesOn(s, '2026-09-16').map((e) => `${e.kind}:${e.row.id}`)).toEqual([`weight:${w}`, `feed:${a}`])
  })
})

describe('day filter on the Today tab (item 7)', () => {
  it('a back-dated entry appears under its own day only, deleted rows are left out, newest write first', async () => {
    const db = fresh()
    const todayFeed = await saveFeedLog(db, feedInput(4))
    const y1 = await saveFeedLog(db, { ...feedInput(3), date: '2026-09-15' })
    await sleep(3)
    const y2 = await saveWeightLog(db, {
      farmId: FARM,
      date: '2026-09-15',
      targetType: 'animal',
      targetId: GOAT,
      weightKg: 19,
      method: 'scale',
    })
    await sleep(3)
    const gone = await saveFeedLog(db, { ...feedInput(1), date: '2026-09-15', session: 'evening' })
    await deleteLog(db, { kind: 'feed', row: (await db.feedLogs.get(gone))! })
    const s = await snapshotOf(db)
    expect(entriesOn(s, '2026-09-15').map((e) => `${e.kind}:${e.row.id}`)).toEqual([`weight:${y2}`, `feed:${y1}`])
    expect(entriesOn(s, '2026-09-16').map((e) => `${e.kind}:${e.row.id}`)).toEqual([`feed:${todayFeed}`])
    expect(entriesOn(s, '2026-09-14')).toEqual([])
  })
  it('names the chip for a day and keeps a typed date valid and not in the future', () => {
    expect(dayKind('2026-09-16', '2026-09-16')).toBe('today')
    expect(dayKind('2026-09-15', '2026-09-16')).toBe('yesterday')
    expect(dayKind('2026-09-01', '2026-09-16')).toBe('other')
    expect(dayKind('2026-10-01', '2026-10-01')).toBe('today')
    expect(dayKind('2026-09-30', '2026-10-01')).toBe('yesterday')
    expect(pickDay('2026-09-10', '2026-09-16')).toBe('2026-09-10')
    expect(pickDay('2026-09-16', '2026-09-16')).toBe('2026-09-16')
    expect(pickDay('2026-09-20', '2026-09-16')).toBe('2026-09-16')
    expect(pickDay('', '2026-09-16')).toBe('2026-09-16')
    expect(pickDay('16/09/2026', '2026-09-16')).toBe('2026-09-16')
  })
})

describe('pen moves', () => {
  it("saving, editing and deleting the latest move keeps the animal's pen in step", async () => {
    const db = fresh()
    await db.animals.add({
      id: GOAT,
      farmId: FARM,
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      purchasePrice: 0,
      penId: 'pen-a',
      status: 'active',
    })
    const first = await savePenMove(
      db,
      { farmId: FARM, targetType: 'animal', targetId: GOAT, date: '2026-09-10', fromPenId: 'pen-a', penId: 'pen-b' },
      [],
    )
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-b')
    let s = await snapshotOf(db)
    const second = await savePenMove(
      db,
      { farmId: FARM, targetType: 'animal', targetId: GOAT, date: '2026-09-16', fromPenId: 'pen-b', penId: 'pen-c' },
      s.penMoves,
    )
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-c')
    // Correcting the latest move's pen follows through; correcting an older one does not.
    s = await snapshotOf(db)
    await savePenMove(
      db,
      { farmId: FARM, targetType: 'animal', targetId: GOAT, date: '2026-09-16', fromPenId: 'pen-b', penId: 'pen-d' },
      s.penMoves,
      { replaceId: second },
    )
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-d')
    s = await snapshotOf(db)
    await savePenMove(
      db,
      { farmId: FARM, targetType: 'animal', targetId: GOAT, date: '2026-09-10', fromPenId: 'pen-a', penId: 'pen-x' },
      s.penMoves,
      { replaceId: first },
    )
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-d')
    // Deleting the latest move puts the animal back where the previous move left it.
    s = await snapshotOf(db)
    await deleteLog(db, { kind: 'penMove', row: s.penMoves.find((m) => m.id === second)! }, s)
    expect((await db.penMoves.get(second))!.deletedAt).toBeTruthy()
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-x')
    s = await snapshotOf(db)
    await deleteLog(db, { kind: 'penMove', row: s.penMoves.find((m) => m.id === first)! }, s)
    expect((await db.animals.get(GOAT))!.penId).toBe('pen-a')
  })
})
