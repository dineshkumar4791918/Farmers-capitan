// camelCase (src/db/types.ts) <-> snake_case (supabase/schema.sql), one entry per synced table.
//
// The maps are typed against the TypeScript row types, so adding a field to a type without
// deciding its column name is a compile error, and mapping.test.ts checks every column name
// against schema.sql (the readable snapshot of supabase/migrations/, which sql.test.ts proves
// identical to the migrations) and the money lists in contract.ts, so a rename cannot drift.
// Photos are not synced. farm_id, created_by, updated_at and deleted_at are the server's
// columns (contract.ts ServerMeta) and are handled by toRemote / toLocal, not listed here.

import type { TableName } from '../db/db'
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
  WeightLog,
} from '../db/types'
import { MONEY_COLUMNS, WORKER_WRITABLE_TABLES, type PulledRow, type PushRow, type SyncTable } from './contract'

/** The fields of a row type that travel to the server: everything except farmId, the photo and the sync metadata. */
/** `demo` marks the sample farm on this phone only and is never synced. */
/** `photoSynced` and `photoPending` are this phone's bookkeeping of the photo store and never synced either. */
type Synced<T> = Exclude<
  keyof T,
  'farmId' | 'photo' | 'photoSynced' | 'photoPending' | 'updatedAt' | 'deletedAt' | 'createdBy' | 'demo'
>
type Columns<T> = Readonly<Record<Synced<T>, string>>

