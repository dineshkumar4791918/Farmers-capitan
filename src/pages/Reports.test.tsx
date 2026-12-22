// The figures beside the chart and the ranking (backlog item 21): only on a wide screen, and each
// column shows what its heading says.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { computeFarm } from '../calc/summary'
import type { Snapshot } from '../calc/snapshot'
import type { Animal, Expense, ProductLog } from '../db/types'
import { useFullSnapshot, useFullSummary } from '../hooks/useSnapshot'
import { shareOrDownload } from '../lib/share'
import { WIDE_QUERY } from '../lib/wide'
import { FARM, snapshot } from '../test/fixtures'
import Reports from './Reports'

vi.mock('../hooks/useSnapshot', () => ({ useFullSnapshot: vi.fn(), useFullSummary: vi.fn() }))
vi.mock('../lib/share', () => ({ shareOrDownload: vi.fn() }))

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Bought in July for ₹5,000, ₹300 of medicine in August, sold that month for ₹8,000. */
const GOAT: Animal = {
  id: 'goat-1',
  farmId: FARM.id,
  tagNo: 'G-1',
  species: 'goat',
  sex: 'male',
  entryDate: '2026-07-10',
  entryType: 'purchased',
  purchasePrice: 500000,
  status: 'sold',
  exitDate: '2026-08-20',
  exitPrice: 800000,
}
const EXPENSE: Expense = {
  id: 'expense-1',
  farmId: FARM.id,
  targetType: 'animal',
  targetId: GOAT.id,
  category: 'other',
  amount: 30000,
  periodStart: '2026-08-01',
  periodEnd: '2026-08-01',
}

function show(wide: boolean, over: Partial<Snapshot> = {}) {
  vi.stubGlobal('matchMedia', (query: string) =>
    Object.assign(new EventTarget(), { matches: wide && query === WIDE_QUERY }),
  )
  // The fixture's own feed purchase, ₹2,000 in September, is the third month with money in it.
  const s = snapshot({ animals: [GOAT], expenses: [EXPENSE], ...over })
  vi.mocked(useFullSnapshot).mockReturnValue(s)
  vi.mocked(useFullSummary).mockReturnValue(computeFarm(s))
  render(
    <MemoryRouter>
      <Reports s={{ ...s, windowFrom: '2026-01-01' }} />
    </MemoryRouter>,
  )
}

/** The table's rows, headings first, as the text of their cells. */
function cellsOf(name: string): (string | null)[][] {
  const rows = within(screen.getByRole('table', { name })).getAllByRole('row')
  return rows.map((row) => [...row.children].map((cell) => cell.textContent))
}

test('on a phone the reports have no tables', () => {
  show(false)
  expect(screen.getByRole('heading', { name: 'Monthly cash flow' })).toBeInTheDocument()
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

test('on wide the cash flow has a table: money in, money out and the net, month by month', () => {
  show(true)
  const [head, ...rows] = cellsOf('Monthly cash flow')
  expect(head).toEqual(['Month', 'Money in', 'Money out', 'Net'])
  expect(rows.slice(-4)).toEqual([
    ['Jul 2026', '₹0', '₹5,000', '-₹5,000'],
    ['Aug 2026', '₹8,000', '₹300', '+₹7,700'],
    ['Sep 2026', '₹0', '₹2,000', '-₹2,000'],
    ['Total', '₹8,000', '₹7,300', '+₹700'],
  ])
})

test('on wide the ranking has a table: revenue, cost and profit of each animal', () => {
  show(true)
  expect(cellsOf('Profit by animal')).toEqual([
    ['Name', 'Revenue', 'Cost', 'Profit'],
    ['G-1', '₹8,000', '₹5,300', '+₹2,700'],
  ])
})

test('the money file lists what products sold for and what was paid for them, by name', async () => {
  const log = (over: Partial<ProductLog>): ProductLog => ({
    id: 'made',
    farmId: FARM.id,
    date: '2026-09-10',
    productId: 'paneer',
    type: 'made',
    qty: 7.5,
    ...over,
  })
  show(false, {
    products: [{ id: 'paneer', farmId: FARM.id, name: 'Paneer', unit: 'kg', rawType: 'milk' }],
    productLogs: [
      log({
        inputs: [
          { id: 'milk', kind: 'bought', qty: 10, unit: 'litre', from: 'Neighbour' },
          { id: 'maize', kind: 'stock', feedItemId: 'feed-maize', qty: 3 },
          { id: 'labour', kind: 'cost', label: 'Labour' },
        ],
        inputCosts: { milk: 42000, labour: 19000 },
      }),
      log({ id: 'sold', type: 'sold', date: '2026-09-12', qty: 5, pricePerUnit: 38000 }),
      log({ id: 'unpriced', type: 'sold', date: '2026-09-13', qty: 2 }),
    ],
  })
  fireEvent.click(screen.getByRole('button', { name: 'Money and health' }))
  await waitFor(() => expect(shareOrDownload).toHaveBeenCalled())
  const text = await vi.mocked(shareOrDownload).mock.calls[0][0].text()
  expect(text.split('\r\n').filter((line) => line.includes('Paneer'))).toEqual([
    '2026-09-10,product,bought,Paneer,Neighbour 10 litre,420,',
    '2026-09-10,product,cost,Paneer,Labour,190,',
    '2026-09-12,product,sold,Paneer,5 kg,1900,',
    '2026-09-13,product,sold,Paneer,2 kg,,', // no price entered: no figure, not a 0
  ])
})

test('an animal that lost weight has a negative number for its gain in the file, not a text', async () => {
  vi.mocked(shareOrDownload).mockClear()
  const weight = (id: string, date: string, weightKg: number) => ({
    id,
    farmId: FARM.id,
    date,
    targetType: 'animal' as const,
    targetId: GOAT.id,
    weightKg,
    method: 'scale' as const,
  })
  show(false, { weightLogs: [weight('w1', '2026-07-11', 22), weight('w2', '2026-07-21', 20)] })
  fireEvent.click(screen.getByRole('button', { name: 'Animals and batches' }))
  await waitFor(() => expect(shareOrDownload).toHaveBeenCalled())
  const text = await vi.mocked(shareOrDownload).mock.calls[0][0].text()
  const [head, row] = text.split('\r\n').map((line) => line.split(','))
  expect(row[head.indexOf('adg_kg')]).toBe('-0.2')
})

test('the feed per kilo gained is a number in the file, with no comma in a large one', async () => {
  vi.mocked(shareOrDownload).mockClear()
  const on = { farmId: FARM.id, targetType: 'animal' as const, targetId: GOAT.id }
  show(false, {
    weightLogs: [
      { ...on, id: 'w1', date: '2026-07-11', weightKg: 22, method: 'scale' },
      { ...on, id: 'w2', date: '2026-07-21', weightKg: 24, method: 'scale' },
    ],
    feedLogs: [{ ...on, id: 'fed', date: '2026-07-15', session: 'morning', feedItemId: 'feed-maize', qty: 2500 }],
  })
  fireEvent.click(screen.getByRole('button', { name: 'Animals and batches' }))
  await waitFor(() => expect(shareOrDownload).toHaveBeenCalled())
  const text = await vi.mocked(shareOrDownload).mock.calls[0][0].text()
  expect(text).toContain(',0.2,1250,')
})
