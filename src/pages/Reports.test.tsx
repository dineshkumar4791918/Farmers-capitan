// The figures beside the chart and the ranking (backlog item 21): only on a wide screen, and each
// column shows what its heading says.
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import { computeFarm } from '../calc/summary'
import type { Animal, Expense } from '../db/types'
import { useFullSnapshot, useFullSummary } from '../hooks/useSnapshot'
import { WIDE_QUERY } from '../lib/wide'
import { FARM, snapshot } from '../test/fixtures'
import Reports from './Reports'

vi.mock('../hooks/useSnapshot', () => ({ useFullSnapshot: vi.fn(), useFullSummary: vi.fn() }))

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

function show(wide: boolean) {
  vi.stubGlobal('matchMedia', (query: string) =>
    Object.assign(new EventTarget(), { matches: wide && query === WIDE_QUERY }),
  )
  // The fixture's own feed purchase, ₹2,000 in September, is the third month with money in it.
  const s = snapshot({ animals: [GOAT], expenses: [EXPENSE] })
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
