import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { ReportTable } from './ReportTable'

afterEach(cleanup)

test('a report table is a real table', () => {
  render(
    <ReportTable
      caption="Monthly cash flow"
      columns={[
        { key: 'month', label: 'Month' },
        { key: 'net', label: 'Net', numeric: true },
      ]}
      rows={[
        { month: 'Nov 2026', net: '₹10' },
        { month: 'Dec 2026', net: '₹20' },
      ]}
      foot={{ month: 'Total', net: '₹30' }}
    />,
  )
  const table = screen.getByRole('table', { name: 'Monthly cash flow' })
  expect(within(table).getAllByRole('columnheader')).toHaveLength(2)
  const [, body, foot] = within(table).getAllByRole('rowgroup')
  expect(within(body).getAllByRole('rowheader')).toHaveLength(2)
  expect(within(body).getByRole('cell', { name: '₹10' }).className).toBe('num')
  expect(within(foot).getByRole('rowheader', { name: 'Total' })).toBeTruthy()
  expect(within(foot).getByRole('cell', { name: '₹30' }).className).toBe('num')
})
