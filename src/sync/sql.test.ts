// Brings up the cloud schema from supabase/migrations/*.sql alone in a real Postgres (PGlite)
// and proves the worker rules at the API level. The Supabase roles anon and authenticated are
// created empty so grants apply; auth.uid() / auth.jwt() are stubbed to read session settings.
// The last block proves that schema.sql + functions.sql + grants.sql (the readable snapshot)
// build the very same database as the migrations: edit a migration and it tells you the
// snapshot is stale, and the other way round.
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import schemaSql from '../../supabase/schema.sql?raw'
import functionsSql from '../../supabase/functions.sql?raw'
import grantsSql from '../../supabase/grants.sql?raw'
import rationsMigrationSql from '../../supabase/migrations/0002_rations.sql?raw'
import schedulesMigrationSql from '../../supabase/migrations/0003_health_schedules.sql?raw'
import healthSchedulesMigrationSql from '../../supabase/migrations/0003_health_schedules.sql?raw'
import deleteWinsMigrationSql from '../../supabase/migrations/0004_delete_wins.sql?raw'
import pingMigrationSql from '../../supabase/migrations/0005_ping.sql?raw'
import targetWeightMigrationSql from '../../supabase/migrations/0007_animal_target_weight.sql?raw'
import cropsMigrationSql from '../../supabase/migrations/0011_crops.sql?raw'
import standingMigrationSql from '../../supabase/migrations/0012_standing_crops.sql?raw'
import fodderMigrationSql from '../../supabase/migrations/0013_fodder.sql?raw'
import spoilageMigrationSql from '../../supabase/migrations/0014_spoilage.sql?raw'
import leaveMigrationSql from '../../supabase/migrations/0015_leave_and_paged_pull.sql?raw'
import referentialMigrationSql from '../../supabase/migrations/0016_referential_checks.sql?raw'
import photosMigrationSql from '../../supabase/migrations/0017_photos.sql?raw'
import ownerNoteMigrationSql from '../../supabase/migrations/0018_owner_note.sql?raw'
import productsMigrationSql from '../../supabase/migrations/0019_products.sql?raw'
import { INSUFFICIENT_PRIVILEGE, MONEY_COLUMNS, SYNC_TABLES, WORKER_HIDDEN_TABLES } from './contract'
import type { FarmMembership, PullResult, PushChanges, PushResult } from './contract'

/** Every migration in file-name order (0001_initial.sql first): the single source of truth for the cloud schema. */
const MIGRATIONS = Object.entries(
  import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >,
)
  .map(([path, sql]) => [path.split('/').pop()!, sql] as const)
  .sort(([a], [b]) => a.localeCompare(b))

async function applyMigrations(pg: PGlite): Promise<void> {
  for (const [, sql] of MIGRATIONS) await pg.exec(sql)
}

const AUTH_STUB = `
  do $$ begin
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  end $$;
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key, email text);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('app.user_id', true), '')::uuid
  $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('email', nullif(current_setting('app.email', true), ''))
  $$;
`

interface User {
  id: string
  email: string
}
const OWNER: User = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@x.test' }
const WORKER: User = { id: '22222222-2222-4222-8222-222222222222', email: 'worker@x.test' }
const STRANGER: User = { id: '33333333-3333-4333-8333-333333333333', email: 'stranger@x.test' }

let db: PGlite

async function signIn(user: User | null) {
  await db.query(`select set_config('app.user_id', $1, false), set_config('app.email', $2, false)`, [
    user?.id ?? '',
    user?.email ?? '',
  ])
}

const asJson = (v: unknown) => JSON.stringify(v)

async function pull(
  farmId: string,
  since: string | null = null,
  limit: number | null = null,
  cursor: PullResult['next'] | null = null,
): Promise<PullResult> {
  const r = await db.query<{ r: PullResult }>(
    'select public.pull_changes($1, $2::timestamptz, $3::integer, $4::jsonb) as r',
    [farmId, since, limit, cursor ? asJson(cursor) : null],
  )
  return r.rows[0].r
}

async function push(farmId: string, changes: PushChanges): Promise<PushResult> {
  const r = await db.query<{ r: PushResult }>('select public.push_changes($1, $2::jsonb) as r', [
    farmId,
    asJson(changes),
  ])
  return r.rows[0].r
}

async function myFarms(): Promise<FarmMembership[]> {
  const r = await db.query<{ r: FarmMembership[] }>('select public.my_farms() as r')
  return r.rows[0].r
}