const FARMS: Columns<Farm> = {
  id: 'id',
  name: 'name',
  currency: 'currency',
  language: 'language',
  speciesWeights: 'species_weights',
  createdAt: 'created_at',
  growthCurves: 'growth_curves',
  marketRates: 'market_rates',
  healthSchedules: 'health_schedules',
  keeps: 'keeps',
  note: 'note',
  makesProducts: 'makes_products',
}
const PENS: Columns<Pen> = { id: 'id', name: 'name', notes: 'notes', kind: 'kind', area: 'area', areaUnit: 'area_unit' }
const ANIMALS: Columns<Animal> = {
  id: 'id',
  tagNo: 'tag_no',
  species: 'species',
  breed: 'breed',
  sex: 'sex',
  dob: 'dob',
  entryDate: 'entry_date',
  entryType: 'entry_type',
  purchasePrice: 'purchase_price',
  source: 'source',
  motherId: 'mother_id',
  penId: 'pen_id',
  notes: 'notes',
  status: 'status',
  exitDate: 'exit_date',
  exitType: 'exit_type',
  exitWeightKg: 'exit_weight_kg',
  exitWeightBasis: 'exit_weight_basis',
  exitRatePerKg: 'exit_rate_per_kg',
  exitPrice: 'exit_price',
  exitNotes: 'exit_notes',
  targetWeightKg: 'target_weight_kg',
  kind: 'kind',
  cropTypeId: 'crop_type_id',
  bearingFrom: 'bearing_from',
  photoAt: 'photo_at',
}
const BATCHES: Columns<Batch> = {
  id: 'id',
  name: 'name',
  species: 'species',
  entryDate: 'entry_date',
  initialCount: 'initial_count',
  purchasePrice: 'purchase_price',
  penId: 'pen_id',
  status: 'status',
  closedDate: 'closed_date',
  notes: 'notes',
  ageAtArrivalDays: 'age_at_arrival_days',
  growthCurveId: 'growth_curve_id',
  kind: 'kind',
  cropTypeId: 'crop_type_id',
  areaPlanted: 'area_planted',
  areaUnit: 'area_unit',
  stageDates: 'stage_dates',
  bearingFrom: 'bearing_from',
}
const BATCH_EVENTS: Columns<BatchCountEvent> = {
  id: 'id',
  batchId: 'batch_id',
  date: 'date',
  type: 'type',
  count: 'count',
  totalWeightKg: 'total_weight_kg',
  price: 'price',
  notes: 'notes',
}
const FEED_ITEMS: Columns<FeedItem> = {
  id: 'id',
  name: 'name',
  unit: 'unit',
  kind: 'kind',
  recipe: 'recipe',
  yieldWetKg: 'yield_wet_kg',
  unitWetKg: 'unit_wet_kg',
  category: 'category',
}
const FEED_PURCHASES: Columns<FeedPurchase> = {
  id: 'id',
  feedItemId: 'feed_item_id',
  date: 'date',
  qty: 'qty',
  totalCost: 'total_cost',
}
const FEED_LOGS: Columns<FeedLog> = {
  id: 'id',
  date: 'date',
  session: 'session',
  feedItemId: 'feed_item_id',
  qty: 'qty',
  costAtLog: 'cost_at_log',
  targetType: 'target_type',
  targetId: 'target_id',
  wasted: 'wasted',
}
const WEIGHT_LOGS: Columns<WeightLog> = {
  id: 'id',
  date: 'date',
  targetType: 'target_type',
  targetId: 'target_id',
  weightKg: 'weight_kg',
  method: 'method',
  sampleSize: 'sample_size',
}
const OUTPUT_LOGS: Columns<OutputLog> = {
  id: 'id',
  date: 'date',
  session: 'session',
  targetType: 'target_type',
  targetId: 'target_id',
  type: 'type',
  qty: 'qty',
  unit: 'unit',
  pricePerUnit: 'price_per_unit',
  grade: 'grade',
  disposition: 'disposition',
}
const HEALTH_LOGS: Columns<HealthLog> = {
  id: 'id',
  date: 'date',
  targetType: 'target_type',
  targetId: 'target_id',
  type: 'type',
  name: 'name',
  cost: 'cost',
  nextDueDate: 'next_due_date',
  notes: 'notes',
}
const EXPENSES: Columns<Expense> = {
  id: 'id',
  targetType: 'target_type',
  targetId: 'target_id',
  category: 'category',
  amount: 'amount',
  periodStart: 'period_start',
  periodEnd: 'period_end',
  notes: 'notes',
}
const BREEDINGS: Columns<Breeding> = {
  id: 'id',
  motherId: 'mother_id',
  sireId: 'sire_id',
  sireNote: 'sire_note',
  matingDate: 'mating_date',
  expectedDate: 'expected_date',
  status: 'status',
  birthDate: 'birth_date',
  bornAlive: 'born_alive',
  stillborn: 'stillborn',
  notes: 'notes',
}
const PEN_MOVES: Columns<PenMove> = {
  id: 'id',
  targetType: 'target_type',
  targetId: 'target_id',
  date: 'date',
  fromPenId: 'from_pen_id',
  penId: 'pen_id',
}
const CROP_TYPES: Columns<CropType> = {
  id: 'id',
  name: 'name',
  nameTa: 'name_ta',
  shape: 'shape',
  unit: 'unit',
  stages: 'stages',
  schedules: 'schedules',
  grades: 'grades',
  feedItemId: 'feed_item_id',
  notes: 'notes',
}
const PRODUCTS: Columns<Product> = {
  id: 'id',
  name: 'name',
  nameTa: 'name_ta',
  unit: 'unit',
  rawType: 'raw_type',
  rawCropTypeId: 'raw_crop_type_id',
  rawProductId: 'raw_product_id',
  keepsDays: 'keeps_days',
  salePrice: 'sale_price',
  salePriceOn: 'sale_price_on',
  rawPrice: 'raw_price',
  rawPriceOn: 'raw_price_on',
}
const PRODUCT_LOGS: Columns<ProductLog> = {
  id: 'id',
  date: 'date',
  productId: 'product_id',
  type: 'type',
  qty: 'qty',
  inputs: 'inputs',
  inputCosts: 'input_costs',
  byProducts: 'by_products',
  pricePerUnit: 'price_per_unit',
  notes: 'notes',
}

export interface TableMapping {
  /** The Dexie table. */
  local: TableName
  /** TypeScript field -> SQL column. */
  columns: Readonly<Record<string, string>>
}

