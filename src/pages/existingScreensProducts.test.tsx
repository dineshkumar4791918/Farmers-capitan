// Products on the screens a farm already had (item 22): the output sheet, Home, the Log and the
// animal, flock, crop and grove pages. A farm that makes nothing sees none of it.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageProps } from '../App'
import type { FullSnapshot, Snapshot } from '../calc/snapshot'
import { computeFarm } from '../calc/summary'
import { MONEY_HIDDEN_KEY } from '../components/MoneyToggle'
import { OutputSheet } from '../components/sheets'
import { db } from '../db/db'
import type { Animal, Batch, CropType, FeedLog, OutputLog, Product, ProductLog } from '../db/types'
import { ToastProvider } from '../hooks/useToast'
import { money } from '../lib/format'
import { setRole } from '../sync/role'
import { FARM, MAIZE, snapshot, TODAY } from '../test/fixtures'
import AnimalDetail from './AnimalDetail'
import BatchDetail from './BatchDetail'
import CropLotDetail from './CropLotDetail'
import GroveDetail from './GroveDetail'
import Home from './Home'
import Log from './Log'

/** What the database would answer when the whole history is asked for. */
const history = vi.hoisted(() => ({ full: undefined as unknown }))
vi.mock('../hooks/useSnapshot', async (original) => {
  const { computeFarm } = await import('../calc/summary')
  const full = () => history.full as FullSnapshot | undefined
  return {
    ...(await original<typeof import('../hooks/useSnapshot')>()),
    useFullSnapshot: (enabled = true) => (enabled ? full() : undefined),
    useFullSummary: (enabled = true) => {
      const s = enabled ? full() : undefined
      return s && computeFarm(s)
    },
    useFeedTotals: () => undefined,
  }
})

beforeEach(async () => {
  history.full = undefined
  localStorage.clear()
  await db.outputLogs.clear()
  await db.syncState.clear()
})
afterEach(() => setRole('owner'))

const MAKES = { ...FARM, makesProducts: true }

const cow: Animal = {
  id: 'c1',
  farmId: FARM.id,
  tagNo: 'c1',
  species: 'cow',
  sex: 'female',
  entryType: 'purchased',
  entryDate: '2026-01-01',
  purchasePrice: 5_000_000,
  penId: 'pen-1',
  status: 'active',
}
const hens: Batch = {
  id: 'h1',
  farmId: FARM.id,
  name: 'Layers',
  species: 'chicken',
  kind: 'layer',
  entryDate: '2026-06-01',
  initialCount: 50,
  purchasePrice: 500_000,
  status: 'active',
}
const fed: FeedLog = {
  id: 'fed',
  farmId: FARM.id,
  date: '2026-09-13',
  session: 'morning',
  feedItemId: MAIZE.id,
  qty: 1,
  costAtLog: 120000,
  targetType: 'pen',
  targetId: 'pen-1',
}
const output = (id: string, over: Partial<OutputLog> = {}): OutputLog => ({
  id,
  farmId: FARM.id,
  date: '2026-09-15',
  targetType: 'animal',
  targetId: 'c1',
  type: 'milk',
  qty: 60,
  unit: 'litre',
  disposition: 'stored',
  ...over,
})
const paneer: Product = {
  id: 'p1',
  farmId: FARM.id,
  name: 'Paneer',
  unit: 'kg',
  rawType: 'milk',
  keepsDays: 0,
  salePrice: 38000,
  rawPrice: 4500,
}
/** 20 L of own milk and ₹190 of labour into 4 kg yesterday: 4 × ₹380 − ₹190 − 20 × ₹45 = ₹430. */
const batch: ProductLog = {
  id: 'l1',
  farmId: FARM.id,
  productId: 'p1',
  type: 'made',
  date: '2026-09-15',
  qty: 4,
  inputs: [
    { id: 'a', kind: 'own', qty: 20, unit: 'litre' },
    { id: 'd', kind: 'cost', label: 'Labour' },
  ],
  inputCosts: { d: 19000 },
}

