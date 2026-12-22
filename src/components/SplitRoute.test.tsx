import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useEffect } from 'react'
import {
  createMemoryRouter,
  MemoryRouter,
  Route,
  RouterProvider,
  Routes,
  useLocation,
  useParams,
} from 'react-router-dom'
import { afterEach, expect, test, vi } from 'vitest'
import App from '../App'
import type { FullSnapshot, Snapshot } from '../calc/snapshot'
import { computeFarm } from '../calc/summary'
import type { Animal, Batch } from '../db/types'
import { useFullSnapshot, useFullSummary, useSnapshot } from '../hooks/useSnapshot'
import { WIDE_QUERY } from '../lib/wide'
import { FARM, snapshot, TODAY } from '../test/fixtures'
import { SplitRoute } from './SplitRoute'

vi.mock('../hooks/useSnapshot', () => ({ useSnapshot: vi.fn(), useFullSnapshot: vi.fn(), useFullSummary: vi.fn() }))
vi.mock('../hooks/useCloud', async (original) => ({
  ...(await original<typeof import('../hooks/useCloud')>()),
  useCloudSession: () => null,
}))
vi.mock('../sync/useSync', async (original) => ({
  ...(await original<typeof import('../sync/useSync')>()),
  useSyncScheduler: () => {},
}))

// jsdom lays nothing out, so it has no scrolling; the shell resets the scroll on every route.
Element.prototype.scrollTo = () => {}

afterEach(() => {
  vi.unstubAllGlobals()
})

/** The window's width; the answer moves it across the breakpoint while the app is open. */
function setWide(wide: boolean) {
  const list = Object.assign(new EventTarget(), { matches: wide })
  vi.stubGlobal('matchMedia', (query: string) =>
    query === WIDE_QUERY ? list : Object.assign(new EventTarget(), { matches: false }),
  )
  return (matches: boolean) =>
    act(() => {
      list.matches = matches
      list.dispatchEvent(new Event('change'))
    })
}

const goat = (id: string, tagNo: string): Animal => ({
  id,
  farmId: FARM.id,
  tagNo,
  species: 'goat',
  sex: 'female',
  entryDate: '2026-06-01',
  entryType: 'born',
  purchasePrice: 0,
  status: 'active',
})
const lot = (id: string, name: string, over: Partial<Batch> = {}): Batch => ({
  id,
  farmId: FARM.id,
  name,
  species: 'chicken',
  entryDate: TODAY,
  initialCount: 10,
  purchasePrice: 0,
  status: 'active',
  ...over,
})
const HERD = { animals: [goat('a2', 'G-2'), goat('a1', 'G-1')], batches: [lot('b2', 'Pen two'), lot('b1', 'Pen one')] }

/** The whole app at one address, over a farm held in memory. `path` reads the address it is on. */
function open(at: string, over: Partial<Snapshot>, wide = true) {
  const resize = setWide(wide)
  const s = snapshot(over)
  vi.mocked(useSnapshot).mockReturnValue({ ...s, windowFrom: '2026-01-01' })
  vi.mocked(useFullSnapshot).mockReturnValue(s as FullSnapshot)
  vi.mocked(useFullSummary).mockReturnValue(computeFarm(s))
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: ['/more', at] })
  const { container } = render(<RouterProvider router={router} />)
  const pane = (name: string) => container.querySelector<HTMLElement>(`.split-${name}`)!
  return {
    router,
    resize,
    path: () => router.state.location.pathname,
    list: () => pane('list'),
    detail: () => pane('detail'),
    /** Whether the stylesheet draws the split as one column: nothing open, and the empty card in the list. */
    folded: () => container.querySelector('.split[data-nothing-open]:has(.split-list .empty-card)') !== null,
    row: (name: string) => within(pane('list')).getByRole('button', { name: new RegExp(name) }),
    current: () =>
      [...container.querySelectorAll('[aria-current="true"]')].map((el) => el.querySelector('.title')?.textContent),
  }
}

