import Dexie, { type EntityTable, type Transaction } from 'dexie'
import type {
  Animal,
  Batch,
  BatchCountEvent,
  Breeding,
  CropType,
  Expense,
  Farm,
  FeedItem,
  FeedLog,
  FeedPurchase,
  HealthLog,
  OutputLog,
  Pen,
  PenMove,
  Product,
  ProductLog,
  Role,
  SyncState,
  WeightLog,
} from './types'

export const TABLE_NAMES = [
  'farms',
  'pens',
  'animals',
  'batches',
  'batchEvents',
  'feedItems',
  'feedPurchases',
  'feedLogs',
  'weightLogs',
  'outputLogs',
  'healthLogs',
  'expenses',
  'breedings',
  'penMoves',
  'cropTypes',
  'products',
  'productLogs',
] as const
export type TableName = (typeof TABLE_NAMES)[number]

/**
 * Money fields per local table (camelCase twins of contract.ts MONEY_COLUMNS). On a worker's
 * phone the write hooks drop these from every local write, so the worker's database never
 * holds a price even if some code path tries to store one. feedPurchases and expenses are
 * whole-table money: a worker never receives them and cannot add them (their UI is hidden).
 */
export const LOCAL_MONEY_FIELDS: Partial<Record<TableName, readonly string[]>> = {
  farms: ['marketRates'],
  animals: ['purchasePrice', 'source', 'exitRatePerKg', 'exitPrice'],
  batches: ['purchasePrice'],
  batchEvents: ['price'],
  feedLogs: ['costAtLog'],
  outputLogs: ['pricePerUnit'],
  healthLogs: ['cost'],
  products: ['salePrice', 'rawPrice'],
  productLogs: ['inputCosts', 'pricePerUnit'],
}

/** Marker the sync engine sets on a transaction so the hooks leave pulled rows untouched. */
const REMOTE = Symbol('fc-remote')
type Marked = Transaction & { [REMOTE]?: boolean }

/** Call inside `db.transaction(...)` when applying rows that came from the server. */
export function markRemote(tx: Transaction): void {
  ;(tx as Marked)[REMOTE] = true
}
function isRemote(tx: Transaction | undefined): boolean {
  return !!tx && (tx as Marked)[REMOTE] === true
}

export class FarmDB extends Dexie {
  farms!: EntityTable<Farm, 'id'>
  pens!: EntityTable<Pen, 'id'>
  animals!: EntityTable<Animal, 'id'>
  batches!: EntityTable<Batch, 'id'>
  batchEvents!: EntityTable<BatchCountEvent, 'id'>
  feedItems!: EntityTable<FeedItem, 'id'>
  feedPurchases!: EntityTable<FeedPurchase, 'id'>
  feedLogs!: EntityTable<FeedLog, 'id'>
  weightLogs!: EntityTable<WeightLog, 'id'>
  outputLogs!: EntityTable<OutputLog, 'id'>
  healthLogs!: EntityTable<HealthLog, 'id'>
  expenses!: EntityTable<Expense, 'id'>
  breedings!: EntityTable<Breeding, 'id'>
  penMoves!: EntityTable<PenMove, 'id'>
  cropTypes!: EntityTable<CropType, 'id'>
  products!: EntityTable<Product, 'id'>
  productLogs!: EntityTable<ProductLog, 'id'>
  syncState!: EntityTable<SyncState, 'farmId'>

  /** Role of this phone in its farm; 'owner' until a cloud farm is linked. Kept in step with syncState by src/sync/role.ts. */
  role: Role = 'owner'
  /** True after a local (non-sync) write since the last push. */
  dirty = false
  private writeListeners = new Set<() => void>()