async function count(table: string, farmId: string): Promise<number> {
  const col = table === 'farms' ? 'id' : 'farm_id'
  const r = await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where ${col} = $1`, [farmId])
  return r.rows[0].n
}

/** Every key at any depth of a JSON value. */
function allKeys(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) v.forEach((x) => allKeys(x, out))
  else if (v && typeof v === 'object') {
    for (const [k, x] of Object.entries(v)) {
      out.add(k)
      allKeys(x, out)
    }
  }
  return out
}

const ALL_MONEY_KEYS = new Set(Object.values(MONEY_COLUMNS).flat())
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString()
const HOUR = 3_600_000

const FARM = 'farm-1'
const ANIMAL = 'animal-1'
const FEED_ITEM = 'feed-1'
const WORKER_FEED_LOG = 'feedlog-worker-1'
const OWNER_WEIGHT_LOG = 'weightlog-owner-1'

beforeAll(async () => {
  db = new PGlite()
  await db.exec(AUTH_STUB)
  await applyMigrations(db)
  for (const u of [OWNER, WORKER, STRANGER]) {
    await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email])
  }
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('membership', () => {
  it('a signed-out caller cannot create a farm', async () => {
    await signIn(null)
    await expect(db.query(`select public.create_farm('{"name":"x"}'::jsonb)`)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
  })

  it('owner creates a farm and my_farms shows role owner', async () => {
    await signIn(OWNER)
    const r = await db.query<{ id: string }>('select public.create_farm($1::jsonb) as id', [
      asJson({
        id: FARM,
        name: 'Hill farm',
        currency: 'INR',
        language: 'ta',
        species_weights: { goat: 1 },
        market_rates: { goat: { perKgLive: 45000, enteredOn: '2026-09-01' } },
      }),
    ])
    expect(r.rows[0].id).toBe(FARM)
    const farms = await myFarms()
    expect(farms).toHaveLength(1)
    expect(farms[0]).toMatchObject({ farm_id: FARM, name: 'Hill farm', currency: 'INR', role: 'owner' })
    const role = await db.query<{ r: string }>('select public.my_role($1) as r', [FARM])
    expect(role.rows[0].r).toBe('owner')
  })

  it('create_farm refuses a duplicate id', async () => {
    await signIn(OWNER)
    await expect(
      db.query('select public.create_farm($1::jsonb)', [asJson({ id: FARM, name: 'again' })]),
    ).rejects.toThrow(/already exists/)
  })

  it('a stranger has no role and cannot pull, push, invite or delete', async () => {
    await signIn(STRANGER)
    const role = await db.query<{ r: string | null }>('select public.my_role($1) as r', [FARM])
    expect(role.rows[0].r).toBeNull()
    expect(await myFarms()).toEqual([])
    await expect(pull(FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(push(FARM, { pens: [] })).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(db.query(`select public.invite_member($1, 'a@b.c', 'worker')`, [FARM])).rejects.toThrow(
      INSUFFICIENT_PRIVILEGE,
    )
    await expect(db.query('select public.delete_farm($1)', [FARM])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(db.query('select public.list_members($1)', [FARM])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(db.query('select public.remove_member($1, $2::uuid)', [FARM, OWNER.id])).rejects.toThrow(
      INSUFFICIENT_PRIVILEGE,
    )
  })

  it('owner invites worker@x by email (case-insensitive) and it shows as pending', async () => {
    await signIn(OWNER)
    const r = await db.query<{ id: string }>(`select public.invite_member($1, $2, 'worker') as id`, [
      FARM,
      ' Worker@X.test ',
    ])
    expect(r.rows[0].id).toMatch(/^[0-9a-f-]{36}$/)
    const members = await db.query<{ r: { members: unknown[]; invites: { email: string; role: string }[] } }>(
      'select public.list_members($1) as r',
      [FARM],
    )
    expect(members.rows[0].r.members).toHaveLength(1)
    expect(members.rows[0].r.invites).toEqual([expect.objectContaining({ email: 'worker@x.test', role: 'worker' })])
  })

  it('invite_member validates the role and the email', async () => {
    await signIn(OWNER)
    await expect(db.query(`select public.invite_member($1, 'a@b.c', 'boss')`, [FARM])).rejects.toThrow(/role/)
    await expect(db.query(`select public.invite_member($1, 'nope', 'worker')`, [FARM])).rejects.toThrow(/email/)
  })

  it('worker signs in, accept_invites gives a worker membership', async () => {
    await signIn(WORKER)
    expect(await myFarms()).toEqual([])
    const n = await db.query<{ n: number }>('select public.accept_invites() as n')
    expect(n.rows[0].n).toBe(1)
    const farms = await myFarms()
    expect(farms).toEqual([expect.objectContaining({ farm_id: FARM, role: 'worker' })])
    const role = await db.query<{ r: string }>('select public.my_role($1) as r', [FARM])
    expect(role.rows[0].r).toBe('worker')
    // The invite is consumed.
    const again = await db.query<{ n: number }>('select public.accept_invites() as n')
    expect(again.rows[0].n).toBe(0)
    await signIn(OWNER)
    const members = await db.query<{
      r: { members: { user_id: string; role: string; email: string }[]; invites: unknown[] }
    }>('select public.list_members($1) as r', [FARM])
    expect(members.rows[0].r.invites).toEqual([])
    expect(members.rows[0].r.members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_id: OWNER.id, role: 'owner', email: OWNER.email }),
        expect.objectContaining({ user_id: WORKER.id, role: 'worker', email: WORKER.email }),
      ]),
    )
  })

  it('accept_invites does not downgrade an existing owner', async () => {
    await signIn(OWNER)
    await db.query(`select public.invite_member($1, $2, 'worker')`, [FARM, OWNER.email])
    await db.query('select public.accept_invites()')
    const role = await db.query<{ r: string }>('select public.my_role($1) as r', [FARM])
    expect(role.rows[0].r).toBe('owner')
  })

  it('cancel_invite removes a pending invite (owner only)', async () => {
    await signIn(OWNER)
    const r = await db.query<{ id: string }>(`select public.invite_member($1, 'later@x.test', 'worker') as id`, [FARM])
    await signIn(WORKER)
    await expect(db.query('select public.cancel_invite($1::uuid)', [r.rows[0].id])).rejects.toThrow(
      INSUFFICIENT_PRIVILEGE,
    )
    await signIn(OWNER)
    await db.query('select public.cancel_invite($1::uuid)', [r.rows[0].id])
    const members = await db.query<{ r: { invites: unknown[] } }>('select public.list_members($1) as r', [FARM])
    expect(members.rows[0].r.invites).toEqual([])
  })
})

describe('owner push and pull', () => {
  it('owner pushes animals with purchase_price, an expense, a feed item and a feed purchase', async () => {
    await signIn(OWNER)
    const t = iso(0)
    const r = await push(FARM, {
      pens: [{ id: 'pen-1', client_updated_at: t, name: 'Front pen', notes: null }],
      animals: [
        {
          id: ANIMAL,
          client_updated_at: t,
          tag_no: 'G-1',
          species: 'goat',
          breed: null,
          sex: 'female',
          dob: null,
          entry_date: '2026-08-01',
          entry_type: 'purchased',
          purchase_price: 850000,
          source: 'Ooty market',
          mother_id: null,
          pen_id: 'pen-1',
          notes: null,
          status: 'active',
          exit_date: null,
          exit_type: null,
          exit_weight_kg: null,
          exit_weight_basis: null,
          exit_rate_per_kg: null,
          exit_price: null,
          exit_notes: null,
          target_weight_kg: 35,
          deleted_at: null,
        },
      ],
      feed_items: [{ id: FEED_ITEM, client_updated_at: t, name: 'Groundnut cake', unit: 'kg' }],
      feed_purchases: [
        { id: 'fp-1', client_updated_at: t, feed_item_id: FEED_ITEM, date: '2026-08-02', qty: 50, total_cost: 200000 },
      ],
      expenses: [
        {
          id: 'exp-1',
          client_updated_at: t,
          target_type: 'farm',
          target_id: null,
          category: 'labour',
          amount: 500000,
          period_start: '2026-08-01',
          period_end: '2026-08-31',
          notes: null,
        },
      ],
      health_logs: [
        {
          id: 'hl-1',
          client_updated_at: t,
          date: '2026-08-05',
          target_type: 'animal',
          target_id: ANIMAL,
          type: 'deworm',
          name: 'Albendazole',
          cost: 4000,
          next_due_date: null,
          notes: null,
        },
      ],
      weight_logs: [
        {
          id: OWNER_WEIGHT_LOG,
          client_updated_at: t,
          date: '2026-08-05',
          target_type: 'animal',
          target_id: ANIMAL,
          weight_kg: 18.5,
          method: 'scale',
          sample_size: null,
        },
      ],
      output_logs: [
        {
          id: 'ol-1',
          client_updated_at: t,
          date: '2026-08-06',
          session: 'morning',
          target_type: 'animal',
          target_id: ANIMAL,
          type: 'milk',
          qty: 1.5,
          unit: 'litre',
          price_per_unit: 6000,
          disposition: 'sold',
        },
      ],
      batches: [
        {
          id: 'batch-1',
          client_updated_at: t,
          name: 'Broiler lot 1',
          species: 'chicken',
          entry_date: '2026-08-10',
          initial_count: 100,
          purchase_price: 350000,
          pen_id: null,
          status: 'active',
          closed_date: null,
          notes: null,
          age_at_arrival_days: 1,
          growth_curve_id: null,
        },
      ],
      batch_events: [
        {
          id: 'be-1',
          client_updated_at: t,
          batch_id: 'batch-1',
          date: '2026-09-01',
          type: 'sold',
          count: 20,
          total_weight_kg: 44,
          price: 880000,
          notes: null,
        },
      ],
      breedings: [
        {
          id: 'br-1',
          client_updated_at: t,
          mother_id: ANIMAL,
          sire_id: null,
          sire_note: 'village buck',
          mating_date: '2026-08-20',
          expected_date: '2027-01-17',
          status: 'expecting',
          birth_date: null,
          born_alive: null,
          stillborn: null,
          notes: null,
        },
      ],
      pen_moves: [
        {
          id: 'pm-1',
          client_updated_at: t,
          target_type: 'animal',
          target_id: ANIMAL,
          date: '2026-08-01',
          from_pen_id: null,
          pen_id: 'pen-1',
        },
      ],
      farms: [
        {
          id: FARM,
          client_updated_at: t,
          name: 'Hill farm (renamed)',
          market_rates: { goat: { perKgLive: 46000, enteredOn: '2026-09-10' } },
        },
      ],
    })
    expect(r.rejected).toEqual([])
    expect(r.applied).toBe(13)
    expect(await count('animals', FARM)).toBe(1)
    expect(await count('expenses', FARM)).toBe(1)
  })

  it('owner pull returns every table with money and server columns', async () => {
    await signIn(OWNER)
    const res = await pull(FARM)
    expect(typeof res.server_time).toBe('string')
    expect(Object.keys(res.tables).sort()).toEqual([
      'animals',
      'batch_events',
      'batches',
      'breedings',
      'crop_types',
      'expenses',
      'farms',
      'feed_items',
      'feed_logs',
      'feed_purchases',
      'health_logs',
      'output_logs',
      'pen_moves',
      'pens',
      'product_logs',
      'products',
      'weight_logs',
    ])
    const animal = res.tables.animals![0]
    expect(animal).toMatchObject({
      id: ANIMAL,
      farm_id: FARM,
      purchase_price: 850000,
      source: 'Ooty market',
      target_weight_kg: 35,
      created_by: OWNER.id,
      deleted_at: null,
    })
    expect(typeof animal.updated_at).toBe('string')
    expect(res.tables.expenses![0]).toMatchObject({ id: 'exp-1', amount: 500000 })
    expect(res.tables.feed_purchases![0]).toMatchObject({ id: 'fp-1', total_cost: 200000 })
    expect(res.tables.farms![0]).toMatchObject({
      id: FARM,
      name: 'Hill farm (renamed)',
      currency: 'INR',
      language: 'ta',
    })
    expect(res.tables.farms![0].market_rates).toEqual({ goat: { perKgLive: 46000, enteredOn: '2026-09-10' } })
    expect(res.tables.feed_logs).toEqual([])
  })

  it('pull with p_since only returns rows changed after it', async () => {
    await signIn(OWNER)
    const before = await pull(FARM)
    const nothing = await pull(FARM, before.server_time)
    expect(Object.values(nothing.tables).every((rows) => rows!.length === 0)).toBe(true)
    await push(FARM, { pens: [{ id: 'pen-2', client_updated_at: iso(0), name: 'Back pen' }] })
    const after = await pull(FARM, before.server_time)
    expect(after.tables.pens!.map((p) => p.id)).toEqual(['pen-2'])
    expect(after.tables.animals).toEqual([])
  })

  it('a ration feed item round-trips with its recipe jsonb, and migration 0002 is idempotent (item 9)', async () => {
    await signIn(OWNER)
    // The database already has the columns; the migration must be a no-op on top of it.
    await db.exec(rationsMigrationSql)
    const recipe = [
      { feedItemId: FEED_ITEM, dryKg: 10 },
      { feedItemId: 'feed-millet', dryKg: 5 },
    ]
    const r = await push(FARM, {
      feed_items: [
        {
          id: 'feed-millet',
          client_updated_at: iso(0),
          name: 'Millet',
          unit: 'kg',
          kind: null,
          recipe: null,
          yield_wet_kg: null,
          unit_wet_kg: null,
        },
        {
          id: 'feed-ration',
          client_updated_at: iso(0),
          name: 'Sprouted grain',
          unit: 'bucket',
          kind: 'ration',
          recipe,
          yield_wet_kg: 27,
          unit_wet_kg: 3,
        },
      ],
    })
    expect(r.rejected).toEqual([])
    expect(r.applied).toBe(2)
    const ration = (await pull(FARM)).tables.feed_items!.find((f) => f.id === 'feed-ration')!
    expect(ration).toMatchObject({ kind: 'ration', unit: 'bucket', yield_wet_kg: 27, unit_wet_kg: 3 })
    expect(ration.recipe).toEqual(recipe)
    // Editing the recipe replaces the whole array.
    await push(FARM, {
      feed_items: [{ id: 'feed-ration', client_updated_at: iso(HOUR), recipe: [{ feedItemId: FEED_ITEM, dryKg: 12 }] }],
    })
    expect((await pull(FARM)).tables.feed_items!.find((f) => f.id === 'feed-ration')!.recipe).toEqual([
      { feedItemId: FEED_ITEM, dryKg: 12 },
    ])
  })

  it('health_schedules: create_farm keeps it, [] and rows round-trip, null clears it, a worker receives it; migration 0003 is idempotent (item 8)', async () => {
    await signIn(OWNER)
    await db.exec(schedulesMigrationSql)
    const rows = [
      { id: 'x', species: 'goat', type: 'vaccine', name: 'PPR', firstDueDays: 150, basis: 'birth', repeatDays: 365 },
    ]
    // create_farm inserts the column from the uploaded row (uploadFarm sends the whole farm row).
    await db.query('select public.create_farm($1::jsonb)', [
      asJson({ id: 'farm-hs', name: 'Sched', health_schedules: rows }),
    ])
    expect((await pull('farm-hs')).tables.farms![0].health_schedules).toEqual(rows)
    await db.query('select public.create_farm($1::jsonb)', [
      asJson({ id: 'farm-hs-none', name: 'None', health_schedules: null }),
    ])
    expect((await pull('farm-hs-none')).tables.farms![0].health_schedules).toBeNull()
    // On the shared farm: saved rows reach the worker (not money), [] means "none", null means "defaults" (Reset on a phone).
    const farmRow = async () => (await pull(FARM)).tables.farms!.find((f) => f.id === FARM)!
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(HOUR), health_schedules: rows }] })).rejected,
    ).toEqual([])
    expect((await farmRow()).health_schedules).toEqual(rows)
    await signIn(WORKER)
    expect((await farmRow()).health_schedules).toEqual(rows)
    await signIn(OWNER)
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(2 * HOUR), health_schedules: [] }] })).rejected,
    ).toEqual([])
    expect((await farmRow()).health_schedules).toEqual([])
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(3 * HOUR), health_schedules: null }] })).rejected,
    ).toEqual([])
    expect((await farmRow()).health_schedules).toBeNull()
    for (const id of ['farm-hs', 'farm-hs-none']) await db.query('select public.delete_farm($1)', [id])
  })

  it('rejects rows with unknown columns, a missing id or a farm id mismatch without aborting the push', async () => {
    await signIn(OWNER)
    const r = await push(FARM, {
      pens: [
        { id: 'pen-bad', client_updated_at: iso(0), name: 'x', tagNo: 'camelCase' },
        { id: '', client_updated_at: iso(0), name: 'x' },
        { id: 'pen-3', client_updated_at: iso(0), name: 'Side pen' },
      ],
      farms: [{ id: 'other-farm', client_updated_at: iso(0), name: 'x' }],
    })
    expect(r.applied).toBe(1)
    expect(r.rejected).toEqual([
      { table: 'pens', id: 'pen-bad', reason: 'unknown columns: tagNo' },
      { table: 'pens', id: '', reason: 'missing id' },
      { table: 'farms', id: 'other-farm', reason: 'farm id mismatch' },
    ])
  })

  it('a row that fails a constraint is rejected with the Postgres error and the rest applies', async () => {
    await signIn(OWNER)
    const r = await push(FARM, {
      pens: [
        { id: 'pen-null-name', client_updated_at: iso(0), name: null },
        { id: 'pen-4', client_updated_at: iso(0), name: 'Barn' },
      ],
    })
    expect(r.applied).toBe(1)
    expect(r.rejected).toEqual([expect.objectContaining({ table: 'pens', id: 'pen-null-name' })])
    expect(r.rejected[0].reason).toMatch(/null/)
  })

  it('rejects an unknown table and a non-array table body', async () => {
    await signIn(OWNER)
    await expect(push(FARM, { farm_members: [] } as unknown as PushChanges)).rejects.toThrow(/unknown table/)
    await expect(push(FARM, { pens: {} } as unknown as PushChanges)).rejects.toThrow(/array/)
  })

  it('a soft delete pushed by the owner is applied and still pulled', async () => {
    await signIn(OWNER)
    const r = await push(FARM, {
      pens: [{ id: 'pen-4', client_updated_at: iso(HOUR), name: 'Barn', deleted_at: iso(0) }],
    })
    expect(r.applied).toBe(1)
    const res = await pull(FARM)
    const pen = res.tables.pens!.find((p) => p.id === 'pen-4')!
    expect(pen.deleted_at).not.toBeNull()
  })
})

describe('worker pull', () => {
  it('contains no money key anywhere and no hidden table', async () => {
    await signIn(WORKER)
    const res = await pull(FARM)
    for (const t of WORKER_HIDDEN_TABLES) expect(res.tables).not.toHaveProperty(t)
    const keys = allKeys(res)
    for (const k of ALL_MONEY_KEYS) expect([...keys], k).not.toContain(k)
    // Non-money data is intact.
    // animals.target_weight_kg (migration 0007) is not money, so a worker receives it (item 12).
    expect(res.tables.animals![0]).toMatchObject({ id: ANIMAL, tag_no: 'G-1', pen_id: 'pen-1', target_weight_kg: 35 })
    expect(res.tables.farms![0]).toMatchObject({ id: FARM, name: 'Hill farm (renamed)', species_weights: { goat: 1 } })
    expect(res.tables.batches![0]).toMatchObject({ id: 'batch-1', initial_count: 100 })
    expect(res.tables.batch_events![0]).toMatchObject({ id: 'be-1', count: 20, total_weight_kg: 44 })
    expect(res.tables.health_logs![0]).toMatchObject({ id: 'hl-1', name: 'Albendazole' })
    expect(res.tables.output_logs![0]).toMatchObject({ id: 'ol-1', qty: 1.5, disposition: 'sold' })
    expect(res.tables.weight_logs![0]).toMatchObject({ id: OWNER_WEIGHT_LOG, weight_kg: 18.5 })
  })
})

describe('column added by migration 0007 (animals.target_weight_kg, item 12)', () => {
  const TW_ANIMAL = 'animal-target-1'

  it('round-trips, can be cleared, and the migration is idempotent', async () => {
    // The database already has the column; applying the migration again must be a no-op.
    await db.exec(targetWeightMigrationSql)
    await signIn(OWNER)
    const added = await push(FARM, {
      animals: [
        {
          id: TW_ANIMAL,
          client_updated_at: iso(0),
          tag_no: 'G-TW',
          species: 'goat',
          sex: 'male',
          entry_date: '2026-09-01',
          entry_type: 'purchased',
          status: 'active',
          target_weight_kg: 42.5,
        },
      ],
    })
    expect(added).toMatchObject({ applied: 1, rejected: [] })
    const stored = (await pull(FARM)).tables.animals!.find((a) => a.id === TW_ANIMAL)!
    expect(stored.target_weight_kg).toBe(42.5)

    const cleared = await push(FARM, {
      animals: [{ id: TW_ANIMAL, client_updated_at: iso(HOUR), target_weight_kg: null }],
    })
    expect(cleared).toMatchObject({ applied: 1, rejected: [] })
    expect((await pull(FARM)).tables.animals!.find((a) => a.id === TW_ANIMAL)!.target_weight_kg).toBeNull()

    // It is not money, so a worker receives it like any other column.
    await push(FARM, { animals: [{ id: TW_ANIMAL, client_updated_at: iso(2 * HOUR), target_weight_kg: 42.5 }] })
    await signIn(WORKER)
    expect((await pull(FARM)).tables.animals!.find((a) => a.id === TW_ANIMAL)!.target_weight_kg).toBe(42.5)
    await signIn(OWNER)
    // Leave the shared farm with the one animal the rest of the file expects.
    await db.query('delete from public.animals where id = $1', [TW_ANIMAL])
  })
})

describe('columns added by migrations 0002 and 0003 (rations, health schedules)', () => {
  it('farms.health_schedules: [] (none) and null (defaults) round-trip distinctly; migration 0003 is idempotent', async () => {
    await db.exec(healthSchedulesMigrationSql)
    await signIn(OWNER)
    const rows = [
      {
        id: 'hs-1',
        species: 'goat',
        type: 'deworm',
        name: 'Albendazole',
        firstDueDays: 30,
        basis: 'entry',
        repeatDays: 90,
      },
    ]
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(HOUR), health_schedules: rows }] })).rejected,
    ).toEqual([])
    expect((await pull(FARM)).tables.farms![0].health_schedules).toEqual(rows)
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(2 * HOUR), health_schedules: [] }] })).rejected,
    ).toEqual([])
    expect((await pull(FARM)).tables.farms![0].health_schedules).toEqual([])
    // A worker receives them: not money. The strip list for farms is still market_rates alone.
    await signIn(WORKER)
    const farm = (await pull(FARM)).tables.farms![0]
    expect(farm.health_schedules).toEqual([])
    expect(farm).not.toHaveProperty('market_rates')
    expect(farm).toHaveProperty('species_weights')
    await signIn(OWNER)
    expect(
      (await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(3 * HOUR), health_schedules: null }] })).rejected,
    ).toEqual([])
    expect((await pull(FARM)).tables.farms![0].health_schedules).toBeNull()
    // A farm row pushed without the key leaves the stored value alone.
    await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(4 * HOUR), health_schedules: [] }] })
    await push(FARM, { farms: [{ id: FARM, client_updated_at: iso(5 * HOUR), name: 'Hill farm (renamed)' }] })
    expect((await pull(FARM)).tables.farms![0].health_schedules).toEqual([])
    // create_farm keeps [] as [] and turns null into null.
    expect(
      (
        await db.query<{ id: string }>('select public.create_farm($1::jsonb) as id', [
          asJson({ id: 'farm-hs', name: 'HS', health_schedules: [] }),
        ])
      ).rows[0].id,
    ).toBe('farm-hs')
    expect((await pull('farm-hs')).tables.farms![0].health_schedules).toEqual([])
    await db.query('select public.delete_farm($1)', ['farm-hs'])
  })

  it('the money strip list is unchanged by the new columns: nothing on feed_items, market_rates alone on farms', async () => {
    const m = await db.query<{ t: string; cols: string[] }>(
      `select t, public.money_columns(t) as cols from unnest(public.sync_tables()) t`,
    )
    const byTable = Object.fromEntries(m.rows.map((r) => [r.t, r.cols]))
    expect(byTable.farms).toEqual(['market_rates'])
    expect(byTable.feed_items).toEqual([])
    expect(byTable).toEqual(
      Object.fromEntries(
        Object.entries(MONEY_COLUMNS)
          .map(([t, c]) => [t, [...c!]])
          .concat(SYNC_TABLES.filter((t) => !(t in MONEY_COLUMNS)).map((t) => [t, []])),
      ),
    )
    await signIn(WORKER)
    const ration = (await pull(FARM)).tables.feed_items!.find((f) => f.id === 'feed-ration')!
    expect(ration).toMatchObject({ kind: 'ration', yield_wet_kg: 27, unit_wet_kg: 3 })
    expect(ration.recipe).toEqual([{ feedItemId: FEED_ITEM, dryKg: 12 }])
    const plain = (await pull(FARM)).tables.feed_items!.find((f) => f.id === FEED_ITEM)!
    expect(plain).toMatchObject({ kind: null, recipe: null, yield_wet_kg: null, unit_wet_kg: null })
  })
})

describe('worker push', () => {
  it('a feed_log with qty only (cost_at_log null) is applied with created_by = worker', async () => {
    await signIn(WORKER)
    const r = await push(FARM, {
      feed_logs: [
        {
          id: WORKER_FEED_LOG,
          client_updated_at: iso(0),
          date: '2026-09-15',
          session: 'morning',
          feed_item_id: FEED_ITEM,
          qty: 2.5,
          cost_at_log: null,
          target_type: 'animal',
          target_id: ANIMAL,
        },
      ],
    })
    expect(r).toEqual({ applied: 1, rejected: [] })
    await signIn(OWNER)
    const res = await pull(FARM)
    expect(res.tables.feed_logs).toEqual([
      expect.objectContaining({
        id: WORKER_FEED_LOG,
        qty: 2.5,
        cost_at_log: null,
        created_by: WORKER.id,
        farm_id: FARM,
      }),
    ])
  })

  it('a worker may update their own row, and a stale update is rejected', async () => {
    await signIn(WORKER)
    const stale = await push(FARM, { feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(-HOUR), qty: 9 }] })
    expect(stale).toEqual({ applied: 0, rejected: [{ table: 'feed_logs', id: WORKER_FEED_LOG, reason: 'stale' }] })
    const fresh = await push(FARM, { feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(HOUR), qty: 3 }] })
    expect(fresh).toEqual({ applied: 1, rejected: [] })
    const res = await pull(FARM)
    expect(res.tables.feed_logs![0]).toMatchObject({ id: WORKER_FEED_LOG, qty: 3, target_id: ANIMAL })
  })

  it("a health_log without cost is applied and keeps the default cost; a later cost by the owner survives the worker's edits", async () => {
    await signIn(WORKER)
    const r = await push(FARM, {
      health_logs: [
        {
          id: 'hl-worker',
          client_updated_at: iso(0),
          date: '2026-09-15',
          target_type: 'animal',
          target_id: ANIMAL,
          type: 'vaccine',
          name: 'PPR',
          next_due_date: null,
          notes: null,
        },
      ],
    })
    expect(r).toEqual({ applied: 1, rejected: [] })
    await signIn(OWNER)
    let res = await pull(FARM)
    expect(res.tables.health_logs!.find((h) => h.id === 'hl-worker')).toMatchObject({ cost: 0, created_by: WORKER.id })
    await push(FARM, { health_logs: [{ id: 'hl-worker', client_updated_at: iso(HOUR), cost: 2500 }] })
    await signIn(WORKER)
    const edit = await push(FARM, {
      health_logs: [{ id: 'hl-worker', client_updated_at: iso(2 * HOUR), notes: 'left ear', cost: null }],
    })
    expect(edit).toEqual({ applied: 1, rejected: [] })
    await signIn(OWNER)
    res = await pull(FARM)
    expect(res.tables.health_logs!.find((h) => h.id === 'hl-worker')).toMatchObject({ cost: 2500, notes: 'left ear' })
  })

  it('an animal row with purchase_price raises insufficient_privilege', async () => {
    await signIn(WORKER)
    await expect(
      push(FARM, {
        animals: [
          {
            id: 'animal-w',
            client_updated_at: iso(0),
            tag_no: 'W-1',
            species: 'goat',
            sex: 'male',
            entry_date: '2026-09-01',
            entry_type: 'born',
            purchase_price: 100,
            status: 'active',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    // Not even without the money column: animals is not a worker table.
    await expect(
      push(FARM, {
        animals: [
          {
            id: 'animal-w',
            client_updated_at: iso(0),
            tag_no: 'W-1',
            species: 'goat',
            sex: 'male',
            entry_date: '2026-09-01',
            entry_type: 'born',
            status: 'active',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    expect(await count('animals', FARM)).toBe(1)
  })

  it('an expense or a feed purchase raises insufficient_privilege', async () => {
    await signIn(WORKER)
    await expect(
      push(FARM, {
        expenses: [
          {
            id: 'exp-w',
            client_updated_at: iso(0),
            target_type: 'farm',
            category: 'other',
            amount: 1,
            period_start: '2026-09-01',
            period_end: '2026-09-30',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(
      push(FARM, {
        feed_purchases: [
          { id: 'fp-w', client_updated_at: iso(0), feed_item_id: FEED_ITEM, date: '2026-09-01', qty: 1, total_cost: 1 },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    expect(await count('expenses', FARM)).toBe(1)
    expect(await count('feed_purchases', FARM)).toBe(1)
  })

  it('a money column in a writable table raises and nothing from that push is applied', async () => {
    await signIn(WORKER)
    await expect(
      push(FARM, {
        feed_logs: [
          {
            id: 'fl-ok',
            client_updated_at: iso(0),
            date: '2026-09-15',
            session: 'noon',
            feed_item_id: FEED_ITEM,
            qty: 1,
            target_type: 'animal',
            target_id: ANIMAL,
          },
          {
            id: 'fl-money',
            client_updated_at: iso(0),
            date: '2026-09-15',
            session: 'noon',
            feed_item_id: FEED_ITEM,
            qty: 1,
            cost_at_log: 100,
            target_type: 'animal',
            target_id: ANIMAL,
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(
      push(FARM, {
        output_logs: [
          {
            id: 'ol-w',
            client_updated_at: iso(0),
            date: '2026-09-15',
            target_type: 'animal',
            target_id: ANIMAL,
            type: 'milk',
            qty: 1,
            unit: 'litre',
            price_per_unit: 10,
            disposition: 'sold',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(
      push(FARM, {
        batch_events: [
          {
            id: 'be-w',
            client_updated_at: iso(0),
            batch_id: 'batch-1',
            date: '2026-09-15',
            type: 'sold',
            count: 1,
            price: 10,
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    const r = await db.query<{ n: number }>(
      `select count(*)::int as n from public.feed_logs where id in ('fl-ok', 'fl-money')`,
    )
    expect(r.rows[0].n).toBe(0)
  })

  it('a row with deleted_at set is rejected, never applied', async () => {
    await signIn(WORKER)
    const r = await push(FARM, {
      feed_logs: [
        { id: WORKER_FEED_LOG, client_updated_at: iso(3 * HOUR), deleted_at: iso(0) },
        {
          id: 'fl-new-deleted',
          client_updated_at: iso(0),
          date: '2026-09-15',
          session: 'evening',
          feed_item_id: FEED_ITEM,
          qty: 1,
          target_type: 'animal',
          target_id: ANIMAL,
          deleted_at: iso(0),
        },
      ],
    })
    expect(r).toEqual({
      applied: 0,
      rejected: [
        { table: 'feed_logs', id: WORKER_FEED_LOG, reason: 'workers cannot delete' },
        { table: 'feed_logs', id: 'fl-new-deleted', reason: 'workers cannot delete' },
      ],
    })
    const res = await pull(FARM)
    expect(res.tables.feed_logs!.map((f) => [f.id, f.deleted_at])).toEqual([[WORKER_FEED_LOG, null]])
  })

  it('updating an owner-created weight_log is rejected', async () => {
    await signIn(WORKER)
    const r = await push(FARM, { weight_logs: [{ id: OWNER_WEIGHT_LOG, client_updated_at: iso(HOUR), weight_kg: 99 }] })
    expect(r).toEqual({
      applied: 0,
      rejected: [{ table: 'weight_logs', id: OWNER_WEIGHT_LOG, reason: 'not created by caller' }],
    })
    await signIn(OWNER)
    const res = await pull(FARM)
    expect(res.tables.weight_logs![0]).toMatchObject({ id: OWNER_WEIGHT_LOG, weight_kg: 18.5, created_by: OWNER.id })
  })

  it('a worker may add a weight log, a pen move and a batch count event without a price', async () => {
    await signIn(WORKER)
    const r = await push(FARM, {
      weight_logs: [
        {
          id: 'wl-w',
          client_updated_at: iso(0),
          date: '2026-09-15',
          target_type: 'animal',
          target_id: ANIMAL,
          weight_kg: 19.2,
          method: 'estimate',
        },
      ],
      pen_moves: [
        {
          id: 'pm-w',
          client_updated_at: iso(0),
          target_type: 'animal',
          target_id: ANIMAL,
          date: '2026-09-15',
          from_pen_id: 'pen-1',
          pen_id: 'pen-2',
        },
      ],
      batch_events: [
        {
          id: 'be-w2',
          client_updated_at: iso(0),
          batch_id: 'batch-1',
          date: '2026-09-15',
          type: 'died',
          count: 2,
          price: null,
        },
      ],
    })
    expect(r).toEqual({ applied: 3, rejected: [] })
  })

  it('a worker cannot invite, list members, remove members or delete the farm', async () => {
    await signIn(WORKER)
    await expect(db.query(`select public.invite_member($1, 'z@x.test', 'worker')`, [FARM])).rejects.toThrow(
      INSUFFICIENT_PRIVILEGE,
    )
    await expect(db.query('select public.list_members($1)', [FARM])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(db.query('select public.remove_member($1, $2::uuid)', [FARM, OWNER.id])).rejects.toThrow(
      INSUFFICIENT_PRIVILEGE,
    )
    await expect(db.query('select public.delete_farm($1)', [FARM])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    expect(await count('farms', FARM)).toBe(1)
  })
})

describe('last writer wins', () => {
  it('a stale push is not applied, a newer one is', async () => {
    await signIn(OWNER)
    const v1 = await push(FARM, { animals: [{ id: ANIMAL, client_updated_at: iso(0), notes: 'v1' }] })
    expect(v1).toEqual({ applied: 1, rejected: [] })
    const stored = (await pull(FARM)).tables.animals![0]
    expect(stored.notes).toBe('v1')

    const stale = await push(FARM, { animals: [{ id: ANIMAL, client_updated_at: iso(-HOUR), notes: 'old phone' }] })
    expect(stale).toEqual({ applied: 0, rejected: [{ table: 'animals', id: ANIMAL, reason: 'stale' }] })
    const equal = await push(FARM, {
      animals: [{ id: ANIMAL, client_updated_at: stored.updated_at, notes: 'same time' }],
    })
    expect(equal.rejected[0].reason).toBe('stale')
    const missing = await push(FARM, { animals: [{ id: ANIMAL, notes: 'no clock' } as never] })
    expect(missing.rejected[0].reason).toBe('missing client_updated_at')
    expect((await pull(FARM)).tables.animals![0].notes).toBe('v1')

    const newer = await push(FARM, { animals: [{ id: ANIMAL, client_updated_at: iso(HOUR), notes: 'v2' }] })
    expect(newer).toEqual({ applied: 1, rejected: [] })
    const after = (await pull(FARM)).tables.animals![0]
    expect(after.notes).toBe('v2')
    expect(after.purchase_price).toBe(850000) // untouched by a partial row
    expect(new Date(after.updated_at).getTime()).toBeGreaterThan(new Date(stored.updated_at).getTime())
  })

  it('a new row without client_updated_at is inserted', async () => {
    await signIn(OWNER)
    const r = await push(FARM, { pens: [{ id: 'pen-noclock', name: 'Loft' } as never] })
    expect(r).toEqual({ applied: 1, rejected: [] })
  })
})

describe('a soft delete is final (tombstone)', () => {
  it('an edit that lands after the delete, without deleted_at, is rejected as deleted on every phone', async () => {
    // The owner's phone deletes the worker's feed log.
    await signIn(OWNER)
    const del = await push(FARM, {
      feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(4 * HOUR), deleted_at: iso(4 * HOUR) }],
    })
    expect(del).toEqual({ applied: 1, rejected: [] })
    // The worker, offline all along, still holds the live row, edits it and pushes with a newer stamp.
    await signIn(WORKER)
    const byWorker = await push(FARM, {
      feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(5 * HOUR), qty: 7, deleted_at: null }],
    })
    expect(byWorker).toEqual({ applied: 0, rejected: [{ table: 'feed_logs', id: WORKER_FEED_LOG, reason: 'deleted' }] })
    // The owner's second phone, same story, with the deleted_at key absent altogether.
    await signIn(OWNER)
    const byOwner = await push(FARM, { feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(5 * HOUR), qty: 8 }] })
    expect(byOwner).toEqual({ applied: 0, rejected: [{ table: 'feed_logs', id: WORKER_FEED_LOG, reason: 'deleted' }] })
    const row = (await pull(FARM)).tables.feed_logs!.find((f) => f.id === WORKER_FEED_LOG)!
    expect(row.deleted_at).not.toBeNull()
    expect(row.qty).toBe(3)
    // A row that keeps its tombstone still follows last-writer-wins.
    const keep = await push(FARM, {
      feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(6 * HOUR), qty: 4, deleted_at: iso(4 * HOUR) }],
    })
    expect(keep).toEqual({ applied: 1, rejected: [] })
    const after = (await pull(FARM)).tables.feed_logs!.find((f) => f.id === WORKER_FEED_LOG)!
    expect(after).toMatchObject({ qty: 4 })
    expect(after.deleted_at).not.toBeNull()
  })

  it('migration 0004 is idempotent and keeps the rule', async () => {
    await db.exec(deleteWinsMigrationSql)
    await signIn(OWNER)
    const again = await push(FARM, { feed_logs: [{ id: WORKER_FEED_LOG, client_updated_at: iso(7 * HOUR), qty: 9 }] })
    expect(again.rejected).toEqual([{ table: 'feed_logs', id: WORKER_FEED_LOG, reason: 'deleted' }])
  })
})

describe('keep-alive ping (migration 0005)', () => {
  it('ping() answers ok for a signed-out caller and the migration is idempotent', async () => {
    await db.query(`select set_config('app.user_id', '', false)`)
    const r = await db.query<{ r: string }>('select public.ping() as r')
    expect(r.rows[0].r).toBe('ok')
    await db.exec(pingMigrationSql)
    const again = await db.query<{ r: string }>('select public.ping() as r')
    expect(again.rows[0].r).toBe('ok')
  })
})

describe('two owners, duplicate ids, repeated invites', () => {
  it('create_farm with an id that already exists is refused for the owner and for anyone else (no hijack)', async () => {
    await signIn(STRANGER)
    await expect(
      db.query('select public.create_farm($1::jsonb)', [asJson({ id: FARM, name: 'mine now' })]),
    ).rejects.toThrow(/already exists/)
    expect(await myFarms()).toEqual([])
    await signIn(OWNER)
    expect((await pull(FARM)).tables.farms![0].name).toBe('Hill farm (renamed)')
  })

  it('an invite with role owner makes a second owner who can write money; accept_invites again is a no-op', async () => {
    await signIn(OWNER)
    await db.query(`select public.invite_member($1, $2, 'owner')`, [FARM, STRANGER.email])
    await signIn(STRANGER)
    expect((await db.query<{ n: number }>('select public.accept_invites() as n')).rows[0].n).toBe(1)
    expect((await db.query<{ n: number }>('select public.accept_invites() as n')).rows[0].n).toBe(0)
    expect(await myFarms()).toEqual([expect.objectContaining({ farm_id: FARM, role: 'owner' })])
    const r = await push(FARM, {
      expenses: [
        {
          id: 'exp-2',
          client_updated_at: iso(0),
          target_type: 'farm',
          category: 'rent',
          amount: 100,
          period_start: '2026-09-01',
          period_end: '2026-09-30',
        },
      ],
    })
    expect(r).toEqual({ applied: 1, rejected: [] })
    // Re-inviting the second owner as a worker does not downgrade them.
    await signIn(OWNER)
    await db.query(`select public.invite_member($1, $2, 'worker')`, [FARM, STRANGER.email])
    await signIn(STRANGER)
    await db.query('select public.accept_invites()')
    expect((await db.query<{ r: string }>('select public.my_role($1) as r', [FARM])).rows[0].r).toBe('owner')
  })

  it('design gap: the second owner may remove the founding owner (no last-owner protection)', async () => {
    await signIn(STRANGER)
    await db.query('select public.remove_member($1, $2::uuid)', [FARM, OWNER.id])
    await signIn(OWNER)
    expect(await myFarms()).toEqual([])
    await expect(pull(FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    // Put things back for the tests below: the second owner invites the founder back and leaves.
    await signIn(STRANGER)
    await db.query(`select public.invite_member($1, $2, 'owner')`, [FARM, OWNER.email])
    await signIn(OWNER)
    await db.query('select public.accept_invites()')
    expect((await db.query<{ r: string }>('select public.my_role($1) as r', [FARM])).rows[0].r).toBe('owner')
    await db.query('select public.remove_member($1, $2::uuid)', [FARM, STRANGER.id])
    await signIn(STRANGER)
    expect(await myFarms()).toEqual([])
  })
})

describe('membership changes and deletion', () => {
  it('remove_member: the worker can no longer pull or push', async () => {
    await signIn(OWNER)
    await expect(db.query('select public.remove_member($1, $2::uuid)', [FARM, OWNER.id])).rejects.toThrow(/delete_farm/)
    await db.query('select public.remove_member($1, $2::uuid)', [FARM, WORKER.id])
    await signIn(WORKER)
    expect(await myFarms()).toEqual([])
    await expect(pull(FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(push(FARM, { feed_logs: [] })).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    // The worker's rows stay in the farm.
    await signIn(OWNER)
    expect((await pull(FARM)).tables.feed_logs!.map((f) => f.id)).toEqual([WORKER_FEED_LOG])
  })

  it('delete_farm removes every row, member and invite', async () => {
    await signIn(OWNER)
    await db.query(`select public.invite_member($1, 'pending@x.test', 'worker')`, [FARM])
    await db.query('select public.delete_farm($1)', [FARM])
    for (const t of [
      'farms',
      'pens',
      'animals',
      'batches',
      'batch_events',
      'feed_items',
      'feed_purchases',
      'feed_logs',
      'weight_logs',
      'output_logs',
      'health_logs',
      'expenses',
      'breedings',
      'pen_moves',
      'products',
      'product_logs',
      'farm_members',
      'farm_invites',
    ]) {
      expect(await count(t, FARM), t).toBe(0)
    }
    expect(await myFarms()).toEqual([])
    await expect(pull(FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
  })
})

describe('row-level security (defence in depth)', () => {
  // PGlite runs as a superuser, which bypasses RLS, so this only proves the
  // policies exist on every synced table. Their effect is verified on Supabase.
  it('every synced table has RLS enabled with the four owner policies', async () => {
    const r = await db.query<{ tablename: string; rowsecurity: boolean; policies: number }>(
      `
      select c.tablename, c.rowsecurity, (select count(*)::int from pg_policies p where p.tablename = c.tablename) as policies
      from pg_tables c where c.schemaname = 'public' and c.tablename = any($1)`,
      [SYNC_TABLES as unknown as string[]],
    )
    expect(r.rows).toHaveLength(SYNC_TABLES.length)
    for (const row of r.rows) {
      expect(row.rowsecurity, row.tablename).toBe(true)
      expect(row.policies, row.tablename).toBe(4)
    }
  })

  it('leaves no table in the schema without RLS, whatever it is for', async () => {
    // The synced tables above are not the whole schema: memberships, invites, the deprecated
    // phase-3 backup and the crash reports of migration 0009 are here too, and a new table
    // added without a policy would otherwise be readable by every signed-in account.
    const r = await db.query<{ tablename: string; rowsecurity: boolean; policies: number }>(`
      select c.tablename, c.rowsecurity, (select count(*)::int from pg_policies p where p.tablename = c.tablename) as policies
      from pg_tables c where c.schemaname = 'public' order by 1`)
    expect(r.rows.length).toBeGreaterThan(SYNC_TABLES.length)
    for (const row of r.rows) {
      expect(row.rowsecurity, row.tablename).toBe(true)
      expect(row.policies, `${row.tablename} has RLS on but no policy: it would deny everyone`).toBeGreaterThan(0)
    }
    expect(r.rows.map((x) => x.tablename)).toContain('error_reports')
  })

  it('the phase-3 farm_backups table is still there', async () => {
    const r = await db.query(`select 1 from public.farm_backups`)
    expect(r.rows).toEqual([])
  })
})

/** What a database looks like, facet by facet, in a shape that diffs readably. */
async function catalog(pg: PGlite): Promise<Record<string, unknown[]>> {
  const q = async (sql: string) => (await pg.query<Record<string, unknown>>(sql)).rows
  return {
    // Ordinal positions are left out: `add column` appends, so a migrated table may order its columns differently.
    columns:
      await q(`select table_name, column_name, data_type, udt_name, is_nullable, column_default, character_maximum_length
                      from information_schema.columns where table_schema = 'public' order by table_name, column_name`),
    tables: await q(`select relname, relrowsecurity, relforcerowsecurity from pg_class
                     where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`),
    constraints:
      await q(`select conrelid::regclass::text as "table", conname, contype, pg_get_constraintdef(oid) as definition
                          from pg_constraint where connamespace = 'public'::regnamespace order by 1, 2`),
    indexes: await q(`select tablename, indexname, indexdef from pg_indexes where schemaname = 'public' order by 1, 2`),
    triggers:
      await q(`select event_object_table, trigger_name, action_timing, event_manipulation, action_orientation, action_statement
                       from information_schema.triggers where trigger_schema = 'public' order by 1, 2, 4`),
    policies: await q(
      `select tablename, policyname, permissive, roles::text, cmd, qual, with_check from pg_policies where schemaname = 'public' order by 1, 2`,
    ),
    functions:
      await q(`select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as signature, pg_get_functiondef(p.oid) as definition
                        from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 1`),
    tableGrants: await q(`select grantee, table_name, privilege_type from information_schema.role_table_grants
                          where table_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`),
    routineGrants: await q(`select grantee, routine_name, privilege_type from information_schema.role_routine_grants
                            where routine_schema = 'public' and grantee in ('anon', 'authenticated') order by 1, 2, 3`),
    schemaGrants: await q(`select grantee, privilege_type from information_schema.role_usage_grants
                           where object_schema = 'public' and object_type = 'SCHEMA' and grantee in ('anon', 'authenticated') order by 1, 2`),
    defaultPrivileges:
      await q(`select defaclrole::regrole::text as "role", defaclobjtype as kind, defaclacl::text as acl
                                from pg_default_acl where defaclnamespace = 'public'::regnamespace order by 1, 2`),
  }
}

describe('migrations are the single source of truth for the cloud schema (item 11)', () => {
  it('the migrations are numbered 0001.. without a gap, 0001_initial.sql first', () => {
    const names = MIGRATIONS.map(([name]) => name)
    expect(names[0]).toBe('0001_initial.sql')
    names.forEach((name, i) =>
      expect(name, `migration ${i + 1}`).toMatch(new RegExp(`^${String(i + 1).padStart(4, '0')}_[a-z0-9_]+\\.sql$`)),
    )
    expect(names.length).toBeGreaterThanOrEqual(6)
  })

  it('schema.sql + functions.sql + grants.sql (the readable snapshot) build exactly the database the migrations build', async () => {
    const fromMigrations = new PGlite()
    const fromSnapshot = new PGlite()
    try {
      await fromMigrations.exec(AUTH_STUB)
      await applyMigrations(fromMigrations)
      await fromSnapshot.exec(AUTH_STUB)
      await fromSnapshot.exec(schemaSql)
      await fromSnapshot.exec(functionsSql)
      await fromSnapshot.exec(grantsSql)
      const migrated = await catalog(fromMigrations)
      const snapshot = await catalog(fromSnapshot)
      // Facet by facet, so a failure names what drifted (a column, a function body, a grant).
      for (const facet of Object.keys(migrated)) expect(snapshot[facet], facet).toEqual(migrated[facet])
      // Sanity: the comparison looked at the real thing.
      expect(migrated.tables.map((t) => (t as { relname: string }).relname)).toContain('feed_items')
      expect(migrated.functions.map((f) => (f as { signature: string }).signature)).toContain(
        'push_changes(p_farm_id text, p_changes jsonb)',
      )
      expect(migrated.routineGrants).toContainEqual({
        grantee: 'anon',
        routine_name: 'ping',
        privilege_type: 'EXECUTE',
      })
      expect(migrated.policies.length).toBeGreaterThan(50)
    } finally {
      await fromMigrations.close()
      await fromSnapshot.close()
    }
  }, 120_000)
})

/**
 * Its own farm, because the describe above deletes FARM: this block runs last and starts from
 * a farm of its own with the same owner and worker, so its order in the file does not matter.
 */
describe('crops (migration 0011)', () => {
  const CROP_FARM = 'farm-crop'
  const LOT = 'crop-lot-1'
  const PLOT = 'plot-1'
  const CROP = 'crop-groundnut'

  beforeAll(async () => {
    await signIn(OWNER)
    await db.query('select public.create_farm($1::jsonb) as id', [
      asJson({ id: CROP_FARM, name: 'Crop farm', keeps: 'both' }),
    ])
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'worker')`, [
      CROP_FARM,
      WORKER.id,
    ])
  })

  it('crop_types is a synced table a worker reads but cannot write', async () => {
    await signIn(OWNER)
    expect(
      (
        await push(CROP_FARM, {
          crop_types: [
            {
              id: CROP,
              client_updated_at: iso(HOUR),
              name: 'Groundnut',
              name_ta: 'நிலக்கடலை',
              shape: 'season',
              unit: 'kg',
              stages: ['sown', 'flowering'],
              schedules: [{ id: 'r1', kind: 'apply', category: 'fertilizer', name: 'Top dressing', firstDueDays: 25 }],
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    const mine = (await pull(CROP_FARM)).tables.crop_types![0]
    expect(mine).toMatchObject({ id: CROP, name: 'Groundnut', name_ta: 'நிலக்கடலை', shape: 'season', unit: 'kg' })
    expect(mine.stages).toEqual(['sown', 'flowering'])

    // A worker sees the crop (they log its harvest) but may not define one: crop_types is not
    // worker-writable, so the whole push is refused before any row is applied.
    await signIn(WORKER)
    expect((await pull(CROP_FARM)).tables.crop_types![0]).toMatchObject({ id: CROP, unit: 'kg' })
    await expect(
      push(CROP_FARM, { crop_types: [{ id: 'crop-sneak', client_updated_at: iso(HOUR), name: 'Sneak', unit: 'kg' }] }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OWNER)
    expect((await pull(CROP_FARM)).tables.crop_types!.map((c) => c.id)).toEqual([CROP])
  })

  it('a plot, a crop lot and a harvest carry their new columns; the worker gets the harvest and never its price', async () => {
    await signIn(OWNER)
    expect(
      (
        await push(CROP_FARM, {
          farms: [{ id: CROP_FARM, client_updated_at: iso(6 * HOUR), keeps: 'both' }],
          pens: [
            { id: PLOT, client_updated_at: iso(HOUR), name: 'North field', kind: 'plot', area: 2, area_unit: 'acre' },
          ],
          batches: [
            {
              id: LOT,
              client_updated_at: iso(HOUR),
              name: 'Groundnut 2026',
              species: 'crop',
              entry_date: '2026-06-01',
              initial_count: 1,
              purchase_price: 350000,
              pen_id: PLOT,
              status: 'active',
              kind: 'crop',
              crop_type_id: CROP,
              area_planted: 2,
              area_unit: 'acre',
              stage_dates: { sown: '2026-06-01' },
            },
          ],
          output_logs: [
            {
              id: 'harvest-1',
              client_updated_at: iso(HOUR),
              date: '2026-09-18',
              target_type: 'batch',
              target_id: LOT,
              type: 'harvest',
              qty: 800,
              unit: 'kg',
              price_per_unit: 6000,
              disposition: 'sold',
            },
          ],
        })
      ).rejected,
    ).toEqual([])

    const owner = await pull(CROP_FARM)
    expect(owner.tables.farms![0].keeps).toBe('both')
    expect(owner.tables.pens!.find((p) => p.id === PLOT)).toMatchObject({ kind: 'plot', area: 2, area_unit: 'acre' })
    const lot = owner.tables.batches!.find((b) => b.id === LOT)!
    expect(lot).toMatchObject({ kind: 'crop', crop_type_id: CROP, area_planted: 2, purchase_price: 350000 })
    expect(lot.stage_dates).toEqual({ sown: '2026-06-01' })
    expect(owner.tables.output_logs!.find((o) => o.id === 'harvest-1')).toMatchObject({
      type: 'harvest',
      unit: 'kg',
      qty: 800,
      price_per_unit: 6000,
    })

    // The worker: every crop column except the money that was already money.
    await signIn(WORKER)
    const asWorker = await pull(CROP_FARM)
    expect(asWorker.tables.farms![0].keeps).toBe('both')
    expect(asWorker.tables.pens!.find((p) => p.id === PLOT)).toMatchObject({ kind: 'plot', area: 2 })
    const workerLot = asWorker.tables.batches!.find((b) => b.id === LOT)!
    expect(workerLot).toMatchObject({ kind: 'crop', crop_type_id: CROP, area_planted: 2 })
    expect(workerLot).not.toHaveProperty('purchase_price')
    const workerHarvest = asWorker.tables.output_logs!.find((o) => o.id === 'harvest-1')!
    expect(workerHarvest).toMatchObject({ type: 'harvest', qty: 800, unit: 'kg' })
    expect(workerHarvest).not.toHaveProperty('price_per_unit')

    // A worker logs a harvest of their own, and may not price it.
    expect(
      (
        await push(CROP_FARM, {
          output_logs: [
            {
              id: 'harvest-worker',
              client_updated_at: iso(2 * HOUR),
              date: '2026-09-19',
              target_type: 'batch',
              target_id: LOT,
              type: 'harvest',
              qty: 120,
              unit: 'kg',
              disposition: 'home',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    await expect(
      push(CROP_FARM, {
        output_logs: [
          {
            id: 'harvest-worker',
            client_updated_at: iso(3 * HOUR),
            date: '2026-09-19',
            target_type: 'batch',
            target_id: LOT,
            type: 'harvest',
            qty: 120,
            unit: 'kg',
            price_per_unit: 6000,
            disposition: 'sold',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OWNER)
    expect(
      (await pull(CROP_FARM)).tables.output_logs!.find((o) => o.id === 'harvest-worker')!.price_per_unit,
    ).toBeNull()
  })

  it('create_farm carries what the farm keeps, and migration 0011 is idempotent', async () => {
    await signIn(OWNER)
    expect(
      (
        await db.query<{ id: string }>('select public.create_farm($1::jsonb) as id', [
          asJson({ id: 'farm-crops', name: 'Crop farm', keeps: 'crops' }),
        ])
      ).rows[0].id,
    ).toBe('farm-crops')
    expect((await pull('farm-crops')).tables.farms![0].keeps).toBe('crops')
    await db.query('select public.delete_farm($1)', ['farm-crops'])
    // A farm made before item 15 says nothing, which the app reads as 'animals'.
    expect((await pull(CROP_FARM)).tables.farms![0]).toHaveProperty('keeps')
    await db.exec(cropsMigrationSql)
    await db.exec(cropsMigrationSql)
    expect((await pull(CROP_FARM)).tables.crop_types!.map((c) => c.id)).toEqual([CROP])
  })
})

/**
 * Standing crops (migration 0012). The columns are few; what matters is that a palm reaches a
 * worker's phone whole — they climb it and count what comes down — and that the price does not.
 */
describe('standing crops (migration 0012)', () => {
  const STAND_FARM = 'farm-grove'
  const COCONUT = 'crop-coconut'
  const GROVE = 'grove-1'
  const PALM = 'palm-1'
  const PLOT = 'plot-grove'

  beforeAll(async () => {
    await signIn(OWNER)
    await db.query('select public.create_farm($1::jsonb) as id', [
      asJson({ id: STAND_FARM, name: 'Grove farm', keeps: 'crops' }),
    ])
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'worker')`, [
      STAND_FARM,
      WORKER.id,
    ])
  })

  it('a crop type carries its sale grades, and a grove and a tagged palm carry their bearing date', async () => {
    await signIn(OWNER)
    const grades = [
      { id: 'g-nut', name: 'Nuts', nameTa: 'தேங்காய்', unit: 'nos' },
      { id: 'g-tender', name: 'Tender nuts', nameTa: 'இளநீர்', unit: 'nos' },
      { id: 'g-copra', name: 'Copra', nameTa: 'கொப்பரை', unit: 'kg' },
    ]
    expect(
      (
        await push(STAND_FARM, {
          crop_types: [
            {
              id: COCONUT,
              client_updated_at: iso(HOUR),
              name: 'Coconut',
              name_ta: 'தென்னை',
              shape: 'standing',
              unit: 'nos',
              grades,
            },
          ],
          pens: [{ id: PLOT, client_updated_at: iso(HOUR), name: 'Thottam', kind: 'plot', area: 1, area_unit: 'acre' }],
          batches: [
            {
              id: GROVE,
              client_updated_at: iso(HOUR),
              name: 'North grove',
              species: 'crop',
              entry_date: '2018-06-01',
              initial_count: 60,
              purchase_price: 4500000,
              pen_id: PLOT,
              status: 'active',
              kind: 'grove',
              crop_type_id: COCONUT,
              bearing_from: '2024-06-01',
            },
          ],
          animals: [
            {
              id: PALM,
              client_updated_at: iso(HOUR),
              tag_no: 'P-01',
              species: 'tree',
              sex: 'female',
              entry_date: '2018-06-01',
              entry_type: 'purchased',
              purchase_price: 75000,
              pen_id: PLOT,
              status: 'active',
              kind: 'tree',
              crop_type_id: COCONUT,
              bearing_from: '2024-06-01',
              breed: 'Chowghat Orange Dwarf',
            },
          ],
        })
      ).rejected,
    ).toEqual([])

    const owner = await pull(STAND_FARM)
    expect(owner.tables.crop_types![0]).toMatchObject({ shape: 'standing', unit: 'nos' })
    expect(owner.tables.crop_types![0].grades).toEqual(grades)
    expect(owner.tables.batches![0]).toMatchObject({ kind: 'grove', bearing_from: '2024-06-01', initial_count: 60 })
    expect(owner.tables.animals![0]).toMatchObject({
      kind: 'tree',
      species: 'tree',
      crop_type_id: COCONUT,
      bearing_from: '2024-06-01',
      purchase_price: 75000,
    })
  })

  it('a worker climbs the palm: they get every column of it except what it cost', async () => {
    await signIn(WORKER)
    const res = await pull(STAND_FARM)
    const palm = res.tables.animals![0]
    expect(palm).toMatchObject({ kind: 'tree', crop_type_id: COCONUT, bearing_from: '2024-06-01' })
    expect(palm).not.toHaveProperty('purchase_price')
    const grove = res.tables.batches![0]
    expect(grove).toMatchObject({ kind: 'grove', bearing_from: '2024-06-01' })
    expect(grove).not.toHaveProperty('purchase_price')
    // The grades reach them too: a worker records that the round was tender nuts, not what it fetched.
    expect(res.tables.crop_types![0].grades).toHaveLength(3)
  })

  it('a harvest round carries its grade, and a worker may not price it', async () => {
    await signIn(WORKER)
    expect(
      (
        await push(STAND_FARM, {
          output_logs: [
            {
              id: 'round-1',
              client_updated_at: iso(HOUR),
              date: '2026-09-10',
              target_type: 'batch',
              target_id: GROVE,
              type: 'harvest',
              qty: 1800,
              unit: 'nos',
              grade: 'g-nut',
              disposition: 'stored',
            },
            {
              id: 'round-palm',
              client_updated_at: iso(HOUR),
              date: '2026-09-10',
              target_type: 'animal',
              target_id: PALM,
              type: 'harvest',
              qty: 42,
              unit: 'nos',
              grade: 'g-nut',
              disposition: 'stored',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    await expect(
      push(STAND_FARM, {
        output_logs: [
          {
            id: 'round-2',
            client_updated_at: iso(2 * HOUR),
            date: '2026-09-11',
            target_type: 'batch',
            target_id: GROVE,
            type: 'harvest',
            qty: 90,
            unit: 'kg',
            grade: 'g-copra',
            price_per_unit: 13000,
            disposition: 'sold',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)

    // The owner prices the copra, in its own unit, on the same grove.
    await signIn(OWNER)
    expect(
      (
        await push(STAND_FARM, {
          output_logs: [
            {
              id: 'round-2',
              client_updated_at: iso(3 * HOUR),
              date: '2026-09-11',
              target_type: 'batch',
              target_id: GROVE,
              type: 'harvest',
              qty: 90,
              unit: 'kg',
              grade: 'g-copra',
              price_per_unit: 13000,
              disposition: 'sold',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    const rounds = (await pull(STAND_FARM)).tables.output_logs!
    expect(rounds.find((o) => o.id === 'round-1')).toMatchObject({ grade: 'g-nut', unit: 'nos', qty: 1800 })
    expect(rounds.find((o) => o.id === 'round-palm')).toMatchObject({ target_type: 'animal', grade: 'g-nut' })
    expect(rounds.find((o) => o.id === 'round-2')).toMatchObject({
      grade: 'g-copra',
      unit: 'kg',
      price_per_unit: 13000,
    })
    await signIn(WORKER)
    expect((await pull(STAND_FARM)).tables.output_logs!.find((o) => o.id === 'round-2')).not.toHaveProperty(
      'price_per_unit',
    )
    await signIn(OWNER)
  })

  it('migration 0012 is idempotent', async () => {
    await db.exec(standingMigrationSql)
    await db.exec(standingMigrationSql)
    expect((await pull(STAND_FARM)).tables.batches![0]).toMatchObject({ kind: 'grove' })
  })
})

/**
 * Fodder (migration 0013): one column, and the thing it must never carry. The link from a crop
 * to the feed item its cuttings become reaches every phone; the price of those cuttings exists
 * on none of them, because it is worked out from the expenses a worker never holds.
 */
describe('fodder and the loop (migration 0013)', () => {
  const FODDER_FARM = 'farm-fodder'
  const CO4 = 'crop-co4'
  const GRASS = 'feed-grass'
  const LOT = 'lot-co4'

  beforeAll(async () => {
    await signIn(OWNER)
    await db.query('select public.create_farm($1::jsonb) as id', [
      asJson({ id: FODDER_FARM, name: 'Grass', keeps: 'both' }),
    ])
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'worker')`, [
      FODDER_FARM,
      WORKER.id,
    ])
  })

  it('a fodder crop carries the feed item its cuttings go into, and a worker sees the link', async () => {
    await signIn(OWNER)
    expect(
      (
        await push(FODDER_FARM, {
          feed_items: [{ id: GRASS, client_updated_at: iso(HOUR), name: 'CO-4 grass', unit: 'kg' }],
          crop_types: [
            {
              id: CO4,
              client_updated_at: iso(HOUR),
              name: 'CO-4 grass',
              shape: 'fodder',
              unit: 'kg',
              feed_item_id: GRASS,
            },
          ],
          batches: [
            {
              id: LOT,
              client_updated_at: iso(HOUR),
              name: 'Grass plot',
              species: 'crop',
              entry_date: '2026-01-10',
              initial_count: 1,
              purchase_price: 400000,
              status: 'active',
              kind: 'crop',
              crop_type_id: CO4,
              area_planted: 2,
              area_unit: 'acre',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    await signIn(WORKER)
    const res = await pull(FODDER_FARM)
    expect(res.tables.crop_types![0]).toMatchObject({ shape: 'fodder', feed_item_id: GRASS })
    expect(res.tables.batches![0]).not.toHaveProperty('purchase_price')
  })

  it('a worker logs a cutting fed back and no price travels with it, or can', async () => {
    await signIn(WORKER)
    expect(
      (
        await push(FODDER_FARM, {
          output_logs: [
            {
              id: 'cut-1',
              client_updated_at: iso(HOUR),
              date: '2026-03-01',
              target_type: 'batch',
              target_id: LOT,
              type: 'harvest',
              qty: 150,
              unit: 'kg',
              disposition: 'fed_back',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    await expect(
      push(FODDER_FARM, {
        output_logs: [
          {
            id: 'cut-1',
            client_updated_at: iso(2 * HOUR),
            date: '2026-03-01',
            target_type: 'batch',
            target_id: LOT,
            type: 'harvest',
            qty: 150,
            unit: 'kg',
            price_per_unit: 300,
            disposition: 'fed_back',
          },
        ],
      }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    // The cutting is stock on every phone; the purchase it stands for is a row on none of them.
    await signIn(OWNER)
    const res = await pull(FODDER_FARM)
    expect(res.tables.output_logs!.find((o) => o.id === 'cut-1')).toMatchObject({ disposition: 'fed_back', qty: 150 })
    expect(res.tables.feed_purchases).toEqual([])
    // Feed purchases stay a table a worker never receives, so nothing about the grass's cost can leak that way.
    await signIn(WORKER)
    expect((await pull(FODDER_FARM)).tables).not.toHaveProperty('feed_purchases')
    await signIn(OWNER)
  })

  it('migration 0013 is idempotent', async () => {
    await db.exec(fodderMigrationSql)
    await db.exec(fodderMigrationSql)
    expect((await pull(FODDER_FARM)).tables.crop_types![0].feed_item_id).toBe(GRASS)
  })
})

describe('feed spoilage (migration 0014)', () => {
  const FARM = 'farm-fodder'
  it('a worker logs feed that spoiled, flag and all, and it is not money', async () => {
    await db.exec(spoilageMigrationSql)
    await db.exec(spoilageMigrationSql)
    await signIn(WORKER)
    expect(
      (
        await push(FARM, {
          feed_logs: [
            {
              id: 'fl-spoiled',
              client_updated_at: iso(HOUR),
              date: '2026-03-02',
              session: 'morning',
              feed_item_id: 'feed-grass',
              qty: 20,
              target_type: 'batch',
              target_id: 'lot-co4',
              wasted: true,
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    expect((await pull(FARM)).tables.feed_logs!.find((l) => l.id === 'fl-spoiled')).toMatchObject({
      wasted: true,
      qty: 20,
    })
    await signIn(OWNER)
  })
})

describe('leaving a farm, and pulling in pages (migration 0015)', () => {
  const LEAVE_FARM = 'farm-leave'
  // The owner of the earlier blocks already owns the three farms the quota allows, so the
  // stranger founds this one and the owner joins it later as a second owner.
  beforeAll(async () => {
    await db.exec(leaveMigrationSql)
    await db.exec(leaveMigrationSql)
    await signIn(STRANGER)
    await db.query('select public.create_farm($1::jsonb) as id', [asJson({ id: LEAVE_FARM, name: 'Leaving' })])
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'worker')`, [
      LEAVE_FARM,
      WORKER.id,
    ])
  })

  it('a worker leaves and is a member no more; a stranger cannot leave what they never joined', async () => {
    await signIn(WORKER)
    expect((await pull(LEAVE_FARM)).tables.farms).toHaveLength(1)
    await db.query('select public.leave_farm($1)', [LEAVE_FARM])
    await expect(pull(LEAVE_FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OWNER)
    await expect(db.query('select public.leave_farm($1)', [LEAVE_FARM])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(STRANGER)
    const members = await db.query<{ r: { members: { user_id: string }[] } }>('select public.list_members($1) as r', [
      LEAVE_FARM,
    ])
    expect(members.rows[0].r.members.map((m) => m.user_id)).toEqual([STRANGER.id])
  })

  it('the only owner cannot leave; with a second owner in place either can', async () => {
    await signIn(STRANGER)
    await expect(db.query('select public.leave_farm($1)', [LEAVE_FARM])).rejects.toThrow(/only owner/)
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'owner')`, [
      LEAVE_FARM,
      OWNER.id,
    ])
    await db.query('select public.leave_farm($1)', [LEAVE_FARM])
    await expect(pull(LEAVE_FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OWNER)
    expect((await pull(LEAVE_FARM)).tables.farms).toHaveLength(1)
    // And now the owner is the only owner here, and stuck with it.
    await expect(db.query('select public.leave_farm($1)', [LEAVE_FARM])).rejects.toThrow(/only owner/)
  })

  it('pulls a table in pages and says where each page stopped, until nothing is left', async () => {
    await signIn(OWNER)
    const pens = Array.from({ length: 5 }, (_, i) => ({
      id: `pen-${i}`,
      client_updated_at: iso(HOUR + i * 1000),
      name: `Pen ${i}`,
    }))
    expect((await push(LEAVE_FARM, { pens })).rejected).toEqual([])
    const p1 = await pull(LEAVE_FARM, null, 2)
    expect(p1.tables.pens!.map((p) => p.id)).toEqual(['pen-0', 'pen-1'])
    expect(p1.next!.pens).toMatchObject({ id: 'pen-1' })
    expect(p1.next!.farms).toBeUndefined() // one farm row fits a page of two
    const p2 = await pull(LEAVE_FARM, null, 2, p1.next!)
    expect(p2.tables.pens!.map((p) => p.id)).toEqual(['pen-2', 'pen-3'])
    const p3 = await pull(LEAVE_FARM, null, 2, p2.next!)
    expect(p3.tables.pens!.map((p) => p.id)).toEqual(['pen-4'])
    expect(p3.next).toBeUndefined()
    // Whole, the same five in the same order; and a bad page size is refused.
    expect((await pull(LEAVE_FARM)).tables.pens!.map((p) => p.id)).toEqual(pens.map((p) => p.id))
    await expect(pull(LEAVE_FARM, null, 0)).rejects.toThrow(/p_limit/)
  })
})

describe('server-side referential checks (migration 0016)', () => {
  const REF_FARM = 'farm-refs'
  // Founded by the stranger, who owns nothing else by now (see the leaving block above).
  beforeAll(async () => {
    await db.exec(referentialMigrationSql)
    await db.exec(referentialMigrationSql)
    await signIn(STRANGER)
    await db.query('select public.create_farm($1::jsonb) as id', [asJson({ id: REF_FARM, name: 'Refs' })])
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'worker')`, [
      REF_FARM,
      WORKER.id,
    ])
    expect(
      (
        await push(REF_FARM, {
          pens: [
            { id: 'pen-live', client_updated_at: iso(HOUR), name: 'Live' },
            { id: 'pen-gone', client_updated_at: iso(HOUR), name: 'Gone' },
          ],
          feed_items: [{ id: 'corn', client_updated_at: iso(HOUR), name: 'Corn', unit: 'kg' }],
          animals: [
            {
              id: 'goat',
              client_updated_at: iso(HOUR),
              tag_no: 'G-1',
              species: 'goat',
              sex: 'female',
              entry_date: '2026-08-01',
              entry_type: 'purchased',
              status: 'active',
            },
          ],
          batches: [
            {
              id: 'lot',
              client_updated_at: iso(HOUR),
              name: 'Lot',
              species: 'chicken',
              entry_date: '2026-08-01',
              initial_count: 100,
              status: 'active',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    // A log against the pen while it is live, for the edit test below; then the pen goes.
    expect(
      (
        await push(REF_FARM, {
          feed_logs: [
            {
              id: 'fl-old',
              client_updated_at: iso(HOUR),
              date: '2026-09-10',
              session: 'morning',
              feed_item_id: 'corn',
              qty: 2,
              target_type: 'pen',
              target_id: 'pen-gone',
            },
          ],
        })
      ).rejected,
    ).toEqual([])
    expect(
      (await push(REF_FARM, { pens: [{ id: 'pen-gone', client_updated_at: iso(2 * HOUR), deleted_at: iso(0) }] }))
        .rejected,
    ).toEqual([])
  })

  it('refuses a new log against a deleted pen, a missing animal or a missing feed item, and names what is missing', async () => {
    await signIn(WORKER)
    const base = { client_updated_at: iso(3 * HOUR), date: '2026-09-15', session: 'morning', qty: 1 }
    const r = await push(REF_FARM, {
      feed_logs: [
        { id: 'fl-pen', ...base, feed_item_id: 'corn', target_type: 'pen', target_id: 'pen-gone' },
        { id: 'fl-animal', ...base, feed_item_id: 'corn', target_type: 'animal', target_id: 'nobody' },
        { id: 'fl-item', ...base, feed_item_id: 'hay', target_type: 'animal', target_id: 'goat' },
        { id: 'fl-ok', ...base, feed_item_id: 'corn', target_type: 'pen', target_id: 'pen-live' },
      ],
      weight_logs: [
        {
          id: 'wl-bad',
          client_updated_at: iso(3 * HOUR),
          date: '2026-09-15',
          target_type: 'animal',
          target_id: 'nobody',
          weight_kg: 20,
          method: 'scale',
        },
      ],
      pen_moves: [
        {
          id: 'pm-bad',
          client_updated_at: iso(3 * HOUR),
          date: '2026-09-15',
          target_type: 'animal',
          target_id: 'goat',
          from_pen_id: 'pen-live',
          pen_id: 'pen-gone',
        },
        {
          id: 'pm-ok',
          client_updated_at: iso(3 * HOUR),
          date: '2026-09-15',
          target_type: 'animal',
          target_id: 'goat',
          from_pen_id: 'pen-gone',
          pen_id: 'pen-live',
        },
      ],
      batch_events: [
        {
          id: 'be-bad',
          client_updated_at: iso(3 * HOUR),
          batch_id: 'nolot',
          date: '2026-09-15',
          type: 'died',
          count: 1,
        },
        { id: 'be-ok', client_updated_at: iso(3 * HOUR), batch_id: 'lot', date: '2026-09-15', type: 'died', count: 1 },
      ],
    })
    expect(r.applied).toBe(3)
    expect(r.rejected.map((x) => [x.id, x.reason]).sort()).toEqual(
      [
        ['fl-pen', 'missing reference: pens/pen-gone'],
        ['fl-animal', 'missing reference: animals/nobody'],
        ['fl-item', 'missing reference: feed_items/hay'],
        ['wl-bad', 'missing reference: animals/nobody'],
        ['pm-bad', 'missing reference: pens/pen-gone'],
        ['be-bad', 'missing reference: batches/nolot'],
      ].sort(),
    )
    const logs = (await pull(REF_FARM)).tables.feed_logs!.map((l) => l.id).sort()
    expect(logs).toEqual(['fl-ok', 'fl-old'])
  })

  it('still lands an edit of a log whose pen has since been deleted', async () => {
    await signIn(STRANGER)
    const r = await push(REF_FARM, {
      feed_logs: [{ id: 'fl-old', client_updated_at: iso(4 * HOUR), qty: 3 }],
    })
    expect(r.rejected).toEqual([])
    expect((await pull(REF_FARM)).tables.feed_logs!.find((l) => l.id === 'fl-old')!.qty).toBe(3)
  })
})

describe('photos (migration 0017)', () => {
  it('an animal carries when its photo changed, which a worker receives, and the bucket waits for Supabase', async () => {
    await db.exec(photosMigrationSql)
    await db.exec(photosMigrationSql)
    await signIn(STRANGER) // the owner of farm-refs
    expect(
      (
        await push('farm-refs', {
          animals: [{ id: 'goat', client_updated_at: iso(5 * HOUR), photo_at: '2026-09-24T10:00:00.000Z' }],
        })
      ).rejected,
    ).toEqual([])
    await signIn(WORKER)
    const goat = (await pull('farm-refs')).tables.animals!.find((a) => a.id === 'goat')!
    expect(goat.photo_at).toBe('2026-09-24T10:00:00.000Z')
    expect(goat).not.toHaveProperty('purchase_price')
    // No storage schema here, so no bucket and no policy were made, and nothing failed.
    const schemas = await db.query<{ n: number }>(
      "select count(*)::int as n from information_schema.schemata where schema_name = 'storage'",
    )
    expect(schemas.rows[0].n).toBe(0)
    await signIn(OWNER)
  })
})

describe("the owner's note (migration 0018)", () => {
  it('an owner writes it, a worker receives it and may not write it; the migration is idempotent', async () => {
    await db.exec(ownerNoteMigrationSql)
    await db.exec(ownerNoteMigrationSql)
    await signIn(STRANGER) // the owner of farm-refs
    expect(
      (
        await push('farm-refs', {
          farms: [{ id: 'farm-refs', client_updated_at: iso(5 * HOUR), note: 'Vet on Thursday' }],
        })
      ).rejected,
    ).toEqual([])
    await signIn(WORKER)
    const farm = (await pull('farm-refs')).tables.farms![0]
    expect(farm.note).toBe('Vet on Thursday')
    expect(farm).not.toHaveProperty('market_rates')
    await expect(
      push('farm-refs', { farms: [{ id: 'farm-refs', client_updated_at: iso(6 * HOUR), note: 'no' }] }),
    ).rejects.toThrow(/insufficient_privilege/)
    await signIn(OWNER)
  })
})

describe('products (migration 0019)', () => {
  const FARM_P = 'farm-products'
  const paneer = {
    id: 'paneer',
    name: 'Paneer',
    name_ta: 'பன்னீர்',
    unit: 'kg',
    raw_type: 'milk',
    raw_crop_type_id: null,
    raw_product_id: null,
    keeps_days: 5,
    sale_price: 38000,
    sale_price_on: '2026-12-01',
    raw_price: 4500,
    raw_price_on: '2026-12-01',
  }
  const made = {
    id: 'made-1',
    date: '2026-12-10',
    product_id: 'paneer',
    type: 'made',
    qty: 7.5,
    inputs: [
      { id: 'i1', kind: 'own', qty: 40, unit: 'litre' },
      { id: 'i2', kind: 'bought', qty: 10, unit: 'litre', from: 'Neighbour' },
    ],
    input_costs: { i2: 42000 },
    by_products: [{ label: 'Whey', qty: 30, unit: 'litre' }],
    price_per_unit: null,
    notes: 'morning milk',
  }
  const sold = { id: 'sold-1', date: '2026-12-11', product_id: 'paneer', type: 'sold', qty: 2, price_per_unit: 38000 }
  /** A product log as a worker's phone sends it: no money key at all. */
  const workerLog = (id: string, over: Record<string, unknown> = {}) => ({
    id,
    client_updated_at: iso(HOUR),
    date: '2026-12-12',
    product_id: 'paneer',
    type: 'made',
    qty: 3,
    inputs: [{ id: 'w1', kind: 'bought', qty: 20, unit: 'litre' }],
    ...over,
  })

  // The blocks above ran older migrations again, and with them the older sync_tables() and reference_missing().
  beforeAll(async () => {
    await db.exec(productsMigrationSql)
    await signIn(OWNER)
    await db.query(`insert into public.farms (id, name) values ($1, 'Products farm')`, [FARM_P])
    await db.query(
      `insert into public.farm_members (farm_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'worker')`,
      [FARM_P, OWNER.id, WORKER.id],
    )
  })

  it('an owner pushes a product and a made log with prices, and pulls them back whole', async () => {
    await signIn(OWNER)
    // The logs are named first: the product still lands before them.
    const r = await push(FARM_P, {
      product_logs: [
        { ...made, client_updated_at: iso(HOUR) },
        { ...sold, client_updated_at: iso(HOUR) },
      ],
      products: [{ ...paneer, client_updated_at: iso(HOUR) }],
    })
    expect(r).toEqual({ applied: 3, rejected: [] })
    const { tables } = await pull(FARM_P)
    expect(tables.products).toHaveLength(1)
    expect(tables.products![0]).toMatchObject({ ...paneer, farm_id: FARM_P, created_by: OWNER.id, deleted_at: null })
    expect(tables.product_logs!.find((l) => l.id === 'made-1')).toMatchObject(made)
    expect(tables.product_logs!.find((l) => l.id === 'sold-1')).toMatchObject(sold)
  })

  it('a product or a log of a kind the app does not know is rejected, and the rest applies', async () => {
    await signIn(OWNER)
    const r = await push(FARM_P, {
      products: [
        { ...paneer, id: 'odd', raw_type: 'stone', client_updated_at: iso(HOUR) },
        { ...paneer, id: 'ghee', name: 'Ghee', client_updated_at: iso(HOUR) },
      ],
      product_logs: [{ ...sold, id: 'odd-log', type: 'lost', client_updated_at: iso(HOUR) }],
    })
    expect(r.applied).toBe(1)
    expect(r.rejected.map((x) => x.id).sort()).toEqual(['odd', 'odd-log'])
    for (const x of r.rejected) expect(x.reason).toMatch(/check constraint/)
  })

  it('a worker pulls the product and the batch and no money key anywhere', async () => {
    await signIn(WORKER)
    const res = await pull(FARM_P)
    const keys = allKeys(res)
    for (const k of ['sale_price', 'raw_price', 'input_costs', 'price_per_unit']) expect([...keys], k).not.toContain(k)
    expect(res.tables.products!.find((p) => p.id === 'paneer')).toMatchObject({ name: 'Paneer', keeps_days: 5 })
    const batch = res.tables.product_logs!.find((l) => l.id === 'made-1')!
    expect(batch.inputs).toEqual(made.inputs)
    expect(batch.by_products).toEqual(made.by_products)
    expect(JSON.stringify(res)).not.toContain('42000')
  })

  it('a worker pushes a made log with inputs and no input_costs: applied, created_by = worker', async () => {
    await signIn(WORKER)
    expect(await push(FARM_P, { product_logs: [workerLog('w-made')] })).toEqual({ applied: 1, rejected: [] })
    await signIn(OWNER)
    const row = (await pull(FARM_P)).tables.product_logs!.find((l) => l.id === 'w-made')!
    expect(row).toMatchObject({ created_by: WORKER.id, qty: 3, input_costs: null, price_per_unit: null })
    expect(row.inputs).toEqual([{ id: 'w1', kind: 'bought', qty: 20, unit: 'litre' }])
  })

  it('a worker pushing input_costs or price_per_unit raises insufficient_privilege and nothing applies', async () => {
    await signIn(WORKER)
    for (const money of [{ input_costs: { w1: 100 } }, { price_per_unit: 38000 }]) {
      await expect(
        push(FARM_P, { product_logs: [workerLog('w-ok'), workerLog('w-money', money)] }),
        Object.keys(money)[0],
      ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    }
    const ids = (await pull(FARM_P)).tables.product_logs!.map((l) => l.id)
    expect(ids).not.toContain('w-ok')
    expect(ids).not.toContain('w-money')
  })

  it('a worker editing a product log leaves the costs and the price the owner put on it', async () => {
    const batch = workerLog('w-priced-made')
    const sale = workerLog('w-priced-sold', { type: 'sold', qty: 2, inputs: null })
    await signIn(WORKER)
    expect(await push(FARM_P, { product_logs: [batch, sale] })).toEqual({ applied: 2, rejected: [] })
    await signIn(OWNER)
    const priced = { client_updated_at: iso(2 * HOUR) }
    expect(
      await push(FARM_P, {
        product_logs: [
          { ...batch, ...priced, input_costs: { w1: 84000 } },
          { ...sale, ...priced, price_per_unit: 38000 },
        ],
      }),
    ).toEqual({ applied: 2, rejected: [] })
    // Without the money keys, as the app sends it, and with them null, which is let through too.
    for (const [hours, qty, money] of [
      [3, 4, {}],
      [4, 1, { input_costs: null, price_per_unit: null }],
    ] as const) {
      const edit = { ...money, client_updated_at: iso(hours * HOUR), qty }
      await signIn(WORKER)
      expect(
        await push(FARM_P, {
          product_logs: [
            { ...batch, ...edit },
            { ...sale, ...edit },
          ],
        }),
      ).toEqual({ applied: 2, rejected: [] })
      await signIn(OWNER)
      const logs = (await pull(FARM_P)).tables.product_logs!
      expect(logs.find((l) => l.id === 'w-priced-made')).toMatchObject({ qty, input_costs: { w1: 84000 } })
      expect(logs.find((l) => l.id === 'w-priced-sold')).toMatchObject({ qty, price_per_unit: 38000 })
    }
  })

  it('a worker may not push products', async () => {
    await signIn(WORKER)
    await expect(
      push(FARM_P, { products: [{ id: 'curd', client_updated_at: iso(HOUR), name: 'Curd', raw_type: 'milk' }] }),
    ).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    expect((await pull(FARM_P)).tables.products!.map((p) => p.id)).not.toContain('curd')
  })

  it('a new product log whose product is missing or deleted is rejected: missing reference: products/<id>', async () => {
    await signIn(OWNER)
    const gone = await push(FARM_P, {
      products: [{ id: 'ghee', client_updated_at: iso(2 * HOUR), deleted_at: iso(0) }],
    })
    expect(gone.rejected).toEqual([])
    await signIn(WORKER)
    const r = await push(FARM_P, {
      product_logs: [
        workerLog('w-gone', { product_id: 'ghee' }),
        workerLog('w-never', { product_id: 'nothing' }),
        workerLog('w-fine'),
      ],
    })
    expect(r.applied).toBe(1)
    expect(r.rejected).toEqual([
      { table: 'product_logs', id: 'w-gone', reason: 'missing reference: products/ghee' },
      { table: 'product_logs', id: 'w-never', reason: 'missing reference: products/nothing' },
    ])
  })

  it('an edit of a stored product log still lands after its product is deleted', async () => {
    await signIn(OWNER)
    await push(FARM_P, { products: [{ id: 'paneer', client_updated_at: iso(3 * HOUR), deleted_at: iso(0) }] })
    await signIn(WORKER)
    expect(
      await push(FARM_P, { product_logs: [workerLog('w-made', { client_updated_at: iso(4 * HOUR), qty: 4 })] }),
    ).toEqual({
      applied: 1,
      rejected: [],
    })
    expect((await pull(FARM_P)).tables.product_logs!.find((l) => l.id === 'w-made')!.qty).toBe(4)
  })

  it('one push takes its tables in jsonb key order, feed_logs before feed_items: why the engine sends parents first', async () => {
    await signIn(OWNER)
    const stamp = { client_updated_at: iso(HOUR) }
    const item = { ...stamp, id: 'bran', name: 'Bran', unit: 'kg' }
    const log = {
      ...stamp,
      id: 'fl-bran',
      date: '2026-12-12',
      session: 'morning',
      feed_item_id: 'bran',
      qty: 1,
      target_type: 'farm',
      target_id: FARM_P,
    }
    const together = await push(FARM_P, { feed_items: [item], feed_logs: [log] })
    expect(together.rejected).toEqual([
      { table: 'feed_logs', id: 'fl-bran', reason: 'missing reference: feed_items/bran' },
    ])
    expect(await push(FARM_P, { feed_logs: [log] })).toEqual({ applied: 1, rejected: [] })
  })

  it('farms.makes_products round-trips and a worker receives it', async () => {
    await signIn(OWNER)
    const set = (v: boolean, hours: number) =>
      push(FARM_P, { farms: [{ id: FARM_P, client_updated_at: iso(hours * HOUR), makes_products: v }] })
    expect((await pull(FARM_P)).tables.farms![0].makes_products).toBeNull()
    expect((await set(true, 1)).rejected).toEqual([])
    await signIn(WORKER)
    expect((await pull(FARM_P)).tables.farms![0].makes_products).toBe(true)
    await signIn(OWNER)
    expect((await set(false, 2)).rejected).toEqual([])
    expect((await pull(FARM_P)).tables.farms![0].makes_products).toBe(false)
  })

  it('create_farm keeps makes_products, so a farm that already makes things opens the same on another phone', async () => {
    const MAKER: User = { id: '44444444-4444-4444-8444-444444444444', email: 'maker@x.test' }
    await db.query('insert into auth.users (id, email) values ($1, $2)', [MAKER.id, MAKER.email])
    await signIn(MAKER)
    for (const [id, given, stored] of [
      ['maker-on', true, true],
      ['maker-null', null, null],
      ['maker-absent', undefined, null],
    ] as const) {
      await db.query('select public.create_farm($1::jsonb)', [asJson({ id, name: id, makes_products: given })])
      expect((await pull(id)).tables.farms![0].makes_products, id).toBe(stored)
    }
    await signIn(OWNER)
  })

  it("create_farm keeps the owner's note, so one written before the upload is not lost", async () => {
    const WRITER: User = { id: '55555555-5555-4555-8555-555555555555', email: 'writer@x.test' }
    await db.query('insert into auth.users (id, email) values ($1, $2)', [WRITER.id, WRITER.email])
    await signIn(WRITER)
    for (const [id, given, stored] of [
      ['note-on', 'Vet comes Thursday', 'Vet comes Thursday'],
      ['note-null', null, null],
      ['note-absent', undefined, null],
    ] as const) {
      await db.query('select public.create_farm($1::jsonb)', [asJson({ id, name: id, note: given })])
      expect((await pull(id)).tables.farms![0].note, id).toBe(stored)
    }
    await signIn(OWNER)
  })

  it('migration 0019 is idempotent', async () => {
    await signIn(OWNER)
    const before = { catalog: await catalog(db), tables: (await pull(FARM_P)).tables }
    await db.exec(productsMigrationSql)
    await db.exec(productsMigrationSql)
    expect(await catalog(db)).toEqual(before.catalog)
    expect((await pull(FARM_P)).tables).toEqual(before.tables)
  })
})
