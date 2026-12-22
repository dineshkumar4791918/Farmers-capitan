// The RPC contract between the app and the SQL in supabase/functions.sql.
//
// Every call goes through supabase.rpc(<name>, <args>); the client never reads
// or writes the tables directly. Rows travel in snake_case (one key per column
// of the Postgres table, see supabase/schema.sql); the client maps to and from
// the camelCase fields in src/db/types.ts. Photos are not synced.
//
// The constants here mirror the SQL constants (sync_tables(), money_columns(),
// worker_writable_tables(), worker_hidden_tables()). contract.test.ts reads the
// .sql files and fails when the two drift.

export type Role = 'owner' | 'worker'

/** Every synced table, in the order the server returns them. `farms` holds one row: the farm itself. */
export const SYNC_TABLES = [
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
  'crop_types',
  'products',
  'product_logs',
] as const
export type SyncTable = (typeof SYNC_TABLES)[number]

/**
 * Columns a worker must never see. Removed from every row of a worker's pull and
 * refused (insufficient_privilege) when present with a non-null value in a worker's push.
 */
export const MONEY_COLUMNS: Partial<Record<SyncTable, readonly string[]>> = {
  farms: ['market_rates'],
  animals: ['purchase_price', 'source', 'exit_rate_per_kg', 'exit_price'],
  batches: ['purchase_price'],
  batch_events: ['price'],
  feed_logs: ['cost_at_log'],
  output_logs: ['price_per_unit'],
  health_logs: ['cost'],
  products: ['sale_price', 'raw_price'],
  product_logs: ['input_costs', 'price_per_unit'],
}

/** Tables a worker never receives from pull_changes and may not push at all. */
export const WORKER_HIDDEN_TABLES = ['feed_purchases', 'expenses'] as const satisfies readonly SyncTable[]

/** Tables a worker may push (insert, and update of rows the worker created; never delete). */
export const WORKER_WRITABLE_TABLES = [
  'batch_events',
  'feed_logs',
  'weight_logs',
  'output_logs',
  'health_logs',
  'pen_moves',
  'product_logs',
] as const satisfies readonly SyncTable[]

/** Names of the SQL functions, as passed to supabase.rpc(). */
export const RPC = {
  myRole: 'my_role',
  myFarms: 'my_farms',
  createFarm: 'create_farm',
  inviteMember: 'invite_member',
  cancelInvite: 'cancel_invite',
  acceptInvites: 'accept_invites',
  listMembers: 'list_members',
  removeMember: 'remove_member',
  leaveFarm: 'leave_farm',
  deleteFarm: 'delete_farm',
  pullChanges: 'pull_changes',
  pushChanges: 'push_changes',
  farmUsage: 'farm_usage',
  reportError: 'report_error',
} as const

/**
 * Columns the server adds to every synced row. Timestamps are Postgres timestamptz
 * rendered as JSON strings ("2026-09-16T10:00:00.123456+00:00"); parse with new Date().
 */
export interface ServerMeta {
  /** Auth user id that first inserted the row. Workers may only update rows where this is their own id. */
  created_by: string | null
  /** Server clock at the last write. The pull cursor and the last-writer-wins order. */
  updated_at: string
  /** Soft delete. Rows are never removed from a pull; the client drops them locally. */
  deleted_at: string | null
}

/** A row as returned by pull_changes: table columns in snake_case plus the server columns. */
export type PulledRow = ServerMeta & { id: string; farm_id?: string } & Record<string, unknown>

/**
 * A row as sent to push_changes. Send every column of the row (absent keys are left
 * untouched on update, null clears a column). `client_updated_at` is the phone's
 * `updatedAt`; the row is applied only when the stored row is missing or this is
 * newer than the stored `updated_at`. farm_id, created_by and updated_at are
 * ignored if present. Workers must send money columns as null or omit them.
 */
export type PushRow = { id: string; client_updated_at: string; deleted_at?: string | null } & Record<string, unknown>

