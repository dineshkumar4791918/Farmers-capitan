import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from './App'
import { rememberLanguageChoice } from './components/LanguageChoice'
import { saveFeedLog } from './db/logs'
import type { Animal } from './db/types'
import { useSnapshot } from './hooks/useSnapshot'
import { WIDE_QUERY } from './lib/wide'
import { FARM, snapshot } from './test/fixtures'

vi.mock('./hooks/useSnapshot', () => ({ useSnapshot: vi.fn(), useFullSnapshot: vi.fn(), useFullSummary: vi.fn() }))
vi.mock('./hooks/useCloud', async (original) => ({
  ...(await original<typeof import('./hooks/useCloud')>()),
  useCloudSession: () => null,
}))
vi.mock('./sync/useSync', async (original) => ({
  ...(await original<typeof import('./sync/useSync')>()),
  useSyncScheduler: () => {},
}))
vi.mock('./db/logs', async (original) => ({
  ...(await original<typeof import('./db/logs')>()),
  saveFeedLog: vi.fn(async () => 'new-id'),
}))

// jsdom lays nothing out, so it has no scrolling; the shell resets the scroll on every route.
Element.prototype.scrollTo = () => {}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.mocked(saveFeedLog).mockClear()
})

function show(wide: boolean, path = '/more', animals: Animal[] = []) {
  vi.stubGlobal('matchMedia', (query: string) =>
    Object.assign(new EventTarget(), { matches: wide && query === WIDE_QUERY }),
  )
  vi.mocked(useSnapshot).mockReturnValue({ ...snapshot({ farm: FARM, animals }), windowFrom: '2026-01-01' })
  const { container } = render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
  return {
    side: container.querySelector('.sidenav'),
    tabs: container.querySelector('.tabbar'),
    main: screen.getByRole('main'),
  }
}

test('a phone has the tab bar and no side navigation', () => {
  const { side, tabs } = show(false)
  expect(tabs).not.toBeNull()
  expect(side).toBeNull()
})

test('a wide screen has the side navigation before the content, and no tab bar', () => {
  const { side, tabs, main } = show(true)
  expect(tabs).toBeNull()
  expect(side).not.toBeNull()
  expect(side!.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
})

test('a wide screen keeps the side navigation on a full-screen form', () => {
  expect(show(true, '/animals/new').side).not.toBeNull()
})

test('with no farm on the device a wide screen has neither navigation', () => {
  vi.stubGlobal('matchMedia', (query: string) => Object.assign(new EventTarget(), { matches: query === WIDE_QUERY }))
  rememberLanguageChoice('en')
  vi.mocked(useSnapshot).mockReturnValue(null)
  const { container } = render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  )
  expect(screen.getByRole('heading', { name: 'Farmers Captain' })).toBeInTheDocument()
  expect(container.querySelector('.sidenav')).toBeNull()
  expect(container.querySelector('.tabbar')).toBeNull()
})

const GOAT: Animal = {
  id: 'goat-1',
  farmId: FARM.id,
  tagNo: 'G-1',
  species: 'goat',
  sex: 'female',
  entryDate: '2026-01-01',
  entryType: 'purchased',
  purchasePrice: 0,
  status: 'active',
}

// The feed form on the Log page is a card: neither a sheet nor a full-screen form.
test('on wide Enter saves the feed form on the Log page', async () => {
  show(true, '/log', [GOAT])
  await userEvent.click(await screen.findByRole('button', { name: /G-1/ }))
  await userEvent.type(screen.getByLabelText('Quantity (kg)'), '2{Enter}')
  expect(saveFeedLog).toHaveBeenCalledTimes(1)
})

test('on a phone Enter does not save the feed form on the Log page', async () => {
  show(false, '/log', [GOAT])
  await userEvent.click(await screen.findByRole('button', { name: /G-1/ }))
  await userEvent.type(screen.getByLabelText('Quantity (kg)'), '2{Enter}')
  expect(saveFeedLog).not.toHaveBeenCalled()
})
