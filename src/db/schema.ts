// Runtime schemas for the rows in src/db/types.ts: what a backup file and a pulled cloud row
// are checked against before they touch the local database (backlog item 11, "validation at
// the boundaries"). One schema per table, plus the backup file.
//
// Each schema is asserted at the type level (bottom of this file) to infer exactly its row
// type with the money fields optional, so adding a field to a type without adding it here is
// a compile error. Money is optional because a worker's phone never holds it (docs/SYNC_DESIGN.md).
// Unknown keys are stripped (an older or newer app version's file, a column the app does not
// know yet); nothing is refused for carrying extra keys.

import * as v from 'valibot'
import type { TableName } from './db'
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
  WeightLog,
} from './types'

// --- building blocks ---------------------------------------------------------

/** A non-empty string: row ids and the ids rows point at. */
const id = v.pipe(v.string(), v.minLength(1))
/** A plain date, 'YYYY-MM-DD' (types.ts: all dates are ISO date strings). */
const date = v.pipe(v.string(), v.regex(/^\d{4}-\d{2}-\d{2}$/, 'expected a date YYYY-MM-DD'))
/**
 * An ISO 8601 date-time: what the phone writes (2026-09-16T03:00:00.000Z) and what Postgres
 * renders (2026-09-16T03:12:30.123456+00:00); the sync stamps and createdAt.
 */
const datetime = v.pipe(
  v.string(),
  v.regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:?\d{2})$/, 'expected an ISO date-time'),
)
const num = v.number()
/** A quantity: NaN and Infinity would poison every total they are added into. */
const finite = v.pipe(num, v.finite())
const text = v.string()
const opt = <S extends v.GenericSchema>(schema: S) => v.optional(schema)

/** The three sync fields every table carries (types.ts). */
const syncFields = {
  updatedAt: opt(datetime),
  deletedAt: opt(datetime),
  createdBy: opt(text),
}

const animalSpecies = v.picklist(['goat', 'sheep', 'cow', 'buffalo', 'other', 'tree'])
const batchSpecies = v.picklist(['chicken', 'duck', 'quail', 'other', 'crop'])
const species = v.picklist(['goat', 'sheep', 'cow', 'buffalo', 'chicken', 'duck', 'quail', 'other', 'crop', 'tree'])
const areaUnit = v.picklist(['acre', 'cent'])
const inputCategory = v.picklist(['feed', 'fertilizer', 'manure', 'pesticide', 'seed', 'fuel', 'water'])
const targetType = v.picklist(['animal', 'batch', 'pen'])
const animalOrBatch = v.picklist(['animal', 'batch'])
const session = v.picklist(['morning', 'noon', 'evening'])

const growthCurvePoint = v.object({ day: num, weightKg: num, fcr: num, mortalityPct: num })
const growthCurve = v.object({ id, name: text, points: v.array(growthCurvePoint) })
const healthScheduleRow = v.object({
  id,
  species,
  type: v.picklist(['vaccine', 'deworm', 'treatment']),
  name: text,
  firstDueDays: num,
  basis: v.picklist(['birth', 'entry', 'age']),
  repeatDays: opt(num),
})
const rationIngredient = v.object({ feedItemId: id, dryKg: num })
const cropGrade = v.object({ id, name: text, nameTa: opt(text), unit: v.pipe(text, v.minLength(1)), perUnit: opt(num) })
const cropScheduleRow = v.object({
  id,
  kind: v.picklist(['apply', 'harvest']),
  category: opt(inputCategory),
  name: text,
  firstDueDays: num,
  repeatDays: opt(num),
})

// --- one schema per table ----------------------------------------------------

export const FarmSchema = v.object({
  id,
  name: text,
  currency: text,
  language: v.picklist(['en', 'ta']),
  speciesWeights: v.record(text, num),
  createdAt: datetime,
  growthCurves: opt(v.array(growthCurve)),
  marketRates: opt(v.record(text, v.object({ perKgLive: num, enteredOn: date }))),
  demo: opt(v.boolean()),
  ...syncFields,
  healthSchedules: opt(v.array(healthScheduleRow)),
  keeps: opt(v.picklist(['animals', 'crops', 'both'])),
  note: opt(text),
  makesProducts: opt(v.boolean()),
})