// ---- the layout route by itself, over a list that counts its mounts ----

function openProbe(wide: boolean, at: string) {
  setWide(wide)
  let mounts = 0
  function List() {
    useEffect(() => {
      mounts++
    }, [])
    return <p>the list</p>
  }
  function Detail() {
    return <p>detail {useParams().id}</p>
  }
  function Probe() {
    const isIndex = useLocation().pathname === '/animals'
    return (
      <Routes>
        <Route element={<SplitRoute list={<List />} isIndex={isIndex} />}>
          <Route path="/animals" element={null} />
          <Route path="/animals/:id" element={<Detail />} />
        </Route>
      </Routes>
    )
  }
  render(
    <MemoryRouter initialEntries={[at]}>
      <Probe />
    </MemoryRouter>,
  )
  return () => mounts
}

test('on a phone the index is the list alone', () => {
  openProbe(false, '/animals')
  expect(screen.getByText('the list')).toBeInTheDocument()
  expect(screen.queryByText(/^detail/)).toBeNull()
})

test('on a phone an item is the detail alone', () => {
  const mounts = openProbe(false, '/animals/a1')
  expect(screen.getByText('detail a1')).toBeInTheDocument()
  expect(screen.queryByText('the list')).toBeNull()
  expect(mounts()).toBe(0)
})

test('on wide the list and the detail both show', () => {
  openProbe(true, '/animals/a1')
  expect(screen.getByText('the list')).toBeInTheDocument()
  expect(screen.getByText('detail a1')).toBeInTheDocument()
})

// ---- the screens, through the app's own routes ----

test('a phone stays on the list, and marks no row', () => {
  const app = open('/animals', HERD, false)
  expect(app.path()).toBe('/animals')
  expect(screen.getByRole('heading', { name: 'Animals' })).toBeInTheDocument()
  expect(app.detail()).toBeNull()
  expect(app.current()).toEqual([])
})

test('on wide the list is not remounted when the detail changes', async () => {
  const app = open('/animals/a1', HERD)
  const list = app.list()
  const search = within(list).getByPlaceholderText('Search')
  await userEvent.type(search, 'G')
  await userEvent.click(app.row('G-2'))
  expect(app.path()).toBe('/animals/a2')
  expect(within(app.detail()).getByRole('heading', { level: 1 })).toHaveTextContent('G-2')
  expect(app.list()).toBe(list)
  expect(within(app.list()).getByPlaceholderText('Search')).toBe(search)
  expect(search).toHaveValue('G')
  expect(app.current()).toEqual([expect.stringContaining('G-2')])
})

test('on wide the index opens the first row, in place of itself in the history', async () => {
  const app = open('/animals', HERD)
  await waitFor(() => expect(app.path()).toBe('/animals/a1'))
  expect(app.current()).toEqual([expect.stringContaining('G-1')])
  await act(() => app.router.navigate(-1))
  expect(app.path()).toBe('/more')
})

test('on wide an empty farm stays on the index and shows the empty card', () => {
  const app = open('/animals', {})
  expect(app.path()).toBe('/animals')
  expect(within(app.list()).getByRole('heading', { name: 'No animals yet' })).toBeInTheDocument()
  expect(app.folded()).toBe(true)
})

test('on wide a detail that no longer exists leaves the list showing', () => {
  const app = open('/animals/gone', HERD)
  expect(app.path()).toBe('/animals/gone')
  expect(app.row('G-1')).toBeInTheDocument()
  expect(app.current()).toEqual([])
  expect(within(app.detail()).getByText('This is no longer here.')).toBeInTheDocument()
  expect(app.folded()).toBe(false)
})

test.each(['/batches/gone', '/crops/gone', '/palms/gone'])('on wide %s says it is gone', async (at) => {
  open(at, HERD)
  expect(await screen.findByText('This is no longer here.')).toBeInTheDocument()
})