/** pull_changes(p_farm_id, p_since) */
export interface PullArgs {
  p_farm_id: string
  /** null or omitted = everything. Use the previous result's server_time. */
  p_since: string | null
}

export interface PullResult {
  /** Server clock at the start of the pull. Store it as the next p_since. */
  server_time: string
  /** One array per table. Workers do not get WORKER_HIDDEN_TABLES and their rows lack MONEY_COLUMNS. */
  tables: Partial<Record<SyncTable, PulledRow[]>>
  /** Present when a page was cut short (p_limit): where the next page of each such table starts. Pass back as p_cursor. */
  next?: Partial<Record<SyncTable, PullCursor>>
}

/** The (updated_at, id) of the last row a page carried for one table (migration 0015). */
export interface PullCursor {
  updated_at: string
  id: string
}

/** push_changes(p_farm_id, p_changes) */
export type PushChanges = Partial<Record<SyncTable, PushRow[]>>

export interface PushArgs {
  p_farm_id: string
  p_changes: PushChanges
}

export interface PushRejection {
  table: SyncTable
  id: string | null
  /**
   * 'stale' (an equal or newer version is stored), 'deleted' (the stored row is soft-deleted
   * and this row is not: a delete is final), 'missing client_updated_at',
   * 'not created by caller' (worker editing someone else's row), 'workers cannot delete',
   * 'farm is full' (the row ceiling of migration 0008; only new rows are refused),
   * 'unknown columns: ...', 'farm id mismatch', 'missing id', or the Postgres error text
   * for a row that failed a constraint. A rejection never aborts the other rows.
   */
  reason: string
}

export interface PushResult {
  applied: number
  rejected: PushRejection[]
}

/** One entry of my_farms(). */
export interface FarmMembership {
  farm_id: string
  name: string
  currency: string
  role: Role
  updated_at: string
}

/** list_members(p_farm_id), owner only. */
export interface FarmMembers {
  members: { user_id: string; email: string | null; role: Role; created_at: string }[]
  invites: { id: string; email: string; role: Role; created_at: string }[]
}

/**
 * Errors: a non-member calling pull_changes / push_changes, a worker pushing a
 * table outside WORKER_WRITABLE_TABLES or a money column with a value, and any
 * owner-only function called by someone else, all raise a Postgres error with
 * SQLSTATE 42501 whose message starts with this prefix. Nothing from that push
 * is applied.
 */
export const INSUFFICIENT_PRIVILEGE = 'insufficient_privilege'

/**
 * Pull cursor safety margin. updated_at is the transaction start time, so a write
 * that committed just after a pull may carry an updated_at slightly before that
 * pull's server_time. Re-pulling from server_time minus this margin closes the gap;
 * re-applying an unchanged row is harmless under last-writer-wins.
 */
export const PULL_OVERLAP_MS = 60_000

/**
 * Rows per push_changes call. A push is one Postgres transaction and one HTTP request; a
 * phone back from weeks offline may hold thousands of rows (~170 bytes and ~0.3 ms each in
 * PGlite), which one request would carry into a statement timeout or a dropped upload with
 * nothing applied. The engine sends pending rows oldest first in chunks of this size and
 * advances its cursor after each, so a run that dies mid-way resumes where it stopped.
 */
export const PUSH_CHUNK_ROWS = 500

/**
 * Rows per table per pull_changes page (migration 0015). A first pull of a large farm comes
 * down in pages this size rather than as one response the phone must hold whole.
 */
export const PULL_PAGE_ROWS = 2000

/** farm_usage(p_farm_id): what the farm is using against the quotas of migration 0008. */
export interface FarmUsage {
  rows: number
  max_rows: number
  farms: number
  max_farms: number
}

/**
 * Fraction of the row ceiling at which the Cloud screen starts warning. A farm is refused new
 * rows at the ceiling, and a farmer should hear about that weeks before it happens, not on the
 * morning a feed log will not save.
 */
export const USAGE_WARN_AT = 0.8