export const PenSchema = v.object({
  id,
  farmId: id,
  name: text,
  notes: opt(text),
  kind: opt(v.picklist(['pen', 'plot'])),
  area: opt(num),
  areaUnit: opt(areaUnit),
  ...syncFields,
})

export const AnimalSchema = v.object({
  id,
  farmId: id,
  tagNo: text,
  species: animalSpecies,
  breed: opt(text),
  sex: v.picklist(['male', 'female']),
  dob: opt(date),
  entryDate: date,
  entryType: v.picklist(['purchased', 'born', 'transferred']),
  purchasePrice: opt(num),
  source: opt(text),
  motherId: opt(text),
  penId: opt(text),
  photo: opt(v.instance(Blob)),
  photoAt: opt(text),
  photoSynced: opt(text),
  photoPending: opt(v.boolean()),
  notes: opt(text),
  status: v.picklist(['active', 'sold', 'dead', 'transferred']),
  exitDate: opt(date),
  exitType: opt(v.picklist(['live', 'meat', 'dead', 'transferred'])),
  exitWeightKg: opt(num),
  exitWeightBasis: opt(v.picklist(['live', 'carcass'])),
  exitRatePerKg: opt(num),
  exitPrice: opt(num),
  exitNotes: opt(text),
  ...syncFields,
  targetWeightKg: opt(num),
  kind: opt(v.picklist(['animal', 'tree'])),
  cropTypeId: opt(text),
  bearingFrom: opt(date),
})

export const BatchSchema = v.object({
  id,
  farmId: id,
  name: text,
  species: batchSpecies,
  entryDate: date,
  initialCount: num,
  purchasePrice: opt(num),
  penId: opt(text),
  status: v.picklist(['active', 'closed']),
  closedDate: opt(date),
  notes: opt(text),
  ageAtArrivalDays: opt(num),
  growthCurveId: opt(text),
  ...syncFields,
  kind: opt(v.picklist(['flock', 'layer', 'crop', 'grove'])),
  cropTypeId: opt(text),
  areaPlanted: opt(num),
  areaUnit: opt(areaUnit),
  stageDates: opt(v.record(text, text)),
  bearingFrom: opt(date),
})

export const BatchCountEventSchema = v.object({
  id,
  farmId: id,
  batchId: id,
  date,
  type: v.picklist(['died', 'sold', 'added']),
  count: num,
  totalWeightKg: opt(num),
  price: opt(num),
  notes: opt(text),
  ...syncFields,
})

export const FeedItemSchema = v.object({
  id,
  farmId: id,
  name: text,
  unit: v.picklist(['kg', 'bundle', 'litre', 'bucket', 'mug', 'bag', 'nos']),
  kind: opt(v.literal('ration')),
  recipe: opt(v.array(rationIngredient)),
  yieldWetKg: opt(num),
  unitWetKg: opt(num),
  ...syncFields,
  category: opt(inputCategory),
})

export const FeedPurchaseSchema = v.object({
  id,
  farmId: id,
  feedItemId: id,
  date,
  qty: num,
  totalCost: opt(num),
  ...syncFields,
})

export const FeedLogSchema = v.object({
  id,
  farmId: id,
  date,
  session,
  feedItemId: id,
  qty: num,
  costAtLog: opt(num),
  targetType,
  targetId: id,
  wasted: opt(v.boolean()),
  ...syncFields,
})

export const WeightLogSchema = v.object({
  id,
  farmId: id,
  date,
  targetType: animalOrBatch,
  targetId: id,
  weightKg: num,
  method: v.picklist(['scale', 'estimate']),
  sampleSize: opt(num),
  ...syncFields,
})

export const OutputLogSchema = v.object({
  id,
  farmId: id,
  date,
  session: opt(v.picklist(['morning', 'evening'])),
  targetType: animalOrBatch,
  targetId: id,
  type: v.picklist(['milk', 'eggs', 'manure', 'other', 'harvest']),
  qty: num,
  // A harvest carries its crop type's unit, which may be a name the farmer typed (types.ts OutputUnit).
  unit: v.pipe(text, v.minLength(1)),
  pricePerUnit: opt(num),
  grade: opt(text),
  disposition: v.picklist(['sold', 'home', 'fed_back', 'stored']),
  ...syncFields,
})

export const HealthLogSchema = v.object({
  id,
  farmId: id,
  date,
  targetType,
  targetId: id,
  type: v.picklist(['vaccine', 'deworm', 'treatment', 'checkup']),
  name: text,
  cost: opt(num),
  nextDueDate: opt(date),
  notes: opt(text),
  ...syncFields,
})

