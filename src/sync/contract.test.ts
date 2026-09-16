import { describe, expect, it } from 'vitest'
import schemaSql from '../../supabase/schema.sql?raw'
import functionsSql from '../../supabase/functions.sql?raw'
import { MONEY_COLUMNS, RPC, SYNC_TABLES, WORKER_HIDDEN_TABLES, WORKER_WRITABLE_TABLES } from './contract'

/** The text[] literal of a `create or replace function public.<name>() returns text[]` SQL function. */
function sqlArray(fnName: string): string[] {
  const m = functionsSql.match(
    new RegExp(`function public\\.${fnName}\\(\\) returns text\\[\\][\\s\\S]*?select array\\[([^\\]]*)\\]`),
  )
  if (!m) throw new Error(`${fnName}() not found in functions.sql`)
  return [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])
}

/** The `when '<table>' then array[...]` branches of money_columns(). */
function sqlMoneyColumns(): Record<string, string[]> {
  const body = functionsSql.match(/function public\.money_columns[\s\S]*?\$\$([\s\S]*?)\$\$/)
  if (!body) throw new Error('money_columns() not found in functions.sql')
  const out: Record<string, string[]> = {}
  for (const m of body[1].matchAll(/when '([a-z_]+)' then array\[([^\]]*)\]/g)) {
    out[m[1]] = [...m[2].matchAll(/'([a-z_]+)'/g)].map((x) => x[1])
  }
  return out
}

/** Column names declared in the `create table if not exists public.<table> (...)` block. */
function tableColumns(table: string): string[] {
  const m = schemaSql.match(new RegExp(`create table if not exists public\\.${table} \\(([\\s\\S]*?)\\n\\);`))
  if (!m) throw new Error(`table ${table} not found in schema.sql`)
  return m[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('--') && !line.startsWith('primary key'))
    .map((line) => line.split(/\s+/)[0])
}

describe('contract.ts mirrors the SQL', () => {
  it('lists the same synced tables as sync_tables()', () => {
    expect(sqlArray('sync_tables')).toEqual([...SYNC_TABLES])
  })

  it('every synced table exists in schema.sql with the server columns', () => {
    for (const t of SYNC_TABLES) {
      const cols = tableColumns(t)
      expect(cols, t).toContain('id')
      expect(cols, t).toContain('created_by')
      expect(cols, t).toContain('updated_at')
      expect(cols, t).toContain('deleted_at')
      if (t !== 'farms') expect(cols, t).toContain('farm_id')
    }
  })

  it('MONEY_COLUMNS equals money_columns() and every column exists in its table', () => {
    const sql = sqlMoneyColumns()
    const ts = Object.fromEntries(Object.entries(MONEY_COLUMNS).map(([k, v]) => [k, [...v]]))
    expect(sql).toEqual(ts)
    for (const [table, cols] of Object.entries(ts)) {
      const declared = tableColumns(table)
      for (const c of cols) expect(declared, `${table}.${c}`).toContain(c)
    }
  })

  it('WORKER_WRITABLE_TABLES equals worker_writable_tables()', () => {
    expect(sqlArray('worker_writable_tables')).toEqual([...WORKER_WRITABLE_TABLES])
  })

  it('WORKER_HIDDEN_TABLES equals worker_hidden_tables() and none of them is writable', () => {
    expect(sqlArray('worker_hidden_tables')).toEqual([...WORKER_HIDDEN_TABLES])
    for (const t of WORKER_HIDDEN_TABLES) expect(WORKER_WRITABLE_TABLES).not.toContain(t)
  })

  it('every RPC name is a function in functions.sql', () => {
    for (const name of Object.values(RPC)) {
      expect(functionsSql, name).toMatch(new RegExp(`create or replace function public\\.${name}\\(`))
    }
  })

  it('every table in schema.sql has the same money annotations as MONEY_COLUMNS', () => {
    // Columns commented "-- money" in schema.sql must all be in MONEY_COLUMNS (and vice versa),
    // so nobody adds a price column without deciding what workers see.
    for (const t of SYNC_TABLES) {
      const block = schemaSql.match(new RegExp(`create table if not exists public\\.${t} \\(([\\s\\S]*?)\\n\\);`))![1]
      const annotated = block
        .split('\n')
        .filter((line) => /--\s*money\b/.test(line))
        .map((line) => line.trim().split(/\s+/)[0])
      expect(annotated.sort(), t).toEqual([...(MONEY_COLUMNS[t] ?? [])].sort())
    }
  })
})
