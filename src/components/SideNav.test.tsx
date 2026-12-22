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

function show(keeps: Keeps, path = '/', makesProducts?: boolean) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <SideNav s={{ ...snapshot({ farm: { ...FARM, keeps, makesProducts } }), windowFrom: '2026-01-01' }} />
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
    '/more',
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

test.each<Keeps>(['animals', 'crops', 'both'])('a farm of %s ends the list with More', (keeps) => {
  const { hrefs, labels, current } = show(keeps, '/more')
  expect(hrefs.at(-1)).toBe('/more')
  expect(labels.at(-1)).toBe('More')
  expect(current).toEqual(['More'])
})

test('More is not current on a screen behind it that has its own entry', () => {
  expect(show('animals', '/more/pens').current).toEqual(['Pens'])
})

test.each<[Keeps, string[]]>([
  ['animals', ['Home', 'Animals', 'Products', 'Feed']],
  ['crops', ['Home', 'Crops', 'Products', 'Inputs']],
  ['both', ['Home', 'Farm', 'Products', 'Feed']],
])('a farm of %s that makes products lists Products and Feed', (keeps, first) => {
  const { labels, hrefs, current } = show(keeps, '/products', true)
  expect(labels.slice(0, 4)).toEqual(first)
  expect(hrefs.filter((h) => h === '/feed')).toHaveLength(1)
  expect(current).toEqual(['Products'])
})

test.each<Keeps>(['animals', 'crops', 'both'])('a farm of %s that makes nothing lists no Products', (keeps) => {
  expect(show(keeps).hrefs).not.toContain('/products')
})
