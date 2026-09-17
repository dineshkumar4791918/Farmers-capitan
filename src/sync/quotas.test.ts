// The quotas of migration 0008, in a real Postgres built from the migrations alone.
//
// Sign-in creates an account for any email that asks and the publishable key ships in the
// bundle, so anyone who finds the app reaches create_farm and push_changes. These are the
// ceilings that stop one account from filling a 500 MB project. They live in the security
// definer functions, never in the client, so a hand-made request meets them too.
//
// The row ceiling is lowered to a handful inside these tests: what is under test is the
// mechanism, not the number. The shipped numbers are asserted separately at the bottom.
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { INSUFFICIENT_PRIVILEGE, type FarmUsage, type PushChanges, type PushResult } from './contract'

const MIGRATIONS = Object.entries(
  import.meta.glob('../../supabase/migrations/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >,
)
  .map(([path, sql]) => [path.split('/').pop()!, sql] as const)
  .sort(([a], [b]) => a.localeCompare(b))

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

const OWNER = { id: '11111111-1111-4111-8111-111111111111', email: 'owner@x.test' }
const OTHER = { id: '44444444-4444-4444-8444-444444444444', email: 'other@x.test' }
const THIRD = { id: '55555555-5555-4555-8555-555555555555', email: 'third@x.test' }

let db: PGlite

const signIn = (u: { id: string; email: string } | null) =>
  db.query(`select set_config('app.user_id', $1, false), set_config('app.email', $2, false)`, [
    u?.id ?? '',
    u?.email ?? '',
  ])

const createFarm = async (farm: Record<string, unknown>): Promise<string> =>
  (await db.query<{ r: string }>('select public.create_farm($1::jsonb) as r', [JSON.stringify(farm)])).rows[0].r

const push = async (farmId: string, changes: PushChanges): Promise<PushResult> =>
  (
    await db.query<{ r: PushResult }>('select public.push_changes($1, $2::jsonb) as r', [
      farmId,
      JSON.stringify(changes),
    ])
  ).rows[0].r

const usage = async (farmId: string): Promise<FarmUsage> =>
  (await db.query<{ r: FarmUsage }>('select public.farm_usage($1) as r', [farmId])).rows[0].r

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString()
let seq = 0
const pen = (id: string) => ({ id, name: `Pen ${id}`, client_updated_at: iso(++seq * 1000) })

beforeAll(async () => {
  db = new PGlite()
  await db.exec(AUTH_STUB)
  for (const [, sql] of MIGRATIONS) await db.exec(sql)
  for (const u of [OWNER, OTHER, THIRD])
    await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email])
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('farms per account', () => {
  it('lets an account own up to max_farms_per_owner() and refuses the next', async () => {
    await signIn(OWNER)
    const max = (await db.query<{ n: number }>('select public.max_farms_per_owner() as n')).rows[0].n
    for (let i = 0; i < max; i++) await createFarm({ id: `cap-${i}`, name: `Farm ${i}` })

    await expect(createFarm({ id: 'cap-over', name: 'One too many' })).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await expect(createFarm({ id: 'cap-over', name: 'One too many' })).rejects.toThrow(/already owns/)
    expect((await db.query<{ n: number }>(`select count(*)::int as n from public.farms`)).rows[0].n).toBe(max)
  })

  it('is per account, not global: someone else may still start a farm', async () => {
    await signIn(OTHER)
    await expect(createFarm({ id: 'other-1', name: 'Other farm' })).resolves.toBe('other-1')
  })

  it('counts owned farms only, so being a worker on many farms costs nothing', async () => {
    await signIn(OWNER)
    await db.query(`insert into public.farm_members (farm_id, user_id, role) values ('other-1', $1, 'worker')`, [
      OWNER.id,
    ])
    await expect(createFarm({ id: 'cap-still-over', name: 'x' })).rejects.toThrow(/already owns/)
    await db.query(`delete from public.farm_members where farm_id = 'other-1' and user_id = $1`, [OWNER.id])
  })

  it('frees a slot when a farm is deleted', async () => {
    await signIn(OWNER)
    await db.query(`select public.delete_farm('cap-0')`)
    await expect(createFarm({ id: 'cap-new', name: 'Replacement' })).resolves.toBe('cap-new')
  })
})

describe('rows per farm', () => {
  const FARM = 'rows-farm'

  beforeAll(async () => {
    await signIn(OTHER)
    await createFarm({ id: FARM, name: 'Row farm' })
    // Three rows is enough to prove a ceiling; the shipped one is 250 000.
    await db.exec(`create or replace function public.max_rows_per_farm() returns bigint
                   language sql immutable set search_path = public as $$ select 3::bigint $$;`)
  })

  it('refuses the row that would cross the ceiling and applies the rest of the push', async () => {
    const r = await push(FARM, { pens: [pen('p1'), pen('p2'), pen('p3'), pen('p4')] })
    expect(r.applied).toBe(3)
    expect(r.rejected).toEqual([{ table: 'pens', id: 'p4', reason: 'farm is full' }])
    expect((await usage(FARM)).rows).toBe(3)
  })

  it('still lets a full farm be corrected: an edit of an existing row lands', async () => {
    const r = await push(FARM, { pens: [{ id: 'p1', name: 'Renamed', client_updated_at: iso(++seq * 1000) }] })
    expect(r).toEqual({ applied: 1, rejected: [] })
    const name = await db.query<{ name: string }>(`select name from public.pens where id = 'p1'`)
    expect(name.rows[0].name).toBe('Renamed')
  })

  it('still lets a full farm be emptied: a delete lands, and then a new row fits again', async () => {
    const del = await push(FARM, { pens: [{ id: 'p1', deleted_at: iso(), client_updated_at: iso(++seq * 1000) }] })
    expect(del).toEqual({ applied: 1, rejected: [] })
    // A tombstone is still a stored row, so the farm is still full.
    expect((await usage(FARM)).rows).toBe(3)
    expect((await push(FARM, { pens: [pen('p5')] })).rejected[0].reason).toBe('farm is full')

    await db.query(`delete from public.pens where id = 'p1'`)
    expect(await push(FARM, { pens: [pen('p6')] })).toEqual({ applied: 1, rejected: [] })
  })

  it('never blocks the farm row itself, so settings can always be saved', async () => {
    const r = await push(FARM, { farms: [{ id: FARM, name: 'Renamed farm', client_updated_at: iso(++seq * 1000) }] })
    expect(r).toEqual({ applied: 1, rejected: [] })
  })

  it('counts one farm only: a second farm has its own ceiling', async () => {
    await signIn(OTHER)
    await createFarm({ id: 'rows-farm-2', name: 'Second' })
    expect((await usage('rows-farm-2')).rows).toBe(0)
    expect(await push('rows-farm-2', { pens: [pen('q1')] })).toEqual({ applied: 1, rejected: [] })
  })

  it('farm_usage is members-only', async () => {
    await signIn(OWNER)
    await expect(usage(FARM)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OTHER)
    await expect(usage(FARM)).resolves.toMatchObject({ max_rows: 3, max_farms: expect.any(Number) })
  })
})

describe('invites per farm', () => {
  it('refuses more than max_pending_invites() outstanding, and accepting frees them again', async () => {
    // A fresh account: the other two are at the farm ceiling by now.
    await signIn(THIRD)
    await createFarm({ id: 'inv-farm', name: 'Invite farm' })
    await db.exec(`create or replace function public.max_pending_invites() returns integer
                   language sql immutable set search_path = public as $$ select 2 $$;`)

    await db.query(`select public.invite_member('inv-farm', 'a@x.test', 'worker')`)
    await db.query(`select public.invite_member('inv-farm', 'b@x.test', 'worker')`)
    await expect(db.query(`select public.invite_member('inv-farm', 'c@x.test', 'worker')`)).rejects.toThrow(
      /invites waiting/,
    )

    // Re-inviting someone already invited replaces their invite rather than adding one.
    await expect(db.query(`select public.invite_member('inv-farm', 'a@x.test', 'worker')`)).resolves.toBeTruthy()

    await db.query(`update public.farm_invites set accepted_at = now() where email = 'a@x.test'`)
    await expect(db.query(`select public.invite_member('inv-farm', 'c@x.test', 'worker')`)).resolves.toBeTruthy()
  })
})

describe('the shipped ceilings', () => {
  it('are what the migration says, so nobody lowers one by accident', async () => {
    const fresh = new PGlite()
    try {
      await fresh.exec(AUTH_STUB)
      for (const [, sql] of MIGRATIONS) await fresh.exec(sql)
      const r = await fresh.query<{ farms: number; rows: string; invites: number }>(
        `select public.max_farms_per_owner() as farms, public.max_rows_per_farm()::text as rows,
                public.max_pending_invites() as invites`,
      )
      // Far beyond a real smallholding: three years of daily logs is around 50 000 rows.
      expect(r.rows[0]).toEqual({ farms: 3, rows: '250000', invites: 50 })
    } finally {
      await fresh.close()
    }
  }, 60_000)
})

describe('crash reports (migration 0009)', () => {
  const FARM = 'report-farm'
  const entry = (message: string, over: Record<string, unknown> = {}) => ({
    at: new Date().toISOString(),
    message,
    stack: 'at render (Home.tsx:1:1)',
    screen: '/home',
    version: '0.1.0',
    userAgent: 'Mozilla/5.0',
    language: 'en',
    ...over,
  })
  const report = async (farmId: string, entries: unknown[]): Promise<number> =>
    (await db.query<{ r: number }>('select public.report_error($1, $2::jsonb) as r', [farmId, JSON.stringify(entries)]))
      .rows[0].r
  const stored = async () =>
    (await db.query<{ n: number }>('select count(*)::int as n from public.error_reports')).rows[0].n

  beforeAll(async () => {
    await signIn(THIRD)
    await createFarm({ id: FARM, name: 'Report farm' })
  })

  it('stores what a member sends, against the farm and the sender', async () => {
    await signIn(THIRD)
    expect(await report(FARM, [entry('Cannot read properties of undefined')])).toBe(1)
    const r = await db.query<{ farm_id: string; user_id: string; message: string; screen: string }>(
      `select farm_id, user_id::text, message, screen from public.error_reports order by received_at desc limit 1`,
    )
    expect(r.rows[0]).toMatchObject({
      farm_id: FARM,
      user_id: THIRD.id,
      message: 'Cannot read properties of undefined',
      screen: '/home',
    })
  })

  it('refuses someone who is not a member of the farm', async () => {
    await signIn(OWNER)
    await expect(report(FARM, [entry('not mine')])).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
  })

  it('truncates every field, so one phone cannot post a megabyte of stack', async () => {
    await signIn(THIRD)
    await report(FARM, [entry('m'.repeat(5000), { stack: 's'.repeat(50_000), screen: 'p'.repeat(1000) })])
    const r = await db.query<{ m: number; s: number; p: number }>(
      `select length(message) as m, length(stack) as s, length(screen) as p
       from public.error_reports order by received_at desc limit 1`,
    )
    expect(r.rows[0]).toEqual({ m: 500, s: 4000, p: 200 })
  })

  it('takes at most max_error_reports_per_call() in one go and skips entries with no message', async () => {
    await signIn(THIRD)
    await db.exec(`create or replace function public.max_error_reports_per_call() returns integer
                   language sql immutable set search_path = public as $$ select 2 $$;`)
    const before = await stored()
    expect(await report(FARM, [entry('a'), entry('b'), entry('c')])).toBe(2)
    expect(await report(FARM, [{ at: new Date().toISOString() }, entry('d')])).toBe(1)
    expect(await stored()).toBe(before + 3)
  })

  it('stops a phone in a crash loop at the daily ceiling, without raising', async () => {
    await signIn(THIRD)
    await db.exec(`create or replace function public.max_error_reports_per_day() returns integer
                   language sql immutable set search_path = public as $$ select 1 $$;`)
    // Already well past one today, so the next call stores nothing and says so.
    expect(await report(FARM, [entry('loop')])).toBe(0)
    await db.exec(`create or replace function public.max_error_reports_per_day() returns integer
                   language sql immutable set search_path = public as $$ select 100 $$;`)
  })

  it('purges reports past the retention window and leaves the recent ones', async () => {
    await signIn(THIRD)
    await db.query(
      `insert into public.error_reports (farm_id, user_id, at, received_at, message)
       values ($1, $2, now() - interval '90 days', now() - interval '90 days', 'ancient')`,
      [FARM, THIRD.id],
    )
    const before = await stored()
    const purged = (await db.query<{ r: number }>('select public.purge_error_reports() as r')).rows[0].r
    expect(purged).toBe(1)
    expect(await stored()).toBe(before - 1)
    expect(
      (await db.query<{ n: number }>(`select count(*)::int as n from public.error_reports where message = 'ancient'`))
        .rows[0].n,
    ).toBe(0)
  })

  it('goes with the farm when the farm is deleted', async () => {
    await signIn(THIRD)
    expect(await stored()).toBeGreaterThan(0)
    await db.query(`select public.delete_farm($1)`, [FARM])
    expect(
      (await db.query<{ n: number }>(`select count(*)::int as n from public.error_reports where farm_id = $1`, [FARM]))
        .rows[0].n,
    ).toBe(0)
  })
})

describe('who may call the quota functions (migration 0010)', () => {
  it('leaves no function in the schema executable by a signed-out caller but ping', async () => {
    // Migration 0008 said nothing about its own grants and leaned on the `alter default
    // privileges` at the end of 0001. Default privileges only attach to objects created by the
    // role that set them, and on the live project 0001 was applied in the SQL editor while 0008
    // went through the management API as another role — so five functions kept Postgres's
    // default of EXECUTE for PUBLIC, which includes `anon`. Supabase's linter caught it. This is
    // the check that would have caught it here: PUBLIC and anon, on every function, by name.
    const fresh = new PGlite()
    try {
      await fresh.exec(AUTH_STUB)
      for (const [, sql] of MIGRATIONS) await fresh.exec(sql)
      const r = await fresh.query<{ proname: string; acl: string }>(
        `select p.proname, coalesce(array_to_string(p.proacl, ' | '), '(default)') as acl
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
         where n.nspname = 'public' order by 1`,
      )
      expect(r.rows.length).toBeGreaterThan(15)
      const open = r.rows.filter(
        // A leading "=X/" in an ACL entry is PUBLIC: everyone, signed in or not. No ACL at all
        // means the Postgres default, which is also PUBLIC.
        (x) => x.acl === '(default)' || x.acl.split(' | ').some((e) => e.startsWith('=X/')) || / anon=X/.test(x.acl),
      )
      // public.ping() is the one function a signed-out client may run (migration 0005).
      expect(open.map((x) => x.proname)).toEqual(['ping'])
    } finally {
      await fresh.close()
    }
  }, 60_000)

  it('farm_row_count refuses a non-member, so the number is not behind the grants alone', async () => {
    await signIn(OWNER)
    await expect(db.query(`select public.farm_row_count('rows-farm')`)).rejects.toThrow(INSUFFICIENT_PRIVILEGE)
    await signIn(OTHER)
    await expect(db.query(`select public.farm_row_count('rows-farm')`)).resolves.toBeTruthy()
  })
})