test('on a phone an item that is gone is the way back and nothing else', () => {
  open('/animals/gone', HERD, false)
  expect(screen.getByRole('main')).toHaveTextContent(/^‹ Back$/)
})

test('on wide a filter that hides the open animal leaves it open', async () => {
  const app = open('/animals/a1', HERD)
  await userEvent.type(within(app.list()).getByPlaceholderText('Search'), 'G-2')
  expect(app.path()).toBe('/animals/a1')
  expect(app.current()).toEqual([])
})

test('on wide a search that matches nothing keeps the open animal beside it', async () => {
  const app = open('/animals/a1', HERD)
  await userEvent.type(within(app.list()).getByPlaceholderText('Search'), 'zzz')
  expect(app.list().querySelector('.empty-card')).not.toBeNull()
  expect(app.folded()).toBe(false)
})

test('on wide the sort and the search survive every way from one animal to another', async () => {
  const kid = { ...goat('a3', 'G-3'), motherId: 'a1' }
  const app = open('/animals?sort=value', { animals: [...HERD.animals, kid] })
  const sort = () => app.list().querySelectorAll('.chips')[1].querySelector('.on')?.textContent
  await waitFor(() => expect(app.path()).toBe('/animals/a1'))
  expect(sort()).toBe('Value on hand')
  await userEvent.type(within(app.list()).getByPlaceholderText('Search'), 'G')

  await userEvent.click(within(app.detail()).getByRole('button', { name: /G-3/ }))
  expect(app.path()).toBe('/animals/a3')
  expect(sort()).toBe('Value on hand')

  await userEvent.click(within(app.list()).getByRole('button', { name: 'Verdict' }))
  expect(sort()).toBe('Verdict')
  await userEvent.click(within(app.detail()).getByRole('link', { name: 'G-1' }))
  expect(app.path()).toBe('/animals/a1')
  expect(sort()).toBe('Verdict')

  await userEvent.click(app.row('G-2'))
  await act(() => app.router.navigate(-1))
  expect(app.path()).toBe('/animals/a1')
  expect(sort()).toBe('Verdict')
  expect(within(app.list()).getByPlaceholderText('Search')).toHaveValue('G')
})

test('on a phone the sort lives in the address', async () => {
  const app = open('/animals', HERD, false)
  await userEvent.click(screen.getByRole('button', { name: 'Verdict' }))
  expect(app.router.state.location.search).toBe('?sort=verdict')
})

test('on wide Batches lists batches beside the open animal, and the index then opens the first batch', async () => {
  const app = open('/animals/a1', HERD)
  await userEvent.click(within(app.list()).getByRole('tab', { name: 'Batches' }))
  expect(app.path()).toBe('/animals/a1')
  expect(app.current()).toEqual([])
  await act(() => app.router.navigate('/animals'))
  await waitFor(() => expect(app.path()).toBe('/batches/b1'))
  expect(app.current()).toEqual([expect.stringContaining('Pen one')])
})

test('on wide a batch opened by its address is listed among the batches', async () => {
  const app = open('/batches/b2', HERD)
  expect(app.current()).toEqual([expect.stringContaining('Pen two')])
  // Following an address to the other kind brings the list along.
  await act(() => app.router.navigate('/animals/a1'))
  expect(app.current()).toEqual([expect.stringContaining('G-1')])
})

test('on wide Crops opens its first row, groves before seasons', async () => {
  const app = open('/crops', {
    farm: { ...FARM, keeps: 'crops' },
    batches: [
      lot('c1', 'North paddy', { species: 'crop', kind: 'crop' }),
      lot('g1', 'Old grove', { species: 'crop', kind: 'grove' }),
    ],
  })
  await waitFor(() => expect(app.path()).toBe('/crops/g1'))
  await waitFor(() => expect(app.current()).toEqual([expect.stringContaining('Old grove')]))
  const list = app.list()
  await userEvent.click(app.row('North paddy'))
  expect(app.path()).toBe('/crops/c1')
  expect(app.current()).toEqual([expect.stringContaining('North paddy')])
  expect(app.list()).toBe(list)
})

