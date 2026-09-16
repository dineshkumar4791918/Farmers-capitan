import type {
  Animal,
  Batch,
  BatchCountEvent,
  Breeding,
  Expense,
  Farm,
  FeedItem,
  FeedLog,
  FeedPurchase,
  HealthLog,
  OutputLog,
  Pen,
  PenMove,
  WeightLog,
} from '../db/types'

/** Everything the calculation engine needs, loaded into memory. */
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
  today: string
}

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
