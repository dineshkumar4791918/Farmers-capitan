// The done-line scenario of testScenario.ts against the REAL SQL: schema.sql and
// functions.sql run in PGlite behind the SyncApi interface (rpc -> select public.<fn>(...)),
// with auth.uid() / auth.jwt() stubbed the same way as sql.test.ts.
import 'fake-indexeddb/auto'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, it } from 'vitest'
import schemaSql from '../../supabase/schema.sql?raw'
import functionsSql from '../../supabase/functions.sql?raw'
import { RPC } from './contract'
import type { SyncApi } from './engine'
import {
  assertWorkerTrafficClean,
  OWNER,
  runCorrectionScenario,
  runDoneLine,
  WORKER,
  workerTraffic,
  type User,
} from './testScenario'

const AUTH_STUB = `
  create schema if not exists auth;
  create table if not exists auth.users (id uuid primary key, email text);
  create or replace function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('app.user_id', true), '')::uuid
  $$;
  create or replace function auth.jwt() returns jsonb language sql stable as $$
    select jsonb_build_object('email', nullif(current_setting('app.email', true), ''))
  $$;
`

/** Parameter names and SQL types of every function, in declaration order (supabase/functions.sql). */
const SIGNATURES: Record<string, [string, string][]> = {
  [RPC.myRole]: [['p_farm_id', 'text']],
  [RPC.myFarms]: [],
  [RPC.createFarm]: [['p_farm', 'jsonb']],
  [RPC.inviteMember]: [
    ['p_farm_id', 'text'],
    ['p_email', 'text'],
    ['p_role', 'text'],
  ],
  [RPC.cancelInvite]: [['p_invite_id', 'uuid']],
  [RPC.acceptInvites]: [],
  [RPC.listMembers]: [['p_farm_id', 'text']],
  [RPC.removeMember]: [
    ['p_farm_id', 'text'],
    ['p_user_id', 'uuid'],
  ],
  [RPC.deleteFarm]: [['p_farm_id', 'text']],
  [RPC.pullChanges]: [
    ['p_farm_id', 'text'],
    ['p_since', 'timestamptz'],
  ],
  [RPC.pushChanges]: [
    ['p_farm_id', 'text'],
    ['p_changes', 'jsonb'],
  ],
}

let pg: PGlite
const calls: { user: string; name: string; args: Record<string, unknown>; result?: unknown }[] = []

/** SyncApi over PGlite as one user: sets the session user, then `select public.<fn>($1::type, ...)`. */
function pgliteApi(user: User): SyncApi {
  return {
    async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      const sig = SIGNATURES[name]
      if (!sig) throw new Error(`unknown function ${name}`)
      const entry: (typeof calls)[number] = { user: user.id, name, args: JSON.parse(JSON.stringify(args)) }
      calls.push(entry)
      await pg.query(`select set_config('app.user_id', $1, false), set_config('app.email', $2, false)`, [
        user.id,
        user.email,
      ])
      const placeholders = sig.map(([, type], i) => `$${i + 1}::${type}`).join(', ')
      const values = sig.map(([p, type]) => {
        const v = args[p]
        if (v === undefined || v === null) return null
        return type === 'jsonb' ? JSON.stringify(v) : v
      })
      const r = await pg.query<{ r: T }>(`select public.${name}(${placeholders}) as r`, values)
      entry.result = JSON.parse(JSON.stringify(r.rows[0].r ?? null))
      return r.rows[0].r
    },
  }
}

beforeAll(async () => {
  pg = new PGlite()
  await pg.exec(AUTH_STUB)
  await pg.exec(schemaSql)
  await pg.exec(functionsSql)
  for (const u of [OWNER, WORKER]) await pg.query('insert into auth.users (id, email) values ($1, $2)', [u.id, u.email])
}, 60_000)

afterAll(async () => {
  await pg?.close()
})

describe('sync engine against the real SQL in PGlite', () => {
  it('owner and worker log feed offline, sync, and both see both entries; the worker never receives money', async () => {
    await runDoneLine(pgliteApi)
    const { pulls, pushes } = workerTraffic(calls)
    assertWorkerTrafficClean(pulls, pushes)
  }, 60_000)

  it("a worker corrects a wrong quantity and the owner sees it; the server refuses the worker's edit of the owner's row", async () => {
    await runCorrectionScenario(pgliteApi)
  }, 60_000)
})
