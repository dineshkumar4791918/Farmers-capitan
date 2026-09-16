import Dexie, { type EntityTable } from 'dexie'
import type {
  Animal, Batch, BatchCountEvent, Breeding, Expense, Farm, FeedItem, FeedLog, FeedPurchase,
  HealthLog, OutputLog, Pen, PenMove, WeightLog,
} from './types'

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
  }
}

export const db = new FarmDB()

export const TABLE_NAMES = [
  'farms', 'pens', 'animals', 'batches', 'batchEvents', 'feedItems', 'feedPurchases',
  'feedLogs', 'weightLogs', 'outputLogs', 'healthLogs', 'expenses', 'breedings', 'penMoves',
] as const
export type TableName = (typeof TABLE_NAMES)[number]

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}
