// Small in-memory snapshot for component tests: one farm, two feed items (maize at ₹20/kg,
// hay in bundles, never bought), no animals. Tests override what they need.
import type { Snapshot } from '../calc/snapshot'
import type { Farm, FeedItem, FeedPurchase } from '../db/types'

export const FARM: Farm = {
  id: 'farm-1',
  name: 'Test farm',
  currency: 'INR',
  language: 'en',
  speciesWeights: {},
  createdAt: '2026-01-01T00:00:00.000Z',
}
export const MAIZE: FeedItem = { id: 'feed-maize', farmId: FARM.id, name: 'Maize', unit: 'kg' }
export const HAY: FeedItem = { id: 'feed-hay', farmId: FARM.id, name: 'Hay', unit: 'bundle' }
/** 100 kg for ₹2,000: ₹20 per kg. */
export const MAIZE_PURCHASE: FeedPurchase = {
  id: 'buy-1',
  farmId: FARM.id,
  feedItemId: MAIZE.id,
  date: '2026-09-01',
  qty: 100,
  totalCost: 200000,
}
export const TODAY = '2026-09-16'

export function snapshot(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: FARM,
    pens: [],
    animals: [],
    batches: [],
    batchEvents: [],
    feedItems: [MAIZE, HAY],
    feedPurchases: [MAIZE_PURCHASE],
    feedLogs: [],
    weightLogs: [],
    outputLogs: [],
    healthLogs: [],
    expenses: [],
    breedings: [],
    penMoves: [],
    cropTypes: [],
    products: [],
    productLogs: [],
    today: TODAY,
    ...over,
  }
}
