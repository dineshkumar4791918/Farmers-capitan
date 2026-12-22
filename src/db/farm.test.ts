import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { FarmDB } from './db'
import {
  createFarm,
  deleteGrowthCurve,
  deleteHealthScheduleRow,
  farmChangesFor,
  resetHealthSchedules,
  saveFarmSettings,
  saveGrowthCurve,
  saveHealthScheduleRow,
  saveMarketRate,
} from './farm'
import { DEFAULT_SPECIES_WEIGHTS } from './types'
import { schedulesFor, DEFAULT_HEALTH_SCHEDULES } from '../calc/healthSchedule'
import { curvesFor } from '../calc/growthCurve'

let n = 0
const fresh = () => new FarmDB(`farm-test-${Date.now()}-${++n}`)
const seed = async (db: FarmDB) => {
  await db.farms.add({ id: 'f', name: 'F', currency: 'INR', language: 'en', speciesWeights: {}, createdAt: '' })
  return (await db.farms.get('f'))!
}

describe('health schedules on the farm row (item 8)', () => {
  it('"Reset to defaults" removes the field so the defaults apply again, and the row is re-stamped for sync', async () => {
    const db = fresh()
    await seed(db)
    await db.farms.update('f', { healthSchedules: [] })
    expect(schedulesFor((await db.farms.get('f'))!)).toEqual([])
    const before = (await db.farms.get('f'))!.updatedAt!
    await new Promise((r) => setTimeout(r, 3))
    await db.farms.update('f', { healthSchedules: undefined })
    const after = (await db.farms.get('f'))!
    expect('healthSchedules' in after).toBe(false)
    expect(schedulesFor(after)).toBe(DEFAULT_HEALTH_SCHEDULES)
    expect(after.updatedAt! > before).toBe(true)
  })
})

describe('farm settings by role (item 7)', () => {
  const all = {
    name: 'Hill farm',
    currency: 'INR',
    language: 'ta' as const,
    speciesWeights: { goat: 1 },
    marketRates: { goat: { perKgLive: 50000, enteredOn: '2026-09-16' } },
  }
  it('the owner writes every field', () => {
    expect(farmChangesFor('owner', all)).toEqual(all)
  })
  it('a worker writes only the language; nothing when no language was chosen', () => {
    expect(farmChangesFor('worker', all)).toEqual({ language: 'ta' })
    expect(farmChangesFor('worker', { name: 'Renamed', currency: 'USD' })).toEqual({})
    expect(farmChangesFor('worker', { healthSchedules: [], growthCurves: [], language: 'en' })).toEqual({
      language: 'en',
    })
  })
})

describe('a farm that makes products (item 22)', () => {
  it('a worker cannot change it', () => {
    expect(farmChangesFor('worker', { makesProducts: true })).toEqual({})
    expect(farmChangesFor('worker', { makesProducts: undefined, language: 'ta' })).toEqual({ language: 'ta' })
  })
  it('createFarm stores it only when it is on', async () => {
    const db = fresh()
    const base = { currency: 'INR', language: 'en' as const }
    const on = await createFarm(db, { ...base, name: 'On', makesProducts: true })
    const off = await createFarm(db, { ...base, name: 'Off', makesProducts: false })
    if (!on.ok || !off.ok) throw new Error('setup')
    expect((await db.farms.get(on.id))!.makesProducts).toBe(true)
    expect(await db.farms.get(off.id)).not.toHaveProperty('makesProducts')
  })
  it('the owner switches it on and off again', async () => {
    const db = fresh()
    await seed(db)
    await saveFarmSettings(db, 'owner', 'f', { makesProducts: true })
    expect((await db.farms.get('f'))!.makesProducts).toBe(true)
    await saveFarmSettings(db, 'owner', 'f', { makesProducts: undefined })
    expect(await db.farms.get('f')).not.toHaveProperty('makesProducts')
  })
})

