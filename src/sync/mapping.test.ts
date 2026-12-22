import { describe, expect, it } from 'vitest'
import schemaSql from '../../supabase/schema.sql?raw'
import { LOCAL_MONEY_FIELDS, TABLE_NAMES } from '../db/db'
import { omit } from '../lib/omit'
import { MONEY_COLUMNS, SYNC_TABLES, WORKER_WRITABLE_TABLES } from './contract'
import { localMoneyFields, TABLES, toLocal, toRemote } from './mapping'

/** Columns the server adds to every synced row; never part of the field mapping. */
const SERVER_COLUMNS = new Set(['farm_id', 'created_by', 'updated_at', 'deleted_at'])

/**
 * Column names declared in the `create table if not exists public.<table> (...)` block of schema.sql.
 * schema.sql is the readable snapshot of supabase/migrations/ (the single source of truth); sql.test.ts
 * proves the two build the same database, so reading the snapshot here reads the migrations.
 */
function tableColumns(table: string): string[] {
  const m = schemaSql.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`))
  if (!m) throw new Error(`table ${table} not found in schema.sql`)
  return m[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('--') && !line.startsWith('primary key'))
    .map((line) => line.split(/\s+/)[0])
}

const snake = (s: string) => s.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())

describe('mapping.ts mirrors schema.sql and contract.ts', () => {
  it('covers every synced table exactly once, in a local table each', () => {
    expect(Object.keys(TABLES).sort()).toEqual([...SYNC_TABLES].sort())
    const locals = Object.values(TABLES).map((t) => t.local)
    expect(new Set(locals).size).toBe(locals.length)
    for (const l of locals) expect(TABLE_NAMES).toContain(l)
  })

  it('every SQL column of every table is mapped, and nothing else', () => {
    for (const t of SYNC_TABLES) {
      const declared = tableColumns(t).filter((c) => !SERVER_COLUMNS.has(c))
      const mapped = Object.values(TABLES[t].columns)
      expect(mapped.sort(), t).toEqual(declared.sort())
    }
  })

  it('every SQL name is the snake_case of its TypeScript field', () => {
    for (const t of SYNC_TABLES) {
      for (const [ts, sql] of Object.entries(TABLES[t].columns)) expect(sql, `${t}.${ts}`).toBe(snake(ts))
    }
  })

  it('money fields agree between contract.ts, db.ts and the mapping', () => {
    for (const t of SYNC_TABLES) {
      const local = localMoneyFields(t)
      expect(local.map(snake).sort(), t).toEqual([...(MONEY_COLUMNS[t] ?? [])].sort())
      expect([...(LOCAL_MONEY_FIELDS[TABLES[t].local] ?? [])].sort(), t).toEqual(local.sort())
    }
  })

  it('toRemote sends every column, null for missing ones, plus client_updated_at and deleted_at', () => {
    const row = toRemote(
      'animals',
      {
        id: 'a1',
        tagNo: 'G-1',
        species: 'goat',
        sex: 'female',
        entryDate: '2026-08-01',
        entryType: 'purchased',
        purchasePrice: 1000,
        status: 'active',
        updatedAt: '2026-09-16T00:00:00.000Z',
      },
      'owner',
    )!
    expect(Object.keys(row).sort()).toEqual(
      [...tableColumns('animals').filter((c) => !SERVER_COLUMNS.has(c)), 'client_updated_at', 'deleted_at'].sort(),
    )
    expect(row).toMatchObject({
      id: 'a1',
      tag_no: 'G-1',
      purchase_price: 1000,
      breed: null,
      exit_price: null,
      client_updated_at: '2026-09-16T00:00:00.000Z',
      deleted_at: null,
    })
    expect(row.farm_id).toBeUndefined()
  })

  it('toRemote for a worker omits money columns and refuses tables a worker may not write', () => {
    const log = toRemote(
      'feed_logs',
      {
        id: 'f1',
        date: '2026-09-16',
        session: 'morning',
        feedItemId: 'i1',
        qty: 2,
        costAtLog: 500,
        targetType: 'animal',
        targetId: 'a1',
        updatedAt: 'x',
      },
      'worker',
    )!
    expect('cost_at_log' in log).toBe(false)
    expect(log.qty).toBe(2)
    for (const t of SYNC_TABLES) {
      const r = toRemote(t, { id: 'x', updatedAt: 'x' }, 'worker')
      if ((WORKER_WRITABLE_TABLES as readonly string[]).includes(t)) {
        expect(r, t).toBeDefined()
        for (const c of MONEY_COLUMNS[t] ?? []) expect(c in r!, `${t}.${c}`).toBe(false)
      } else expect(r, t).toBeUndefined()
    }
  })

  it('toLocal maps back, drops nulls and absent money, and carries the sync metadata', () => {
    const local = toLocal(
      'animals',
      {
        id: 'a1',
        farm_id: 'farm',
        tag_no: 'G-1',
        species: 'goat',
        breed: null,
        sex: 'female',
        entry_date: '2026-08-01',
        entry_type: 'purchased',
        status: 'active',
        created_by: 'u1',
        updated_at: '2026-09-16T03:12:30.123456+00:00',
        deleted_at: null,
      },
      'farm',
      '2026-09-16T03:00:00.000Z',
    )
    expect(local).toEqual({
      id: 'a1',
      farmId: 'farm',
      tagNo: 'G-1',
      species: 'goat',
      sex: 'female',
      entryDate: '2026-08-01',
      entryType: 'purchased',
      status: 'active',
      createdBy: 'u1',
      updatedAt: '2026-09-16T03:00:00.000Z',
    })
    expect('purchasePrice' in local).toBe(false)
    const gone = toLocal(
      'pens',
      { id: 'p', name: 'x', created_by: null, updated_at: 't', deleted_at: '2026-09-16T00:00:00+00:00' },
      'farm',
      'now',
    )
    expect(gone.deletedAt).toBe('2026-09-16T00:00:00+00:00')
    const farm = toLocal(
      'farms',
      {
        id: 'farm',
        name: 'F',
        currency: 'INR',
        language: 'ta',
        species_weights: { goat: 1 },
        created_at: '2026-01-01T00:00:00+00:00',
        created_by: null,
        updated_at: 't',
        deleted_at: null,
      },
      'farm',
      'now',
    )
    expect(farm).toMatchObject({
      id: 'farm',
      name: 'F',
      speciesWeights: { goat: 1 },
      createdAt: '2026-01-01T00:00:00+00:00',
    })
    expect('farmId' in farm).toBe(false)
  })

  it('round-trips a ration feed item with its recipe (item 9); a plain item sends the ration columns as null', () => {
    const row = {
      id: 'r1',
      farmId: 'farm',
      name: 'Sprouted grain',
      unit: 'bucket',
      kind: 'ration',
      recipe: [
        { feedItemId: 'corn', dryKg: 10 },
        { feedItemId: 'millet', dryKg: 5 },
      ],
      yieldWetKg: 27,
      unitWetKg: 3,
      updatedAt: 'a',
    }
    const remote = toRemote('feed_items', row, 'owner')!
    expect(remote).toMatchObject({ kind: 'ration', recipe: row.recipe, yield_wet_kg: 27, unit_wet_kg: 3 })
    expect(
      toLocal('feed_items', { ...remote, created_by: null, updated_at: 'b', deleted_at: null } as never, 'farm', 'a'),
    ).toEqual(row)
    const plain = toRemote('feed_items', { id: 'p1', name: 'Hay', unit: 'bundle', updatedAt: 'a' }, 'owner')!
    expect(plain).toMatchObject({ kind: null, recipe: null, yield_wet_kg: null, unit_wet_kg: null })
    expect(localMoneyFields('feed_items')).toEqual([])
  })

  it('health schedules: undefined pushes null (defaults) and comes back absent; [] (none) and rows round-trip (item 8)', () => {
    const base = {
      id: 'farm',
      name: 'F',
      currency: 'INR',
      language: 'en',
      speciesWeights: {},
      createdAt: 'c',
      updatedAt: 'a',
    }
    const pulled = (remote: Record<string, unknown>) =>
      toLocal('farms', { ...remote, created_by: null, updated_at: 'b', deleted_at: null } as never, 'farm', 'a')
    const reset = toRemote('farms', base, 'owner')!
    expect(reset.health_schedules).toBeNull()
    expect('healthSchedules' in pulled(reset)).toBe(false)
    const none = toRemote('farms', { ...base, healthSchedules: [] }, 'owner')!
    expect(none.health_schedules).toEqual([])
    expect(pulled(none).healthSchedules).toEqual([])
    const rows = [
      { id: 'x', species: 'goat', type: 'vaccine', name: 'PPR', firstDueDays: 120, basis: 'birth', repeatDays: 365 },
    ]
    expect(pulled(toRemote('farms', { ...base, healthSchedules: rows }, 'owner')!).healthSchedules).toEqual(rows)
    // Not money: a worker receives it.
    expect(localMoneyFields('farms')).toEqual(['marketRates'])
  })

  it('round-trips a full row unchanged', () => {
    const row = {
      id: 'h1',
      farmId: 'farm',
      date: '2026-09-16',
      targetType: 'pen',
      targetId: 'p1',
      type: 'vaccine',
      name: 'PPR',
      cost: 2500,
      nextDueDate: '2026-12-16',
      updatedAt: 'a',
    }
    const remote = toRemote('health_logs', row, 'owner')!
    const back = toLocal(
      'health_logs',
      { ...remote, created_by: null, updated_at: 'b', deleted_at: null } as never,
      'farm',
      'a',
    )
    expect(back).toEqual(row)
  })

  it('a made log round-trips whole for an owner, and carries no input_costs for a worker', () => {
    const local = {
      id: 'l1',
      farmId: 'farm',
      date: '2026-12-10',
      productId: 'p1',
      type: 'made',
      qty: 7.5,
      inputs: [{ id: 'i1', kind: 'bought', qty: 10, unit: 'litre', from: 'Neighbour' }],
      inputCosts: { i1: 42000 },
      byProducts: [{ label: 'Whey', qty: 30, unit: 'litre' }],
      notes: 'morning milk',
      updatedAt: '2026-12-10T00:00:00.000Z',
    }
    const back = (role: 'owner' | 'worker') => {
      const { client_updated_at, ...columns } = toRemote('product_logs', local, role)!
      const pulled = { ...columns, farm_id: 'farm', created_by: null, updated_at: 'server', deleted_at: null }
      return { columns, local: toLocal('product_logs', pulled, 'farm', client_updated_at) }
    }
    const owner = back('owner')
    expect(owner.columns).toMatchObject({ product_id: 'p1', input_costs: { i1: 42000 }, price_per_unit: null })
    expect(owner.local).toEqual(local)

    const worker = back('worker')
    expect(worker.columns).not.toHaveProperty('input_costs')
    expect(worker.columns).not.toHaveProperty('price_per_unit')
    expect(worker.columns.inputs).toEqual(local.inputs)
    expect(worker.local).toEqual(omit(local, 'inputCosts'))
  })
})
