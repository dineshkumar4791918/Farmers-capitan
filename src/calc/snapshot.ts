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
} from '../db/types'

/**
 * Everything the calculation engine needs, loaded into memory.
 *
 * `windowFrom` says how much history is in it. Absent or null means all of it. A date means the
 * log tables hold that date onwards only (src/db/loaders.ts), which is what the morning screen
 * and the day's log list read, because they ask about recent days and a farm's whole history is
 * not worth reading to answer them.
 *
 * A figure about a lifetime — an animal's feed cost, its FCR, its profit — cannot be got from a
 * window, and a wrong profit is worse than a slow one. So the functions that compute one take
 * `FullSnapshot`, and a `WindowedSnapshot` is not assignable to it: the mistake is a compile
 * error rather than a number that is quietly too small. A plain `Snapshot` with no `windowFrom`
 * at all stays assignable to both, so every fixture and test that built one still does.
 */
export interface Snapshot {
  farm: Farm
  pens: Pen[]
  animals: Animal[]
  batches: Batch[]
  batchEvents: BatchCountEvent[]
  feedItems: FeedItem[]
  feedPurchases: FeedPurchase[]
  feedLogs: FeedLog[]
  weightLogs: WeightLog[]
  outputLogs: OutputLog[]
  healthLogs: HealthLog[]
  expenses: Expense[]
  breedings: Breeding[]
  penMoves: PenMove[]
  cropTypes: CropType[]
  products: Product[]
  productLogs: ProductLog[]
  today: string
}

/**
 * A snapshot that holds the whole history. `windowFrom?: never` is the marker: a plain Snapshot
 * has no such property and is assignable, a WindowedSnapshot has one and is not, so every
 * fixture and every test that builds a Snapshot keeps working unchanged.
 */
export type FullSnapshot = Snapshot & { windowFrom?: never }

/**
 * A snapshot whose log tables start at `windowFrom` (src/db/loaders.ts). Fine for recent days
 * and for anything that reads the herd; not for a figure about a lifetime, which is why it is
 * not assignable to FullSnapshot.
 */
export type WindowedSnapshot = Snapshot & { windowFrom: string }

export type Target = { type: 'animal'; row: Animal } | { type: 'batch'; row: Batch }

export function targetKey(type: string, id: string): string {
  return `${type}:${id}`
}

export function allTargets(s: Snapshot): Target[] {
  return [
    ...s.animals.map((row) => ({ type: 'animal' as const, row })),
    ...s.batches.map((row) => ({ type: 'batch' as const, row })),
  ]
}
