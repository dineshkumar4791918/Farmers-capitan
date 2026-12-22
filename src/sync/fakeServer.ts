// An in-memory implementation of the RPC contract (contract.ts) with the same semantics as
// supabase/functions.sql: membership and roles, last-writer-wins by client_updated_at,
// money stripped from a worker's pull, money refused in a worker's push, per-row
// rejections. Used by engine.test.ts; e2e.test.ts runs the same scenario on the real SQL.

import type { Role } from '../db/types'
import {
  INSUFFICIENT_PRIVILEGE,
  MONEY_COLUMNS,
  RPC,
  SYNC_TABLES,
  WORKER_HIDDEN_TABLES,
  WORKER_WRITABLE_TABLES,
  type FarmMembers,
  type FarmMembership,
  type FarmUsage,
  type PulledRow,
  type PullResult,
  type PushChanges,
  type PushRejection,
  type PushResult,
  type SyncTable,
  type PushRow,
} from './contract'
import type { SyncApi } from './engine'
import { omit } from '../lib/omit'
import { TABLES } from './mapping'

export interface FakeUser {
  id: string
  email: string
}

type Row = Record<string, unknown> & {
  id: string
  created_by: string | null
  updated_at: string
  deleted_at: string | null
}

interface Farm {
  members: Map<string, Role>
  invites: { id: string; farm_id: string; email: string; role: Role; created_at: string; accepted_at: string | null }[]
  tables: Map<SyncTable, Map<string, Row>>
}

export class PrivilegeError extends Error {
  code = '42501'
  constructor(detail: string) {
    super(`${INSUFFICIENT_PRIVILEGE}: ${detail}`)
  }
}

const SERVER_COLUMNS = ['farm_id', 'created_by', 'updated_at', 'deleted_at']
/** Not-null money columns with a default in schema.sql: a worker's row (which omits them) keeps the default. */
const DEFAULTS: Partial<Record<SyncTable, Record<string, unknown>>> = {
  health_logs: { cost: 0 },
  animals: { purchase_price: 0 },
  batches: { purchase_price: 0 },
}
const COLUMNS: Record<SyncTable, Set<string>> = Object.fromEntries(
  SYNC_TABLES.map((t) => [t, new Set([...Object.values(TABLES[t].columns), ...SERVER_COLUMNS])]),
) as Record<SyncTable, Set<string>>

const ms = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : -Infinity)
/** Postgres renders timestamptz as "2026-09-16T03:12:30.123456+00:00"; mimic the shape so parsing is exercised. */
const pg = (d: Date) => d.toISOString().replace('Z', '000+00:00')
const isWritable = (t: string) => (WORKER_WRITABLE_TABLES as readonly string[]).includes(t)
const isHidden = (t: string) => (WORKER_HIDDEN_TABLES as readonly string[]).includes(t)

export class FakeServer {
  users = new Map<string, FakeUser>()
  farms = new Map<string, Farm>()
  /** Every call made, for assertions on what left a phone and what reached it. */
  calls: { user: string; name: string; args: Record<string, unknown>; result?: unknown; error?: string }[] = []
  private seq = 0
  constructor(private readonly clock: () => Date = () => new Date()) {}

  addUser(u: FakeUser): FakeUser {
    this.users.set(u.id, u)
    return u
  }

