import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test } from 'vitest'
import type { Keeps } from '../db/types'
import { setRole } from '../sync/role'
import { FARM, snapshot } from '../test/fixtures'
import { SideNav } from './SideNav'

afterEach(() => {
  setRole('owner')
})

function show(keeps: Keeps, path = '/') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SideNav s={{ ...snapshot({ farm: { ...FARM, keeps } }), windowFrom: '2026-01-01' }} />
    </MemoryRouter>,
  )
  const nav = screen.getByRole('navigation', { name: 'Main' })
  const links = within(nav).getAllByRole('link')
  return {
    hrefs: links.map((a) => a.getAttribute('href')),
    labels: links.map((a) => a.textContent),
    current: links.filter((a) => a.getAttribute('aria-current') === 'page').map((a) => a.textContent),
  }
}

test('an owner sees every screen once', () => {
  const { hrefs, labels } = show('animals')
  expect(hrefs).toEqual([
    '/',
    '/animals',
    '/feed',
    '/more/reports',
    '/more/pens',
    '/more/expenses',
    '/more/settings',
    '/more/backup',
    '/more/cloud',
    '/more/privacy',
  ])
  expect(labels.slice(0, 3)).toEqual(['Home', 'Animals', 'Feed'])
  expect(new Set(labels).size).toBe(labels.length)

  const log = screen.getByRole('link', { name: 'Log' })
  expect(log).toHaveAttribute('href', '/log')
  expect(log).toHaveClass('primary')
  expect(screen.getByText(FARM.name)).toBeInTheDocument()
  expect(screen.getByText('Owner of this farm')).toBeInTheDocument()
})

test('a worker sees no money screen', () => {
  setRole('worker')
  const { hrefs } = show('animals')
  expect(hrefs).not.toContain('/more/expenses')
  expect(hrefs).not.toContain('/more/reports')
  expect(hrefs).toContain('/more/pens')
  expect(screen.getByText('Worker on this farm')).toBeInTheDocument()
})

test('a farm of crops reads Crops and Inputs', () => {
  const { hrefs, labels } = show('crops')
  expect(labels.slice(0, 3)).toEqual(['Home', 'Crops', 'Inputs'])
  expect(hrefs.slice(0, 3)).toEqual(['/', '/crops', '/feed'])
})

test.each<[Keeps, string, string]>([
  ['animals', '/batches/b1', 'Animals'],
  ['animals', '/animals/a1', 'Animals'],
  ['crops', '/palms/p1', 'Crops'],
  ['both', '/palms/p1', 'Farm'],
  ['both', '/batches/b1', 'Farm'],
])('a farm of %s marks its farm entry current on %s', (keeps, path, label) => {
  expect(show(keeps, path).current).toEqual([label])
})

test('the farm entry is not current elsewhere', () => {
  expect(show('both', '/feed').current).toEqual(['Feed'])
})