const dairy = (over: Partial<Snapshot> = {}): Snapshot =>
  snapshot({
    farm: MAKES,
    pens: [{ id: 'pen-1', farmId: FARM.id, name: 'Shed' }],
    animals: [cow],
    feedLogs: [fed],
    outputLogs: [output('milk')],
    products: [paneer],
    productLogs: [batch],
    ...over,
  })

const windowed = (s: Snapshot) => ({ ...s, windowFrom: '2026-05-19' })

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function at(path: string, pattern: string, page: ReactElement) {
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path={pattern} element={page} />
          <Route path="*" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

/** Home takes the window it is handed; the money tile asks for the history, which here is the same rows. */
function home(s: Snapshot) {
  history.full = s
  return at('/', '/', <Home s={windowed(s)} />)
}

describe('the output sheet', () => {
  const sheet = (s: Snapshot) =>
    render(
      <ToastProvider>
        <OutputSheet s={s} target={{ type: 'animal', id: 'c1' }} open onClose={vi.fn()} />
      </ToastProvider>,
    )
  const choices = () =>
    within(screen.getByLabelText('What happened to it'))
      .getAllByRole('option')
      .map((o) => o.textContent)

  it('offers For products only on a farm that makes them, and saves it as stored', async () => {
    const plain = sheet(dairy({ farm: FARM, outputLogs: [] }))
    expect(choices()).toEqual(['Sold', 'Used at home', 'Fed back'])
    plain.unmount()

    sheet(dairy({ outputLogs: [] }))
    expect(choices()).toEqual(['Sold', 'Used at home', 'Fed back', 'For products'])
    await userEvent.type(screen.getByLabelText('Quantity (litre)'), '40')
    await userEvent.selectOptions(screen.getByLabelText('What happened to it'), 'For products')
    expect(screen.getByLabelText(/^Price per unit/)).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(async () => expect(await db.outputLogs.toArray()).toHaveLength(1))
    expect((await db.outputLogs.toArray())[0]).toMatchObject({ qty: 40, type: 'milk', disposition: 'stored' })
  })

  it('does not offer it for an output nothing is made from', async () => {
    sheet(dairy({ outputLogs: [] }))
    await userEvent.selectOptions(screen.getByLabelText('What happened to it'), 'For products')
    await userEvent.selectOptions(screen.getByLabelText('Output'), 'Other')
    expect(choices()).toEqual(['Sold', 'Used at home', 'Fed back'])
    expect(screen.getByLabelText('What happened to it')).toHaveValue('sold')
  })
})

describe('Home', () => {
  it('says how much milk is kept and not yet used, and Make opens the batch form', async () => {
    home(dairy())
    // The row's one line is cut short on a phone, so the quantity and the raw material stand in the
    // title by themselves and the rest is under it.
    expect(screen.getByText('40 litre milk')).toHaveClass('title')
    expect(screen.getByText('kept for products, not yet used')).toHaveClass('meta')
    await userEvent.click(screen.getByRole('button', { name: 'Make' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/products/p1/make')
  })

  it('opens the list when more than one product is made from it', async () => {
    home(dairy({ products: [paneer, { ...paneer, id: 'p2', name: 'Curd' }] }))
    await userEvent.click(screen.getByRole('button', { name: 'Make' }))
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/products$/)
  })

  it('has no to-do row when all of it was used', () => {
    home(dairy({ outputLogs: [output('milk', { qty: 20 })] }))
    expect(screen.queryByText(/kept for products/)).not.toBeInTheDocument()
  })

  it('lists the products in stock and marks what should be sold today', () => {
    home(dairy({ products: [paneer, { ...paneer, id: 'p2', name: 'Ghee' }] }))
    const card = screen.getByRole('heading', { name: 'In stock' }).closest('.card') as HTMLElement
    expect(within(card).getByText('4 kg')).toBeInTheDocument()
    expect(within(card).getByText('Sell today')).toBeInTheDocument()
    expect(within(card).queryByText('Ghee')).not.toBeInTheDocument()
  })

  it('tells the owner what products earned against raw, once the money is shown', async () => {
    home(dairy())
    const line = () => screen.getByText(/^Products against selling raw, 7 days/)
    expect(line()).toHaveTextContent('—')
    await userEvent.click(screen.getByRole('button', { name: 'Show money' }))
    expect(line()).toHaveTextContent(`+${money(43000)}`)
  })

  it('shows no figure, not a zero, when what was bought has no amount', () => {
    localStorage.setItem(MONEY_HIDDEN_KEY, 'show')
    home(dairy({ productLogs: [{ ...batch, inputCosts: undefined }] }))
    expect(screen.getByText(/^Products against selling raw, 7 days/)).toHaveTextContent('—')
  })

  it('says when a batch is left out of the figure', () => {
    localStorage.setItem(MONEY_HIDDEN_KEY, 'show')
    home(dairy({ productLogs: [batch, { ...batch, id: 'l2', inputCosts: undefined }] }))
    expect(screen.getByText(/^Products against selling raw, 7 days/)).toHaveTextContent(
      `+${money(43000)} (some batches left out)`,
    )
  })

  it('has no against-raw line without a batch in the last 7 days', () => {
    home(dairy({ productLogs: [{ ...batch, date: '2026-09-09' }] }))
    expect(screen.queryByText(/against selling raw/)).not.toBeInTheDocument()
  })

  it('on a farm that makes nothing has no product card, no to-do row and the money tile it had', () => {
    localStorage.setItem(MONEY_HIDDEN_KEY, 'show')
    const { container } = home(dairy({ farm: FARM }))
    expect(screen.queryByRole('heading', { name: 'In stock' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Make' })).not.toBeInTheDocument()
    expect(container.textContent).not.toMatch(/products|Paneer/i)
  })

  it('shows a worker the stock card and no against-raw line', () => {
    setRole('worker')
    localStorage.setItem(MONEY_HIDDEN_KEY, 'show')
    const { container } = home(dairy())
    expect(screen.getByRole('heading', { name: 'In stock' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Make' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/₹|against selling raw/i)
  })
})

describe('the Log', () => {
  const log = (s: Snapshot, path = '/log?mode=output') => at(path, '/log', <Log s={windowed(s)} />)

  it('lists the farm’s products under Output', async () => {
    log(dairy({ products: [paneer, { ...paneer, id: 'p2', name: 'Curd' }] }))
    expect(screen.getByRole('heading', { name: 'Products' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Curd/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Paneer/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/products/p1/make')
  })

  const today = (farm: Snapshot['farm']) =>
    log(
      dairy({
        farm,
        outputLogs: [
          output('milk', { date: TODAY }),
          output('eggs', { date: TODAY, targetType: 'batch', targetId: 'h1', type: 'eggs', qty: 30, unit: 'count' }),
        ],
        batches: [hens],
      }),
      '/log?mode=today',
    )

  it('says stored milk and eggs are for products on a farm that makes them', () => {
    today(MAKES)
    expect(screen.getByText('· Milk 60 litre · For products')).toBeInTheDocument()
    expect(screen.getByText('· Eggs 30 nos · For products')).toBeInTheDocument()
  })

  it('says they are in store on a farm that makes nothing', () => {
    today(FARM)
    expect(screen.getByText('· Milk 60 litre · In store')).toBeInTheDocument()
    expect(screen.getByText('· Eggs 30 nos · In store')).toBeInTheDocument()
  })

  it('lists none under Feed, or on a farm that makes nothing', () => {
    const feed = log(dairy(), '/log')
    expect(screen.queryByText('Paneer')).not.toBeInTheDocument()
    feed.unmount()
    log(dairy({ farm: FARM }))
    expect(screen.queryByRole('heading', { name: 'Products' })).not.toBeInTheDocument()
    expect(screen.queryByText('Paneer')).not.toBeInTheDocument()
  })
})

const PAGE: PageProps = { s: snapshot() as PageProps['s'] }

function page(s: Snapshot, path: string, pattern: string, element: ReactElement) {
  history.full = s
  return at(path, pattern, element)
}

describe('the animal and flock pages', () => {
  const cowPage = (s: Snapshot) => page(s, '/animals/c1', '/animals/:id', <AnimalDetail {...PAGE} />)

  it('say how much went to products, and the cow’s profit is unchanged', () => {
    const outputs = [
      output('milk'),
      output('older', { date: '2026-03-01', qty: 5 }),
      output('sold', { qty: 30, disposition: 'sold', pricePerUnit: 4500 }),
    ]
    const without = computeFarm(dairy({ outputLogs: outputs, products: [], productLogs: [] }) as FullSnapshot)
    const withProducts = computeFarm(dairy({ outputLogs: outputs }) as FullSnapshot)
    expect(withProducts.targets.get('animal:c1')!.profitAfter).toBe(without.targets.get('animal:c1')!.profitAfter)

    cowPage(dairy({ outputLogs: outputs }))
    expect(screen.getByText('Went to products: 65 litre')).toBeInTheDocument()
  })

  it('say nothing when none went, or on a farm that makes nothing', () => {
    const none = cowPage(dairy({ outputLogs: [output('sold', { disposition: 'sold' })] }))
    expect(screen.queryByText(/Went to products/)).not.toBeInTheDocument()
    none.unmount()
    cowPage(dairy({ farm: FARM }))
    expect(screen.queryByText(/Went to products/)).not.toBeInTheDocument()
  })

  it('count a layer flock’s eggs', () => {
    const eggs = output('eggs', { targetType: 'batch', targetId: 'h1', type: 'eggs', qty: 30, unit: 'count' })
    page(dairy({ batches: [hens], outputLogs: [eggs] }), '/batches/h1', '/batches/:id', <BatchDetail {...PAGE} />)
    expect(screen.getByText('Went to products: 30 nos')).toBeInTheDocument()
  })
})

const copra: CropType = { id: 'ct', farmId: FARM.id, name: 'Groundnut', unit: 'kg', shape: 'season' }
const lot: Batch = {
  id: 'lot',
  farmId: FARM.id,
  name: 'North field',
  kind: 'crop',
  cropTypeId: 'ct',
  species: 'other',
  entryDate: '2026-05-01',
  initialCount: 1,
  purchasePrice: 100_000,
  status: 'active',
}
const oil: Product = { id: 'oil', farmId: FARM.id, name: 'Oil', unit: 'litre', rawType: 'harvest', rawCropTypeId: 'ct' }
const harvest = output('harvest', {
  targetType: 'batch',
  targetId: 'lot',
  type: 'harvest',
  qty: 100,
  unit: 'kg',
  date: '2026-09-01',
})
const pressed = (qty: number): ProductLog => ({
  id: 'press',
  farmId: FARM.id,
  productId: 'oil',
  type: 'made',
  date: TODAY,
  qty: 10,
  inputs: [{ id: 'a', kind: 'own', qty, unit: 'kg' }],
})
const crop = (used: number, over: Partial<Snapshot> = {}): Snapshot =>
  snapshot({
    farm: { ...MAKES, keeps: 'crops' },
    cropTypes: [copra],
    batches: [lot],
    outputLogs: [harvest],
    products: [oil],
    productLogs: [pressed(used)],
    ...over,
  })

describe('the crop and grove pages', () => {
  const cropPage = (s: Snapshot) => page(s, '/crops/lot', '/crops/:id', <CropLotDetail {...PAGE} />)

  it('show what went to products and a smaller store', () => {
    cropPage(crop(40))
    expect(screen.getByText('Went to products: 40 kg')).toBeInTheDocument()
    expect(screen.getByText('0 sold · 60 in store')).toBeInTheDocument()
  })

  it('do not say all sold when the store went into products', () => {
    cropPage(crop(100))
    expect(screen.queryByText('All sold')).not.toBeInTheDocument()
    expect(screen.getByText('None left in store')).toBeInTheDocument()
  })

  it('still say all sold when it was sold', () => {
    cropPage(crop(0, { outputLogs: [{ ...harvest, disposition: 'sold' }] }))
    expect(screen.getByText('All sold')).toBeInTheDocument()
    expect(screen.queryByText(/Went to products/)).not.toBeInTheDocument()
  })

  it('show the same line for a grove', () => {
    const grove: Batch = { ...lot, id: 'lot', kind: 'grove', initialCount: 60 }
    page(crop(40, { batches: [grove] }), '/crops/grove/lot', '/crops/grove/:id', <GroveDetail {...PAGE} mode="grove" />)
    expect(screen.getByText('Went to products: 40 kg')).toBeInTheDocument()
  })
})