export const ExpenseSchema = v.object({
  id,
  farmId: id,
  targetType: v.picklist(['farm', 'animal', 'batch', 'pen']),
  targetId: opt(text),
  category: v.picklist(['labour', 'electricity', 'rent', 'water', 'other']),
  amount: opt(num),
  periodStart: date,
  periodEnd: date,
  notes: opt(text),
  ...syncFields,
})

export const BreedingSchema = v.object({
  id,
  farmId: id,
  motherId: id,
  sireId: opt(text),
  sireNote: opt(text),
  matingDate: opt(date),
  expectedDate: opt(date),
  status: v.picklist(['expecting', 'delivered', 'failed']),
  birthDate: opt(date),
  bornAlive: opt(num),
  stillborn: opt(num),
  notes: opt(text),
  ...syncFields,
})

export const PenMoveSchema = v.object({
  id,
  farmId: id,
  targetType: animalOrBatch,
  targetId: id,
  date,
  fromPenId: opt(text),
  penId: opt(text),
  ...syncFields,
})

export const CropTypeSchema = v.object({
  id,
  farmId: id,
  name: text,
  nameTa: opt(text),
  shape: v.picklist(['season', 'standing', 'fodder']),
  unit: v.pipe(text, v.minLength(1)),
  stages: opt(v.array(text)),
  schedules: opt(v.array(cropScheduleRow)),
  grades: opt(v.array(cropGrade)),
  feedItemId: opt(text),
  notes: opt(text),
  ...syncFields,
})

const productInput = v.object({
  id,
  kind: v.picklist(['own', 'bought', 'stock', 'cost', 'product']),
  qty: opt(finite),
  unit: opt(text),
  from: opt(text),
  feedItemId: opt(text),
  productId: opt(text),
  label: opt(text),
})

export const ProductSchema = v.object({
  id,
  farmId: id,
  name: text,
  nameTa: opt(text),
  unit: v.pipe(text, v.minLength(1)),
  rawType: v.picklist(['milk', 'eggs', 'harvest', 'manure', 'other', 'product']),
  rawCropTypeId: opt(text),
  rawProductId: opt(text),
  keepsDays: opt(num),
  salePrice: opt(num),
  salePriceOn: opt(date),
  rawPrice: opt(num),
  rawPriceOn: opt(date),
  ...syncFields,
})

export const ProductLogSchema = v.object({
  id,
  farmId: id,
  date,
  productId: id,
  type: v.picklist(['made', 'sold', 'home', 'spoiled']),
  qty: finite,
  inputs: opt(v.array(productInput)),
  inputCosts: opt(v.record(text, finite)),
  byProducts: opt(v.array(v.object({ label: text, qty: finite, unit: text }))),
  pricePerUnit: opt(finite),
  notes: opt(text),
  ...syncFields,
})

/** The row schema of every local table (src/db/db.ts TABLE_NAMES). */
export const TABLE_SCHEMAS = {
  farms: FarmSchema,
  pens: PenSchema,
  animals: AnimalSchema,
  batches: BatchSchema,
  batchEvents: BatchCountEventSchema,
  feedItems: FeedItemSchema,
  feedPurchases: FeedPurchaseSchema,
  feedLogs: FeedLogSchema,
  weightLogs: WeightLogSchema,
  outputLogs: OutputLogSchema,
  healthLogs: HealthLogSchema,
  expenses: ExpenseSchema,
  breedings: BreedingSchema,
  penMoves: PenMoveSchema,
  cropTypes: CropTypeSchema,
  products: ProductSchema,
  productLogs: ProductLogSchema,
} as const satisfies Record<TableName, v.GenericSchema>

// --- the backup file ---------------------------------------------------------

/**
 * A backup file (src/db/backup.ts). Each table is optional (a file from an older app version
 * may lack the newer tables) but the file must carry at least one known table; rows keep
 * their sync fields and lose any key the app does not know.
 */