  constructor(name = 'farmers-captain') {
    super(name)
    this.version(1).stores({
      farms: 'id',
      pens: 'id, farmId',
      animals: 'id, farmId, tagNo, status, penId',
      batches: 'id, farmId, status, penId',
      batchEvents: 'id, farmId, batchId, date',
      feedItems: 'id, farmId',
      feedPurchases: 'id, farmId, feedItemId, date',
      feedLogs: 'id, farmId, date, [targetType+targetId]',
      weightLogs: 'id, farmId, date, [targetType+targetId]',
      outputLogs: 'id, farmId, date, [targetType+targetId]',
      healthLogs: 'id, farmId, date, [targetType+targetId]',
      expenses: 'id, farmId, periodStart, [targetType+targetId]',
    })
    this.version(2).stores({
      healthLogs: 'id, farmId, date, nextDueDate, [targetType+targetId]',
      breedings: 'id, farmId, motherId, status, expectedDate',
      penMoves: 'id, farmId, date, [targetType+targetId]',
    })
    // Record-level sync (docs/SYNC_DESIGN.md): every row gets updatedAt / deletedAt (not indexed;
    // the tables are small enough to scan) and syncState holds the cursors of the linked farm.
    this.version(3)
      .stores({ syncState: 'farmId' })
      .upgrade(async (tx) => {
        const now = new Date().toISOString()
        for (const t of TABLE_NAMES) {
          await tx
            .table(t)
            .toCollection()
            .modify((row: { updatedAt?: string }) => {
              if (!row.updatedAt) row.updatedAt = now
            })
        }
      })

    // Crops (item 15): the crop types the farm grows. The new columns on farms, pens, batches,
    // feed items and output logs are not indexed, so they need no store change.
    this.version(4).stores({ cropTypes: 'id, farmId' })

    // Products (item 22): what the farm makes from its produce, and what happened to it.
    // The version before this one could not store these rows or farms.makesProducts, yet moved its
    // pull cursor past them; forgetting the cursor makes the next sync pull everything once.
    this.version(5)
      .stores({ products: 'id, farmId', productLogs: 'id, farmId, productId, date' })
      .upgrade((tx) => tx.table('syncState').toCollection().modify({ lastPulledAt: null }))

    // Arrow functions: the hooks never use Dexie's hook context (`this.onsuccess`), so `this` stays the database.
    for (const t of TABLE_NAMES) {
      const money = LOCAL_MONEY_FIELDS[t] ?? []
      this.table(t).hook('creating', (_pk, obj: Record<string, unknown>, tx) => {
        if (isRemote(tx)) return
        obj.updatedAt = new Date().toISOString()
        if (this.role === 'worker') for (const k of money) delete obj[k]
        this.noteWrite()
      })
      this.table(t).hook('updating', (mods: object, _pk, _obj, tx) => {
        if (isRemote(tx)) return undefined
        const out: Record<string, unknown> = { updatedAt: new Date().toISOString() }
        if (this.role === 'worker')
          for (const k of money) if (k in (mods as Record<string, unknown>)) out[k] = undefined
        this.noteWrite()
        return out
      })
    }
  }

  /** Subscribe to local writes (for the "sync 20 s after the last change" trigger). Returns an unsubscribe. */
  onWrite(fn: () => void): () => void {
    this.writeListeners.add(fn)
    return () => {
      this.writeListeners.delete(fn)
    }
  }

  private noteWrite(): void {
    this.dirty = true
    for (const fn of this.writeListeners) fn()
  }
}

export const db = new FarmDB()

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

/** Soft delete: the row stays, marked deleted, so the deletion syncs to the other phones. */
export async function softDelete(table: TableName, id: string): Promise<void> {
  await db.table(table).update(id, { deletedAt: new Date().toISOString() })
}

/** Everything on this phone, including the sync cursors. Used when opening another farm or deleting the farm. */
export async function wipeLocal(target: FarmDB = db): Promise<void> {
  const tables = [...TABLE_NAMES.map((n) => target.table(n)), target.syncState]
  await target.transaction('rw', tables, async () => {
    for (const t of tables) await t.clear()
  })
  target.dirty = false
}
