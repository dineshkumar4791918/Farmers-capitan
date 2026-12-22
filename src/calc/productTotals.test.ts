// computeFarm takes from products only the money that moved and the stock used up (item 22), so it
// must not work out what the farm's own raw material cost: years of batches, on the main thread.
import 'fake-indexeddb/auto'
import { describe, expect, it, vi } from 'vitest'
import { buildDemoFarm } from '../db/demo'
import { buildLoadFarm } from '../db/loadSeed'
import { rawCostOn } from './keeping'
import { productBook } from './products'
import { computeFarm } from './summary'

vi.mock('./keeping', { spy: true })

const TODAY = '2026-09-16'

describe.each([
  ['demo', buildDemoFarm],
  ['load', buildLoadFarm],
])('computeFarm on the %s farm', (_, build) => {
  it('works out no raw cost, and its totals are the ones a fully priced book gives', () => {
    const d = build(TODAY)
    const s = { ...d, farm: d.farms[0], today: TODAY }
    vi.mocked(rawCostOn).mockClear()
    const f = computeFarm(s)
    expect(vi.mocked(rawCostOn).mock.calls.length).toBe(0)

    const without = computeFarm({ ...s, productLogs: [] })
    const book = productBook(s, { full: { s, f: without } })
    // The full book does ask, so the count above would have seen it.
    expect(vi.mocked(rawCostOn).mock.calls.length).toBeGreaterThan(0)
    const cost = book.cashOut + book.stockCost - book.grownStockCost
    expect(book.revenue).toBeGreaterThan(0)
    expect(cost).toBeGreaterThan(0)
    expect(f.productRevenue).toBe(book.revenue)
    expect(f.productCost).toBe(cost)
    expect(f.totalRevenue).toBe(without.totalRevenue + book.revenue)
    expect(f.totalCost).toBe(without.totalCost + cost)
    expect(f.totalProfit).toBe(f.totalRevenue - f.totalCost)
  }, 60_000)
})