export const TABLES: Readonly<Record<SyncTable, TableMapping>> = {
  farms: { local: 'farms', columns: FARMS },
  pens: { local: 'pens', columns: PENS },
  animals: { local: 'animals', columns: ANIMALS },
  batches: { local: 'batches', columns: BATCHES },
  batch_events: { local: 'batchEvents', columns: BATCH_EVENTS },
  feed_items: { local: 'feedItems', columns: FEED_ITEMS },
  feed_purchases: { local: 'feedPurchases', columns: FEED_PURCHASES },
  feed_logs: { local: 'feedLogs', columns: FEED_LOGS },
  weight_logs: { local: 'weightLogs', columns: WEIGHT_LOGS },
  output_logs: { local: 'outputLogs', columns: OUTPUT_LOGS },
  health_logs: { local: 'healthLogs', columns: HEALTH_LOGS },
  expenses: { local: 'expenses', columns: EXPENSES },
  breedings: { local: 'breedings', columns: BREEDINGS },
  pen_moves: { local: 'penMoves', columns: PEN_MOVES },
  crop_types: { local: 'cropTypes', columns: CROP_TYPES },
  products: { local: 'products', columns: PRODUCTS },
  product_logs: { local: 'productLogs', columns: PRODUCT_LOGS },
}

/** Local field name of a money column, e.g. ('animals', 'purchase_price') -> 'purchasePrice'. */
export function localMoneyFields(table: SyncTable): string[] {
  const cols = TABLES[table].columns
  const money = new Set(MONEY_COLUMNS[table] ?? [])
  return Object.entries(cols)
    .filter(([, sql]) => money.has(sql))
    .map(([ts]) => ts)
}

export function isWorkerWritable(table: SyncTable): boolean {
  return (WORKER_WRITABLE_TABLES as readonly string[]).includes(table)
}

/** A local row as stored in Dexie: the typed fields plus the sync metadata. */
export type LocalRow = { id: string; updatedAt?: string; deletedAt?: string; createdBy?: string } & Record<
  string,
  unknown
>

/**
 * A local row as a push_changes row: every column in snake_case (undefined -> null, so a
 * cleared field clears the column), plus client_updated_at and deleted_at. Workers never send
 * money columns (the server refuses any value but null) and only writable tables; for
 * another table the result is undefined and the caller skips it.
 */
export function toRemote(table: SyncTable, row: LocalRow, role: Role): PushRow | undefined {
  if (role === 'worker' && !isWorkerWritable(table)) return undefined
  const out: Record<string, unknown> = {}
  for (const [ts, sql] of Object.entries(TABLES[table].columns)) {
    const v = row[ts]
    out[sql] = v === undefined ? null : v
  }
  // Workers omit money columns (the server also accepts null, but omitting keeps a
  // not-null column such as health_logs.cost at its default on insert).
  if (role === 'worker') for (const c of MONEY_COLUMNS[table] ?? []) delete out[c]
  out.client_updated_at = row.updatedAt ?? new Date(0).toISOString()
  out.deleted_at = row.deletedAt ?? null
  return out as PushRow
}

/**
 * A pulled row as a local row. Null and absent columns (the money a worker never gets) become
 * absent fields. `updatedAt` is the local stamp the engine chooses (see engine.ts), never
 * the server clock, so "still to be pushed" is decided on the phone's clock alone.
 */
export function toLocal(table: SyncTable, row: PulledRow, farmId: string, updatedAt: string): LocalRow {
  const out: Record<string, unknown> = {}
  if (table !== 'farms') out.farmId = farmId
  for (const [ts, sql] of Object.entries(TABLES[table].columns)) {
    const v = row[sql]
    if (v !== undefined && v !== null) out[ts] = v
  }
  out.updatedAt = updatedAt
  if (row.deleted_at) out.deletedAt = row.deleted_at
  if (row.created_by) out.createdBy = row.created_by
  return out as LocalRow
}