export const BackupFileSchema = v.object({
  app: v.literal('farmers-captain'),
  version: v.literal(1),
  exportedAt: text,
  appVersion: opt(text),
  tables: v.pipe(
    v.object(
      Object.fromEntries(
        Object.entries(TABLE_SCHEMAS).map(([t, s]) => [
          t,
          // A backup carries a photo as text (src/lib/blob.ts), beside the row's own fields.
          opt(v.array(t === 'animals' ? v.object({ ...AnimalSchema.entries, photoData: opt(text) }) : s)),
        ]),
      ) as {
        [K in TableName]: v.OptionalSchema<v.ArraySchema<(typeof TABLE_SCHEMAS)[K], undefined>, undefined>
      },
    ),
    v.check((tables) => Object.values(tables).some((rows) => rows !== undefined), 'no known table in the file'),
  ),
})

// --- checking ----------------------------------------------------------------

export type Check<T> = { ok: true; value: T } | { ok: false; reason: string; path: string }

/** `tables.animals[3].entryDate` from a valibot issue path; '' at the root. */
function pathOf(issue: v.BaseIssue<unknown>): string {
  let out = ''
  for (const item of issue.path ?? []) {
    const k = item.key
    if (typeof k === 'number') out += `[${k}]`
    else out += out ? `.${String(k)}` : String(k)
  }
  return out
}

/** Runs a schema and reports the first problem with a readable path; the value comes back with unknown keys stripped. */
export function check<S extends v.GenericSchema>(schema: S, input: unknown): Check<v.InferOutput<S>> {
  const r = v.safeParse(schema, input)
  if (r.success) return { ok: true, value: r.output }
  const issue = r.issues[0]
  return { ok: false, reason: issue.message, path: pathOf(issue) }
}

/** Checks one row of a local table (a pulled cloud row after mapping, a row of a backup file). */
export function checkRow<T extends TableName>(table: T, row: unknown): Check<v.InferOutput<(typeof TABLE_SCHEMAS)[T]>> {
  return check(TABLE_SCHEMAS[table], row)
}

// --- the schemas cannot drift from types.ts ----------------------------------

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false
type Flat<T> = { [K in keyof T]: T[K] }
/** A row type as it can be on a worker's phone: the money fields optional (docs/SYNC_DESIGN.md). */
type OnPhone<T, Money extends keyof T> = Flat<Omit<T, Money> & Partial<Pick<T, Money>>>
type Out<S extends v.GenericSchema> = Flat<v.InferOutput<S>>
type Assert<T extends true> = T

// Each line fails to compile when a schema and its type disagree on a field or its type.
export type _SchemasMatchTypes = [
  Assert<Equal<Out<typeof FarmSchema>, OnPhone<Farm, 'marketRates'>>>,
  Assert<Equal<Out<typeof PenSchema>, Flat<Pen>>>,
  Assert<Equal<Out<typeof AnimalSchema>, OnPhone<Animal, 'purchasePrice' | 'source' | 'exitRatePerKg' | 'exitPrice'>>>,
  Assert<Equal<Out<typeof BatchSchema>, OnPhone<Batch, 'purchasePrice'>>>,
  Assert<Equal<Out<typeof BatchCountEventSchema>, OnPhone<BatchCountEvent, 'price'>>>,
  Assert<Equal<Out<typeof FeedItemSchema>, Flat<FeedItem>>>,
  Assert<Equal<Out<typeof FeedPurchaseSchema>, OnPhone<FeedPurchase, 'totalCost'>>>,
  Assert<Equal<Out<typeof FeedLogSchema>, OnPhone<FeedLog, 'costAtLog'>>>,
  Assert<Equal<Out<typeof WeightLogSchema>, Flat<WeightLog>>>,
  Assert<Equal<Out<typeof OutputLogSchema>, OnPhone<OutputLog, 'pricePerUnit'>>>,
  Assert<Equal<Out<typeof HealthLogSchema>, OnPhone<HealthLog, 'cost'>>>,
  Assert<Equal<Out<typeof ExpenseSchema>, OnPhone<Expense, 'amount'>>>,
  Assert<Equal<Out<typeof BreedingSchema>, Flat<Breeding>>>,
  Assert<Equal<Out<typeof PenMoveSchema>, Flat<PenMove>>>,
  Assert<Equal<Out<typeof CropTypeSchema>, Flat<CropType>>>,
  Assert<Equal<Out<typeof ProductSchema>, OnPhone<Product, 'salePrice' | 'rawPrice'>>>,
  Assert<Equal<Out<typeof ProductLogSchema>, OnPhone<ProductLog, 'inputCosts' | 'pricePerUnit'>>>,
]
