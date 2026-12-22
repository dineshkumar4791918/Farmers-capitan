// Feed that went into a product leaves the stock the way feed given to an animal does (item 22),
// whether the totals are streamed off the database or added up from a snapshot.
import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test } from 'vitest'
import { FarmDB } from '../db/db'
import { readFeedTotals } from '../db/loaders'
import type { FeedItem, FeedLog, Product, ProductLog } from '../db/types'
import { FARM, HAY, MAIZE, MAIZE_PURCHASE, TODAY, snapshot } from '../test/fixtures'
import { addDays } from './dates'
import { feedStocks, feedStocksFrom } from './feed'
import { chargeFeedLog } from './ration'
import type { Snapshot } from './snapshot'

const farmId = FARM.id
const ago = (n: number) => addDays(TODAY, -n)
/** Half maize, half hay, fed dry: a kilo of it is half a kilo of each. */
const MIX: FeedItem = {
  id: 'feed-mix',
  farmId,
  name: 'Mix',
  unit: 'kg',
  kind: 'ration',
  yieldWetKg: 10,
  recipe: [
    { feedItemId: MAIZE.id, dryKg: 5 },
    { feedItemId: HAY.id, dryKg: 5 },
  ],
}
const SWEET: Product = { id: 'sweet', farmId, name: 'Sweet', unit: 'kg', rawType: 'other' }

/** The same draws, once as feed logs and once as the stock inputs of a batch. */
const DRAWS = [
  { feedItemId: MAIZE.id, qty: 4, date: ago(40) },
  { feedItemId: MAIZE.id, qty: 7, date: ago(3) },
  { feedItemId: MIX.id, qty: 6, date: ago(13) },
  { feedItemId: MIX.id, qty: 2, date: ago(14) },
]
const asFed = DRAWS.map((d, i): FeedLog => ({
  id: `f${i}`,
  farmId,
  session: 'morning',
  targetType: 'pen',
  targetId: 'p',
  ...d,
}))
const asInputs = DRAWS.map(({ date, feedItemId, qty }, i): ProductLog => ({
  id: `m${i}`,
  farmId,
  date,
  productId: SWEET.id,
  type: 'made',
  qty: 1,
  inputs: [{ id: 'i', kind: 'stock', feedItemId, qty }],
}))
const farm = (over: Partial<Snapshot>) => snapshot({ feedItems: [MAIZE, HAY, MIX], products: [SWEET], ...over })

let db: FarmDB
let n = 0
async function streamed(s: Snapshot, gone: ProductLog[] = []) {
  db = new FarmDB(`feed-${Date.now()}-${++n}`)
  await db.feedItems.bulkAdd(s.feedItems)
  await db.feedPurchases.bulkAdd(s.feedPurchases)
  await db.feedLogs.bulkAdd(s.feedLogs)
  await db.products.bulkAdd(s.products)
  await db.productLogs.bulkAdd([...s.productLogs, ...gone])
  return feedStocksFrom(s.feedItems, await readFeedTotals(db, s.today, s.feedItems, chargeFeedLog))
}
afterEach(() => db?.delete())

describe('a stock input', () => {
  test('a stock input draws feed stock exactly as a feed log does, streamed and from a snapshot', async () => {
    const fed = farm({ feedLogs: asFed })
    const used = farm({ productLogs: asInputs })
    const stocks = feedStocks(used)
    const maize = stocks.find((x) => x.item.id === MAIZE.id)!
    // 11 kg of it alone and half of 8 units of the mix, of the 100 bought.
    expect(maize.usedQty).toBeCloseTo(15)
    expect(maize.stockQty).toBeCloseTo(MAIZE_PURCHASE.qty - 15)
    // The fortnight has 7 kg and half of 6 units; the batches of 14 and 40 days ago are before it.
    expect(maize.dailyUsage).toBeCloseTo((7 + 3) / 14)

    expect(stocks).toEqual(feedStocks(fed))
    expect(await streamed(used)).toEqual(stocks)
    expect(await streamed(fed)).toEqual(stocks)
  })

  test('a batch that was deleted, or whose product is gone, draws nothing', async () => {
    const orphan = { ...asInputs[1], id: 'orphan', productId: 'gone' }
    const s = farm({ productLogs: [asInputs[0], orphan] })
    const stocks = feedStocks(s)
    expect(stocks.find((x) => x.item.id === MAIZE.id)!.usedQty).toBe(4)
    const deleted = { ...asInputs[1], deletedAt: '2026-09-15T00:00:00.000Z' }
    expect(await streamed(s, [deleted])).toEqual(stocks)
  })
})
