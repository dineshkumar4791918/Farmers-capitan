import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db, TABLE_NAMES } from './db'
import { buildDemoFarm, DEMO_FARM_ID, seedDemoFarm } from './demo'
import { wipeAllTables } from './wipe'
import { computeFarm } from '../calc/summary'
import { computeSellSignals } from '../calc/sellSignal'
import { checkBatch } from '../calc/growthCurve'
import { dueHealthItems } from '../calc/health'
import { productBook, productName } from '../calc/products'
import { TABLE_SCHEMAS } from './schema'
import * as v from 'valibot'
import type { Snapshot } from '../calc/snapshot'
import { addDays } from '../calc/dates'
import { ownRawQty } from '../calc/productDraw'

const TODAY = '2026-09-16'

function snapshotOf(today: string): Snapshot {
  const d = buildDemoFarm(today, 'en')
  return { ...d, farm: d.farms[0], today }
}

describe('demo farm seed', () => {
  it('seeds every table with the expected counts and marks the farm as demo', async () => {
    await seedDemoFarm(TODAY, 'ta')
    const counts: Record<string, number> = {}
    for (const n of TABLE_NAMES) counts[n] = await db.table(n).count()
    expect(counts.farms).toBe(1)
    expect(counts.pens).toBe(2)
    expect(counts.animals).toBe(6)
    expect(counts.batches).toBe(1)
    expect(counts.batchEvents).toBe(3)
    expect(counts.feedItems).toBe(2)
    expect(counts.feedPurchases).toBe(4)
    expect(counts.feedLogs).toBeGreaterThan(100)
    expect(counts.weightLogs).toBeGreaterThan(20)
    expect(counts.outputLogs).toBeGreaterThan(10)
    expect(counts.healthLogs).toBe(2)
    expect(counts.expenses).toBe(1)
    expect(counts.breedings).toBe(1)
    const farm = await db.farms.get(DEMO_FARM_ID)
    expect(farm?.demo).toBe(true)
    expect(farm?.language).toBe('ta')
    expect(farm?.name).toBe('மாதிரி பண்ணை') // seeded in Tamil, named in Tamil
  })

  it('every string a farmer reads is in the chosen language', () => {
    const en = buildDemoFarm(TODAY, 'en')
    const ta = buildDemoFarm(TODAY, 'ta')

    // Everything user-visible, gathered the same way from both builds.
    const words = (d: ReturnType<typeof buildDemoFarm>) =>
      [
        d.farms[0].name,
        ...d.pens.map((p) => p.name),
        ...d.animals.flatMap((a) => [a.breed, a.source, a.exitNotes]),
        ...d.batches.flatMap((b) => [b.name, b.notes]),
        ...d.feedItems.map((f) => f.name),
        ...d.healthLogs.map((h) => h.name),
        ...d.expenses.map((e) => e.notes),
        ...d.breedings.map((b) => b.sireNote),
        ...d.products.map((p) => productName(p, d.farms[0].language)),
        ...d.productLogs.flatMap((l) => (l.inputs ?? []).map((i) => i.label)),
      ].filter((v): v is string => !!v)

    const tamil = /[\u0b80-\u0bff]/
    expect(words(en).every((v) => !tamil.test(v))).toBe(true)
    // Every Tamil string carries Tamil script and differs from its English twin.
    const e = words(en)
    const t = words(ta)
    expect(t).toHaveLength(e.length)
    for (let i = 0; i < t.length; i++) {
      expect(tamil.test(t[i]), t[i]).toBe(true)
      expect(t[i]).not.toBe(e[i])
    }
    expect(t).toContain('ஆட்டுக் கொட்டகை') // Goat shed

    // Ids, dates and numbers are untouched: only the words change.
    const shape = (d: ReturnType<typeof buildDemoFarm>) =>
      JSON.stringify(d, (k, v) => (typeof v === 'string' && !/^\d{4}-\d{2}/.test(v) && k !== 'id' ? '' : v))
    expect(shape(ta)).toBe(shape(en))
  })

  it('is deterministic and relative to today', () => {
    const a = buildDemoFarm(TODAY)
    const b = buildDemoFarm(TODAY)
    expect(a).toEqual(b)
    expect(a.batches[0].entryDate).toBe('2026-08-23')
    const c = buildDemoFarm('2027-01-01')
    expect(c.batches[0].entryDate).toBe('2026-12-08')
    // Every row belongs to the demo farm and every id is unique.
    const ids = new Set<string>()
    for (const n of TABLE_NAMES) {
      for (const row of a[n] as { id: string; farmId?: string }[]) {
        expect(ids.has(row.id)).toBe(false)
        ids.add(row.id)
        if (n !== 'farms') expect(row.farmId).toBe(DEMO_FARM_ID)
      }
    }
  })

  it('has one goat sold for meat and one born on the farm with a mother link', () => {
    const s = snapshotOf(TODAY)
    const sold = s.animals.filter((a) => a.status === 'sold' && a.exitType === 'meat')
    expect(sold).toHaveLength(1)
    expect(sold[0].exitPrice).toBeGreaterThan(0)
    const born = s.animals.filter((a) => a.entryType === 'born')
    expect(born).toHaveLength(1)
    expect(s.animals.some((a) => a.id === born[0].motherId)).toBe(true)
    expect(s.breedings[0].motherId).toBe(born[0].motherId)
  })

  it('computes a farm summary, sell signals and an on-track verdict without throwing', () => {
    const s = snapshotOf(TODAY)
    const f = computeFarm(s)
    expect(f.activeAnimals).toBe(5)
    expect(f.activeBatches).toBe(1)
    expect(f.activeBirds).toBe(196)
    expect(f.feedLoggedToday.morning).toBe(true)
    expect(f.feedLoggedToday.evening).toBe(false)
    expect(f.totalRevenue).toBeGreaterThan(0)

    // Sell signal: at least one goat has two usable weighings in the window and the rate is set.
    const signals = computeSellSignals(s)
    const withVerdict = [...signals.values()].filter((sig) => sig.verdict !== 'noData')
    expect(withVerdict.length).toBeGreaterThan(0)
    expect(withVerdict.some((sig) => sig.verdict === 'costing')).toBe(true)
    expect(withVerdict.some((sig) => sig.verdict === 'paying')).toBe(true)

    // Batch: weekly weights and a verdict against the Cobb 500 curve.
    const batch = s.batches[0]
    expect(s.weightLogs.filter((w) => w.targetType === 'batch' && w.targetId === batch.id)).toHaveLength(4)
    const ot = checkBatch(s, batch, f.targets.get(`batch:${batch.id}`))
    expect(ot?.weight.verdict).toBe('warn')
    expect(ot?.mortality.verdict).toBe('ok')
    expect(ot?.fcr.verdict).toBeDefined()
    expect(ot?.fcr.verdict).not.toBe('bad')

    // Health reminder appears on Home.
    expect(dueHealthItems(s).length).toBeGreaterThan(0)
  })

  it('the demo farm makes paneer: a week of batches, stock in hand and a known cost per kg', () => {
    const s = snapshotOf(TODAY)
    expect(s.farm.makesProducts).toBe(true)
    expect(s.products).toHaveLength(1)
    const [paneer] = s.products
    expect(paneer).toMatchObject({ name: 'Paneer', nameTa: 'பனீர்', unit: 'kg', rawType: 'milk' })
    expect(paneer.salePrice).toBeGreaterThan(0)
    expect(paneer.rawPrice).toBeGreaterThan(0)
    expect([...s.products, ...s.productLogs].every((r) => r.id.startsWith('demo-'))).toBe(true)

    // A batch on each of the last seven days, each from milk that was kept that day.
    const made = s.productLogs.filter((l) => l.type === 'made')
    expect(made.map((l) => l.date).sort()).toEqual([7, 6, 5, 4, 3, 2, 1].map((n) => addDays(TODAY, -n)))
    for (const l of made) {
      const kept = s.outputLogs
        .filter((o) => o.type === 'milk' && o.date === l.date && o.disposition === 'stored')
        .reduce((a, o) => a + o.qty, 0)
      expect(kept).toBeGreaterThanOrEqual(ownRawQty(l))
      expect(ownRawQty(l)).toBeGreaterThan(0)
    }
    expect(s.productLogs.filter((l) => l.type === 'sold')).toHaveLength(2)

    const state = productBook(s, { full: { s, f: computeFarm(s) } }).byId.get(paneer.id)!
    expect(state.qty).toBeCloseTo(0.5, 6)
    expect(state.costKnown).toBe(true)
    expect(state.batches.every((b) => b.known)).toBe(true)
    // Making it pays, both against what it cost and against selling the milk.
    expect(state.costPerUnit).toBeGreaterThan(0)
    expect(state.margin).toBeGreaterThan(0)
    expect(state.batches.every((b) => b.againstRaw! > 0)).toBe(true)
  })

  it('every demo product row passes its schema', () => {
    for (const language of ['en', 'ta'] as const) {
      const d = buildDemoFarm(TODAY, language)
      expect(d.products.length).toBeGreaterThan(0)
      expect(d.productLogs.length).toBeGreaterThan(0)
      for (const p of d.products) expect(v.safeParse(TABLE_SCHEMAS.products, p).issues).toBeUndefined()
      for (const l of d.productLogs) expect(v.safeParse(TABLE_SCHEMAS.productLogs, l).issues).toBeUndefined()
    }
  })

  it('wipe leaves every table empty', async () => {
    await seedDemoFarm(TODAY)
    expect(await db.animals.count()).toBeGreaterThan(0)
    await wipeAllTables()
    for (const n of TABLE_NAMES) expect(await db.table(n).count(), n).toBe(0)
    expect(await db.farms.toCollection().first()).toBeUndefined()
  })
})