test('on wide a farm with no crops stays on the index', async () => {
  const app = open('/crops', { farm: { ...FARM, keeps: 'crops' } })
  expect(await screen.findByRole('heading', { name: 'Crops' })).toBeInTheDocument()
  expect(app.path()).toBe('/crops')
  expect(app.folded()).toBe(true)
})

test('on wide a form is a page of its own', () => {
  const app = open('/animals/a1/edit', HERD)
  expect(app.list()).toBeNull()
})

test('on wide a crash in the detail leaves the list, and another row recovers from it', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const app = open('/animals/a1?crash=1', HERD)
  expect(within(app.detail()).getByRole('alert')).toBeInTheDocument()
  await userEvent.click(app.row('G-2'))
  expect(within(app.detail()).getByRole('heading', { level: 1 })).toHaveTextContent('G-2')
  log.mockRestore()
})

test.each([
  [true, 1],
  [false, 0],
])('Enter in a field of a full-screen form presses Save (wide: %s)', async (wide, errors) => {
  open('/animals/new', HERD, wide)
  await userEvent.type(screen.getByLabelText(/^Tag/), '{Enter}')
  // An empty tag is refused, so the refusal is the sign that Save was pressed.
  expect(document.querySelectorAll('.field .err')).toHaveLength(errors)
})

// ---- the window crossing 900 px with something half done ----

const MIXED = {
  farm: { ...FARM, keeps: 'both' as const },
  animals: [goat('a1', 'G-1'), { ...goat('t1', 'T-1'), species: 'tree' as const, kind: 'tree' as const }],
  batches: [
    lot('b1', 'Pen one'),
    lot('c1', 'North paddy', { species: 'crop', kind: 'crop' }),
    lot('g1', 'Old grove', { species: 'crop', kind: 'grove' }),
  ],
}

test.each([
  ['/animals/a1', 'Log weight'],
  ['/batches/b1', 'Log weight'],
  ['/crops/c1', 'Log harvest'],
  ['/crops/g1', 'Log round'],
  ['/palms/t1', 'Log round'],
])('%s keeps its open sheet and what was typed in it across 900 px, both ways', async (at, action) => {
  for (const wide of [false, true]) {
    const app = open(at, MIXED, wide)
    const heading = () => document.querySelector('.detail-hero h1')
    const button = await screen.findByRole('button', { name: action })
    const h1 = heading()
    await userEvent.click(button)
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getAllByRole('spinbutton')[0]
    await userEvent.type(input, '12')
    for (const width of [!wide, wide]) {
      app.resize(width)
      expect(app.list() !== null).toBe(width)
      expect(heading()).toBe(h1)
      expect(screen.getByRole('dialog')).toBe(dialog)
      expect(input).toBeInTheDocument()
      expect(input).toHaveValue(12)
    }
    cleanup()
  }
})

test('a full-screen form keeps what was typed across 900 px, both ways', async () => {
  const app = open('/animals/new', MIXED, false)
  const tag = screen.getByLabelText(/Tag no/)
  await userEvent.type(tag, 'G-9')
  for (const width of [true, false]) {
    app.resize(width)
    expect(screen.getByLabelText(/Tag no/)).toBe(tag)
    expect(tag).toHaveValue('G-9')
  }
})

test('on a phone a crash in the list does not follow the farmer to an animal', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  const app = open('/animals', HERD, false)
  const summary = vi.mocked(useFullSummary).getMockImplementation()!
  vi.mocked(useFullSummary).mockImplementation(() => {
    throw new Error('the list failed')
  })
  await userEvent.click(screen.getByRole('button', { name: 'Verdict' }))
  expect(screen.getByRole('alert')).toBeInTheDocument()
  vi.mocked(useFullSummary).mockImplementation(summary)
  await act(() => app.router.navigate('/animals/a1'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('G-1')
  log.mockRestore()
})