  /** A SyncApi acting as this user (the auth.uid() of a real session). */
  as(user: FakeUser): SyncApi {
    return {
      rpc: async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
        const entry: (typeof this.calls)[number] = { user: user.id, name, args: JSON.parse(JSON.stringify(args)) }
        this.calls.push(entry)
        try {
          const r = this.dispatch(user, name, args) as T
          entry.result = JSON.parse(JSON.stringify(r ?? null))
          return r
        } catch (e) {
          entry.error = (e as Error).message
          throw e
        }
      },
    }
  }

  /** A monotonic server clock, so two writes in the same millisecond still order. */
  private now(): string {
    const t = Math.max(this.clock().getTime(), this.seq + 1)
    this.seq = t
    return pg(new Date(t))
  }

  private farm(id: string): Farm | undefined {
    return this.farms.get(id)
  }

  private role(user: FakeUser, farmId: string): Role | null {
    return this.farm(farmId)?.members.get(user.id) ?? null
  }

  private dispatch(user: FakeUser, name: string, a: Record<string, unknown>): unknown {
    switch (name) {
      case RPC.myRole:
        return this.role(user, a.p_farm_id as string)
      case RPC.myFarms:
        return this.myFarms(user)
      case RPC.createFarm:
        return this.createFarm(user, a.p_farm as Record<string, unknown>)
      case RPC.inviteMember:
        return this.inviteMember(user, a.p_farm_id as string, a.p_email as string, (a.p_role as Role) ?? 'worker')
      case RPC.cancelInvite:
        return this.cancelInvite(user, a.p_invite_id as string)
      case RPC.acceptInvites:
        return this.acceptInvites(user)
      case RPC.listMembers:
        return this.listMembers(user, a.p_farm_id as string)
      case RPC.removeMember:
        return this.removeMember(user, a.p_farm_id as string, a.p_user_id as string)
      case RPC.deleteFarm:
        return this.deleteFarm(user, a.p_farm_id as string)
      case RPC.pullChanges:
        return this.pull(
          user,
          a.p_farm_id as string,
          (a.p_since as string | null) ?? null,
          (a.p_limit as number | null | undefined) ?? null,
          (a.p_cursor as PullResult['next'] | null | undefined) ?? null,
        )
      case RPC.leaveFarm:
        return this.leaveFarm(user, a.p_farm_id as string)
      case RPC.pushChanges:
        return this.push(user, a.p_farm_id as string, a.p_changes as PushChanges)
      case RPC.farmUsage:
        return this.farmUsage(user, a.p_farm_id as string)
      default:
        throw new Error(`unknown function ${name}`)
    }
  }

  /**
   * The quota figures of migration 0008. The ceilings themselves are enforced by the real SQL
   * and proved in quotas.test.ts; here the point is only that the client gets a shape it can
   * render, so no screen test depends on a Postgres.
   */
  private farmUsage(user: FakeUser, farmId: string): FarmUsage {
    const f = this.farm(farmId)
    if (!f || !f.members.has(user.id)) {
      throw new Error(`${INSUFFICIENT_PRIVILEGE}: not a member of this farm`)
    }
    const rows = SYNC_TABLES.filter((t) => t !== 'farms').reduce((n, t) => n + (f.tables.get(t)?.size ?? 0), 0)
    const owned = [...this.farms.values()].filter((x) => x.members.get(user.id) === 'owner').length
    return { rows, max_rows: 250_000, farms: owned, max_farms: 3 }
  }

  private myFarms(user: FakeUser): FarmMembership[] {
    const out: FarmMembership[] = []
    for (const [id, f] of this.farms) {
      const role = f.members.get(user.id)
      const row = f.tables.get('farms')!.get(id)!
      if (role && !row.deleted_at)
        out.push({
          farm_id: id,
          name: row.name as string,
          currency: row.currency as string,
          role,
          updated_at: row.updated_at,
        })
    }
    return out.sort((x, y) => x.name.localeCompare(y.name) || x.farm_id.localeCompare(y.farm_id))
  }

  private createFarm(user: FakeUser, p: Record<string, unknown>): string {
    const id = (p.id as string) || `farm-${++this.seq}`
    if (this.farms.has(id)) throw new Error(`create_farm: farm ${id} already exists`)
    const tables = new Map<SyncTable, Map<string, Row>>(SYNC_TABLES.map((t) => [t, new Map()]))
    const now = this.now()
    tables.get('farms')!.set(id, {
      id,
      name: (p.name as string) || 'My farm',
      currency: (p.currency as string) || 'INR',
      language: (p.language as string) || 'en',
      species_weights: p.species_weights ?? {},
      growth_curves: p.growth_curves ?? null,
      market_rates: p.market_rates ?? null,
      health_schedules: p.health_schedules ?? null, // functions.sql create_farm inserts it like growth_curves (item 8)
      keeps: p.keeps ?? null, // migration 0011: what the farm keeps travels with the farm
      makes_products: p.makes_products ?? null, // migration 0019: and whether it makes products
      note: p.note ?? null, // migration 0019: and the owner's note
      created_at: (p.created_at as string) ?? now,
      created_by: user.id,
      updated_at: now,
      deleted_at: null,
    })
    this.farms.set(id, { members: new Map([[user.id, 'owner']]), invites: [], tables })
    return id
  }

  private requireOwner(user: FakeUser, farmId: string, what: string): Farm {
    if (this.role(user, farmId) !== 'owner') throw new PrivilegeError(`only the farm owner may ${what}`)
    return this.farm(farmId)!
  }

  private inviteMember(user: FakeUser, farmId: string, email: string, role: Role): string {
    const f = this.requireOwner(user, farmId, 'invite members')
    const e = email.trim().toLowerCase()
    if (!e.includes('@')) throw new Error('invite_member: a valid email address is required')
    f.invites = f.invites.filter((i) => !(i.email === e && !i.accepted_at))
    const id = `invite-${++this.seq}`
    f.invites.push({ id, farm_id: farmId, email: e, role, created_at: this.now(), accepted_at: null })
    return id
  }

  private cancelInvite(user: FakeUser, inviteId: string): void {
    for (const [farmId, f] of this.farms) {
      const i = f.invites.find((x) => x.id === inviteId)
      if (!i) continue
      this.requireOwner(user, farmId, 'cancel invites')
      f.invites = f.invites.filter((x) => x.id !== inviteId || x.accepted_at)
    }
  }

  private acceptInvites(user: FakeUser): number {
    let n = 0
    for (const f of this.farms.values()) {
      for (const i of f.invites) {
        if (i.accepted_at || i.email !== user.email.toLowerCase()) continue
        if (!f.members.has(user.id)) f.members.set(user.id, i.role)
        i.accepted_at = this.now()
        n++
      }
    }
    return n
  }

  private listMembers(user: FakeUser, farmId: string): FarmMembers {
    const f = this.requireOwner(user, farmId, 'list members')
    return {
      members: [...f.members].map(([user_id, role]) => ({
        user_id,
        email: this.users.get(user_id)?.email ?? null,
        role,
        created_at: this.now(),
      })),
      invites: f.invites
        .filter((i) => !i.accepted_at)
        .map(({ id, email, role, created_at }) => ({ id, email, role, created_at })),
    }
  }

  private removeMember(user: FakeUser, farmId: string, userId: string): void {
    const f = this.requireOwner(user, farmId, 'remove members')
    if (userId === user.id) throw new Error('remove_member: the owner cannot remove themselves; use delete_farm')
    f.members.delete(userId)
  }

  private deleteFarm(user: FakeUser, farmId: string): void {
    this.requireOwner(user, farmId, 'delete the farm')
    this.farms.delete(farmId)
  }

  /** Any member gives up their own membership; the only owner may not (migration 0015). */
  private leaveFarm(user: FakeUser, farmId: string): void {
    const role = this.role(user, farmId)
    if (!role) throw new PrivilegeError('not a member of this farm')
    const f = this.farm(farmId)!
    if (role === 'owner' && [...f.members.values()].filter((r) => r === 'owner').length <= 1)
      throw new Error('leave_farm: the only owner cannot leave the farm; use delete_farm')
    f.members.delete(user.id)
  }

  /** The pull, whole or in pages of `limit` rows per table with a cursor per table (migration 0015). */
  private pull(
    user: FakeUser,
    farmId: string,
    since: string | null,
    limit: number | null = null,
    cursor: PullResult['next'] | null = null,
  ): PullResult {
    const role = this.role(user, farmId)
    if (!role) throw new PrivilegeError('not a member of this farm')
    const f = this.farm(farmId)!
    const server_time = this.now()
    const tables: PullResult['tables'] = {}
    const next: NonNullable<PullResult['next']> = {}
    for (const t of SYNC_TABLES) {
      if (role === 'worker' && isHidden(t)) continue
      const strip = new Set(role === 'worker' ? (MONEY_COLUMNS[t] ?? []) : [])
      const after = cursor?.[t]
      let rows = [...f.tables.get(t)!.values()]
        .filter((r) => ms(r.updated_at) > ms(since))
        .filter(
          (r) =>
            !after ||
            ms(r.updated_at) > ms(after.updated_at) ||
            (ms(r.updated_at) === ms(after.updated_at) && r.id.localeCompare(after.id) > 0),
        )
        .sort((x, y) => ms(x.updated_at) - ms(y.updated_at) || x.id.localeCompare(y.id))
      if (limit !== null && rows.length > limit) {
        rows = rows.slice(0, limit)
        const last = rows[rows.length - 1]
        next[t] = { updated_at: last.updated_at, id: last.id }
      }
      tables[t] = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !strip.has(k))) as PulledRow)
    }
    return Object.keys(next).length ? { server_time, tables, next } : { server_time, tables }
  }

  /** The SQL reference_missing (migration 0016): what a new log row points at that the farm does not have. */
  private referenceMissing(f: Farm, t: SyncTable, row: PushRow): string | undefined {
    const live = (table: SyncTable, id: unknown) => {
      const r = typeof id === 'string' ? f.tables.get(table)!.get(id) : undefined
      return !!r && !r.deleted_at
    }
    if (t === 'batch_events') return live('batches', row.batch_id) ? undefined : `batches/${row.batch_id ?? ''}`
    if (t === 'product_logs') return live('products', row.product_id) ? undefined : `products/${row.product_id ?? ''}`
    if (!['feed_logs', 'weight_logs', 'output_logs', 'health_logs', 'pen_moves'].includes(t)) return undefined
    const target: SyncTable | undefined =
      row.target_type === 'animal'
        ? 'animals'
        : row.target_type === 'batch'
          ? 'batches'
          : row.target_type === 'pen'
            ? 'pens'
            : undefined
    if (target && !live(target, row.target_id)) return `${target}/${row.target_id ?? ''}`
    if (t === 'feed_logs' && !live('feed_items', row.feed_item_id)) return `feed_items/${row.feed_item_id ?? ''}`
    if (t === 'pen_moves' && !live('pens', row.pen_id)) return `pens/${row.pen_id ?? ''}`
    return undefined
  }

  private push(user: FakeUser, farmId: string, changes: PushChanges): PushResult {
    const role = this.role(user, farmId)
    if (!role) throw new PrivilegeError('not a member of this farm')
    const f = this.farm(farmId)!
    // Validate before applying anything: a raised error leaves the farm untouched, like the SQL transaction.
    for (const [t, rows] of Object.entries(changes)) {
      if (!(SYNC_TABLES as readonly string[]).includes(t)) throw new Error(`push_changes: unknown table ${t}`)
      if (role === 'worker' && !isWritable(t)) throw new PrivilegeError(`a worker may not write ${t}`)
      if (!Array.isArray(rows)) throw new Error(`push_changes: ${t} must be an array of rows`)
      if (role === 'worker') {
        const money = MONEY_COLUMNS[t as SyncTable] ?? []
        for (const r of rows)
          if (money.some((c) => r[c] !== undefined && r[c] !== null))
            throw new PrivilegeError(`a worker may not write money columns of ${t}`)
      }
    }
    let applied = 0
    const rejected: PushRejection[] = []
    const reject = (table: SyncTable, id: string | null, reason: string) => {
      rejected.push({ table, id, reason })
    }
    // The SQL walks jsonb_each, whose keys come shortest first, then by name: feed_logs before feed_items.
    const inOrder = Object.entries(changes).sort(([a], [b]) => a.length - b.length || (a < b ? -1 : 1))
    for (const [tn, rows] of inOrder) {
      const t = tn as SyncTable
      const store = f.tables.get(t)!
      const money = MONEY_COLUMNS[t] ?? []
      for (const row of rows!) {
        const id = row.id
        if (!id) {
          reject(t, row.id ?? null, 'missing id')
          continue
        }
        if (role === 'worker' && row.deleted_at) {
          reject(t, id, 'workers cannot delete')
          continue
        }
        const unknown = Object.keys(row).filter((k) => k !== 'client_updated_at' && !COLUMNS[t].has(k))
        if (unknown.length) {
          reject(t, id, `unknown columns: ${unknown.join(', ')}`)
          continue
        }
        if (t === 'farms' && id !== farmId) {
          reject(t, id, 'farm id mismatch')
          continue
        }
        const existing = store.get(id)
        if (existing) {
          if (role === 'worker' && existing.created_by !== user.id) {
            reject(t, id, 'not created by caller')
            continue
          }
          if (existing.deleted_at && !row.deleted_at) {
            reject(t, id, 'deleted')
            continue
          } // a soft delete is final
          if (!row.client_updated_at) {
            reject(t, id, 'missing client_updated_at')
            continue
          }
          if (ms(row.client_updated_at) <= ms(existing.updated_at)) {
            reject(t, id, 'stale')
            continue
          }
        }
        if (!existing) {
          const missing = this.referenceMissing(f, t, row)
          if (missing) {
            reject(t, id, `missing reference: ${missing}`)
            continue
          }
        }
        const cols = omit(row, 'client_updated_at', 'updated_at', 'created_by', 'farm_id')
        const next: Row = existing
          ? { ...existing }
          : {
              id,
              created_by: user.id,
              updated_at: '',
              deleted_at: null,
              ...(t === 'farms' ? {} : { farm_id: farmId }),
              ...(DEFAULTS[t] ?? {}),
            }
        for (const [k, v] of Object.entries(cols)) {
          if (existing && role === 'worker' && money.includes(k)) continue // a worker's null never clears the owner's figure
          if (!existing && v === null && DEFAULTS[t]?.[k] !== undefined) continue // not-null column keeps its default
          next[k] = v
        }
        next.updated_at = this.now()
        store.set(id, next)
        applied++
      }
    }
    return { applied, rejected }
  }
}