describe('farm write path (item 11)', () => {
  it('createFarm writes the farm with the default species weights and a trimmed name; an empty name is refused; two taps make one farm', async () => {
    const db = fresh()
    expect(await createFarm(db, { name: '  ', currency: 'INR', language: 'en' })).toEqual({
      ok: false,
      reason: 'required',
    })
    const [a, b] = await Promise.all([
      createFarm(db, { name: ' Hill farm ', currency: 'INR', language: 'ta' }),
      createFarm(db, { name: ' Hill farm ', currency: 'INR', language: 'ta' }),
    ])
    expect(a).toEqual(b)
    if (!a.ok) throw new Error('setup')
    expect(await db.farms.count()).toBe(1)
    const farm = (await db.farms.get(a.id))!
    expect(farm).toMatchObject({
      name: 'Hill farm',
      currency: 'INR',
      language: 'ta',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
    })
    expect(farm.createdAt).toBeTruthy()
  })

  it('saveFarmSettings writes everything for the owner and only the language for a worker; nothing to write is refused, not written', async () => {
    const db = fresh()
    await seed(db)
    const changes = { name: 'Renamed', currency: 'USD', language: 'ta' as const, speciesWeights: { goat: 2 } }
    expect(await saveFarmSettings(db, 'worker', 'f', changes)).toEqual({ ok: true, id: 'f' })
    expect(await db.farms.get('f')).toMatchObject({ name: 'F', currency: 'INR', language: 'ta', speciesWeights: {} })
    const before = (await db.farms.get('f'))!.updatedAt!
    expect(await saveFarmSettings(db, 'worker', 'f', { name: 'Renamed', healthSchedules: [] })).toEqual({
      ok: false,
      reason: 'forbidden',
    })
    expect((await db.farms.get('f'))!.updatedAt).toBe(before)
    expect(await saveFarmSettings(db, 'owner', 'f', changes)).toEqual({ ok: true, id: 'f' })
    expect(await db.farms.get('f')).toMatchObject(changes)
  })

  it('health schedule rows: add, replace, delete and reset go through the role filter', async () => {
    const db = fresh()
    let farm = await seed(db)
    const row = {
      id: 'r1',
      species: 'goat' as const,
      type: 'vaccine' as const,
      name: ' PPR ',
      firstDueDays: 120.4,
      basis: 'birth' as const,
      repeatDays: 0,
    }
    expect(await saveHealthScheduleRow(db, 'owner', farm, { ...row, name: ' ' })).toEqual({
      ok: false,
      reason: 'required',
    })
    expect(await saveHealthScheduleRow(db, 'owner', farm, { ...row, firstDueDays: NaN })).toEqual({
      ok: false,
      reason: 'required',
    })
    expect(await saveHealthScheduleRow(db, 'worker', farm, row)).toEqual({ ok: false, reason: 'forbidden' })
    expect(await saveHealthScheduleRow(db, 'owner', farm, row)).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(farm.healthSchedules).toHaveLength(DEFAULT_HEALTH_SCHEDULES.length + 1)
    expect(farm.healthSchedules!.find((r) => r.id === 'r1')).toEqual({
      id: 'r1',
      species: 'goat',
      type: 'vaccine',
      name: 'PPR',
      firstDueDays: 120,
      basis: 'birth',
    })
    expect(await saveHealthScheduleRow(db, 'owner', farm, { ...row, name: 'PPR booster', repeatDays: 365.2 })).toEqual({
      ok: true,
      id: 'f',
    })
    farm = (await db.farms.get('f'))!
    expect(farm.healthSchedules!.filter((r) => r.id === 'r1')).toEqual([
      {
        id: 'r1',
        species: 'goat',
        type: 'vaccine',
        name: 'PPR booster',
        firstDueDays: 120,
        basis: 'birth',
        repeatDays: 365,
      },
    ])
    expect(await deleteHealthScheduleRow(db, 'owner', farm, 'r1')).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(farm.healthSchedules!.some((r) => r.id === 'r1')).toBe(false)
    expect(await deleteHealthScheduleRow(db, 'owner', farm, DEFAULT_HEALTH_SCHEDULES[0].id)).toEqual({
      ok: true,
      id: 'f',
    })
    expect((await db.farms.get('f'))!.healthSchedules).toHaveLength(DEFAULT_HEALTH_SCHEDULES.length - 1)
    expect(await resetHealthSchedules(db, 'worker', 'f')).toEqual({ ok: false, reason: 'forbidden' })
    expect(await resetHealthSchedules(db, 'owner', 'f')).toEqual({ ok: true, id: 'f' })
    expect('healthSchedules' in (await db.farms.get('f'))!).toBe(false)
  })

  it('growth curves: normalised points, at least one row, a built-in id overrides the built-in, delete removes the override', async () => {
    const db = fresh()
    let farm = await seed(db)
    const curve = {
      id: 'cobb500',
      name: 'Cobb 500 (ours)',
      points: [
        { day: 7, weightKg: 0.2, fcr: 0.9, mortalityPct: 0.5 },
        { day: NaN, weightKg: NaN, fcr: NaN, mortalityPct: NaN },
        { day: 7, weightKg: 0.21, fcr: 1, mortalityPct: 1 },
      ],
    }
    expect(await saveGrowthCurve(db, 'owner', farm, { ...curve, points: [curve.points[1]] })).toEqual({
      ok: false,
      reason: 'required',
    })
    expect(await saveGrowthCurve(db, 'worker', farm, curve)).toEqual({ ok: false, reason: 'forbidden' })
    expect(await saveGrowthCurve(db, 'owner', farm, curve)).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(farm.growthCurves).toEqual([
      { id: 'cobb500', name: 'Cobb 500 (ours)', points: [{ day: 7, weightKg: 0.21, fcr: 1, mortalityPct: 1 }] },
    ])
    expect(curvesFor(farm).find((c) => c.id === 'cobb500')!.name).toBe('Cobb 500 (ours)')
    expect(
      await saveGrowthCurve(db, 'owner', farm, {
        id: 'mine',
        name: 'Mine',
        points: [{ day: 1, weightKg: 0.05, fcr: 0, mortalityPct: 0 }],
      }),
    ).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(farm.growthCurves!.map((c) => c.id)).toEqual(['cobb500', 'mine'])
    expect(await deleteGrowthCurve(db, 'owner', farm, 'cobb500')).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(farm.growthCurves!.map((c) => c.id)).toEqual(['mine'])
    expect(curvesFor(farm).find((c) => c.id === 'cobb500')!.name).not.toBe('Cobb 500 (ours)')
  })

  it('market rates: a positive rate stamped with its date, per species, kept alongside the others; a worker cannot set one', async () => {
    const db = fresh()
    let farm = await seed(db)
    expect(await saveMarketRate(db, 'owner', farm, 'goat', 0, '2026-09-16')).toEqual({ ok: false, reason: 'required' })
    expect(await saveMarketRate(db, 'worker', farm, 'goat', 50000, '2026-09-16')).toEqual({
      ok: false,
      reason: 'forbidden',
    })
    expect(await saveMarketRate(db, 'owner', farm, 'goat', 50000, '2026-09-16')).toEqual({ ok: true, id: 'f' })
    farm = (await db.farms.get('f'))!
    expect(await saveMarketRate(db, 'owner', farm, 'sheep', 45000, '2026-09-17')).toEqual({ ok: true, id: 'f' })
    expect((await db.farms.get('f'))!.marketRates).toEqual({
      goat: { perKgLive: 50000, enteredOn: '2026-09-16' },
      sheep: { perKgLive: 45000, enteredOn: '2026-09-17' },
    })
  })
})
