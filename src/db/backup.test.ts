// File backup and restore next to the cloud link (scenario: restore over a linked farm).
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, wipeLocal } from './db'
import { BackupError, checkBackup, exportBackup, importBackup } from './backup'
import { RPC } from '../sync/contract'
import { SyncEngine } from '../sync/engine'
import { FakeServer } from '../sync/fakeServer'
import { OWNER, sleep } from '../sync/testScenario'
import { omit } from '../lib/omit'

const farm = {
  id: 'f',
  name: 'Farm',
  currency: 'INR',
  language: 'en' as const,
  speciesWeights: {},
  createdAt: '2026-01-01T00:00:00.000Z',
}

describe('importBackup', () => {
  it("unlinks the phone, makes it its own owner, keeps the file's prices and re-stamps every row as a fresh local change", async () => {
    await db.farms.add(farm)
    await db.animals.add({
      id: 'a',
      farmId: 'f',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-09-01',
      entryType: 'purchased',
      purchasePrice: 85000,
      status: 'active',
    })
    await db.expenses.add({
      id: 'e',
      farmId: 'f',
      targetType: 'farm',
      category: 'rent',
      amount: 100,
      periodStart: '2026-09-01',
      periodEnd: '2026-09-30',
    })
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

  it("design hazard: relinking after a restore pushes the file's rows over newer cloud rows (the UI only offers Open, which wipes the restore)", async () => {
    const s = new FakeServer()
    s.addUser(OWNER)
    const engine = new SyncEngine(db, s.as(OWNER), { isOnline: () => true, log: () => {} })
    await db.farms.clear()
    await db.animals.clear()
    await db.expenses.clear()
    await db.pens.clear()
    await db.farms.add(farm)
    await db.pens.add({ id: 'pen', farmId: 'f', name: 'as backed up' })
    await engine.uploadFarm(OWNER.id)
    const file = await exportBackup()
    await sleep(3)
    // The owner's other phone renames the pen after the backup was taken.
    await s.as(OWNER).rpc(RPC.pushChanges, {
      p_farm_id: 'f',
      p_changes: {
        pens: [{ id: 'pen', client_updated_at: new Date().toISOString(), name: 'renamed later on another phone' }],
      },
    })
    await sleep(3)
    await importBackup(file)
    expect(await db.syncState.count()).toBe(0) // nothing is pushed until the farm is linked again
    await engine.link('f', 'owner', OWNER.id) // not reachable from the Cloud page: it offers Open (wipe + pull) for a farm the account already has
    const r = await engine.sync('f')
    expect(r.rejected).toEqual([])
    expect(s.farms.get('f')!.tables.get('pens')!.get('pen')!.name).toBe('as backed up')
  })
})

describe('importBackup checks the file against the schema before writing anything (item 11)', () => {
  const good = (): Record<string, unknown> => ({
    app: 'farmers-captain',
    version: 1,
    exportedAt: '2026-09-16T10:00:00.000Z',
    appVersion: '0.1.0',
    tables: {
      farms: [farm],
      pens: [{ id: 'p', farmId: 'f', name: 'Front pen' }],
      animals: [
        {
          id: 'a',
          farmId: 'f',
          tagNo: 'G-1',
          species: 'goat',
          sex: 'female',
          entryDate: '2026-09-01',
          entryType: 'purchased',
          purchasePrice: 85000,
          status: 'active',
        },
        {
          id: 'b',
          farmId: 'f',
          tagNo: 'G-2',
          species: 'goat',
          sex: 'male',
          entryDate: '2026-09-02',
          entryType: 'born',
          purchasePrice: 0,
          status: 'active',
          updatedAt: '2026-09-02T03:12:30.123456+00:00',
          deletedAt: '2026-09-03T00:00:00.000Z',
          createdBy: 'u1',
        },
      ],
      feedLogs: [
        {
          id: 'l',
          farmId: 'f',
          date: '2026-09-10',
          session: 'morning',
          feedItemId: 'i',
          qty: 2,
          targetType: 'pen',
          targetId: 'p',
        },
      ],
    },
  })

  it('a good file imports every row; tables the file lacks come back empty', async () => {
    await db.animals.add({
      id: 'old',
      farmId: 'f',
      tagNo: 'OLD',
      species: 'sheep',
      sex: 'male',
      entryDate: '2026-01-01',
      entryType: 'purchased',
      purchasePrice: 1,
      status: 'active',
    })
    await importBackup(good())
    expect((await db.animals.toArray()).map((a) => a.id).sort()).toEqual(['a', 'b'])
    expect(await db.animals.get('b')).toMatchObject({ deletedAt: '2026-09-03T00:00:00.000Z', createdBy: 'u1' })
    expect(await db.pens.count()).toBe(1)
    expect(await db.feedLogs.count()).toBe(1)
    expect(await db.expenses.count()).toBe(0)
  })

  it('a wrong shape is refused with the path of the bad value and nothing is written', async () => {
    await db.pens.clear()
    await db.animals.clear()
    await db.pens.add({ id: 'keep', farmId: 'f', name: 'kept' })
    const file = good()
    ;(file.tables as { animals: Record<string, unknown>[] }).animals[1].entryDate = '2/9/2026'
    const r = checkBackup(file)
    expect(r).toMatchObject({ ok: false, path: 'tables.animals[1].entryDate' })
    await expect(importBackup(file)).rejects.toBeInstanceOf(BackupError)
    await expect(importBackup(file)).rejects.toMatchObject({
      path: 'tables.animals[1].entryDate',
      message: expect.stringContaining('bad-backup'),
    })
    expect(await db.pens.get('keep')).toMatchObject({ name: 'kept' })
    expect(await db.animals.count()).toBe(0)

    expect(checkBackup({ ...good(), version: 2 })).toMatchObject({ ok: false, path: 'version' })
    expect(checkBackup({ ...good(), app: 'other' })).toMatchObject({ ok: false, path: 'app' })
    expect(checkBackup('not even an object')).toMatchObject({ ok: false, path: '' })
    const noId = good()
    ;(noId.tables as { pens: Record<string, unknown>[] }).pens[0].id = ''
    expect(checkBackup(noId)).toMatchObject({ ok: false, path: 'tables.pens[0].id' })
    const wrongEnum = good()
    ;(wrongEnum.tables as { feedLogs: Record<string, unknown>[] }).feedLogs[0].session = 'night'
    expect(checkBackup(wrongEnum)).toMatchObject({ ok: false, path: 'tables.feedLogs[0].session' })
  })

  it('unknown keys are stripped (a file from another app version), known optional keys are kept', async () => {
    const file = good()
    ;(file.tables as { animals: Record<string, unknown>[] }).animals[0].futureField = 'x'
    ;(file as Record<string, unknown>).comment = 'written by a newer app'
    const r = checkBackup(file)
    expect(r.ok).toBe(true)
    if (!r.ok) throw new Error(r.reason)
    expect(r.value.animals[0]).not.toHaveProperty('futureField')
    expect(r.value.animals[0]).toMatchObject({ purchasePrice: 85000 })
    await importBackup(file)
    expect(await db.animals.get('a')).not.toHaveProperty('futureField')
  })

  it('a backup from before products imports, and one with products round-trips', async () => {
    // good() carries neither tables.products nor tables.productLogs, like any older file.
    await importBackup(good())
    expect(await db.products.count()).toBe(0)
    expect(await db.productLogs.count()).toBe(0)

    await db.products.add({
      id: 'pr',
      farmId: 'f',
      name: 'Paneer',
      unit: 'kg',
      rawType: 'milk',
      salePrice: 38000,
      salePriceOn: '2026-12-01',
    })
    await db.productLogs.add({
      id: 'made',
      farmId: 'f',
      date: '2026-12-01',
      productId: 'pr',
      type: 'made',
      qty: 7.5,
      inputs: [{ id: 'i1', kind: 'bought', qty: 10, unit: 'litre', from: 'neighbour' }],
      inputCosts: { i1: 42000 },
      byProducts: [{ label: 'whey', qty: 8, unit: 'litre' }],
    })
    const product = await db.products.get('pr')
    const log = await db.productLogs.get('made')
    const file = JSON.parse(JSON.stringify(await exportBackup()))
    await wipeLocal()
    await importBackup(file)
    // The restore re-stamps every row as a fresh local change.
    expect(await db.products.get('pr')).toEqual({ ...product, updatedAt: expect.any(String) })
    expect(await db.productLogs.get('made')).toEqual({ ...log, updatedAt: expect.any(String) })
  })

  it('an empty tables object is refused', async () => {
    expect(checkBackup({ ...good(), tables: {} })).toMatchObject({
      ok: false,
      path: 'tables',
      reason: 'no known table in the file',
    })
    await expect(importBackup({ ...good(), tables: {} })).rejects.toMatchObject({ path: 'tables' })
    expect(checkBackup({ ...good(), tables: undefined })).toMatchObject({ ok: false, path: 'tables' })
  })

  it('carries a photo as text and brings it back as the same bytes, owed to the cloud again', async () => {
    await db.farms.put(farm)
    const photo = new Blob([new Uint8Array([255, 216, 255, 224, 0, 16, 74, 70])], { type: 'image/jpeg' })
    await db.animals.put({
      id: 'p',
      farmId: 'f',
      tagNo: 'P-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-09-01',
      entryType: 'purchased',
      purchasePrice: 1,
      status: 'active',
      photo,
      photoAt: '2026-09-02T00:00:00.000Z',
      photoSynced: '2026-09-02T00:00:00.000Z',
    })
    const file = await exportBackup()
    const row = file.tables.animals.find((a) => (a as { id: string }).id === 'p') as Record<string, unknown>
    expect(row.photo).toBeUndefined()
    expect(row.photoSynced).toBeUndefined()
    expect(row.photoData).toMatch(/^data:image\/jpeg;base64,/)
    expect(row.photoAt).toBe('2026-09-02T00:00:00.000Z')
    await importBackup(JSON.parse(JSON.stringify(file)))
    const back = (await db.animals.get('p'))!
    expect(back.photo).toBeInstanceOf(Blob)
    expect(new Uint8Array(await back.photo!.arrayBuffer())).toEqual(new Uint8Array(await photo.arrayBuffer()))
    expect(back.photo!.type).toBe('image/jpeg')
    expect(back.photoPending).toBe(true)
    expect((back as { photoData?: string }).photoData).toBeUndefined()
  })

  it('what exportBackup writes passes the check unchanged (money fields optional, sync fields kept)', async () => {
    await importBackup(good())
    const file = await exportBackup()
    const r = checkBackup(file)
    expect(r.ok).toBe(true)
    if (!r.ok) throw new Error(r.reason)
    expect(r.value.animals).toEqual(file.tables.animals)
    // A worker's file has no money: still a valid file.
    const worker = {
      ...file,
      tables: {
        ...file.tables,
        animals: file.tables.animals.map((a) => omit(a as { purchasePrice: number }, 'purchasePrice')),
      },
    }
    expect(checkBackup(worker).ok).toBe(true)
  })
})
