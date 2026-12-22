// Making a batch (item 22): what went in, what came out, and what the owner is told it cost.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FullSnapshot, Snapshot } from '../calc/snapshot'
import { db } from '../db/db'
import type { Animal, FeedLog, OutputLog, Product, ProductLog } from '../db/types'
import { ToastProvider } from '../hooks/useToast'
import { setRole } from '../sync/role'
import { FARM, MAIZE, snapshot } from '../test/fixtures'
import MakeBatch from './MakeBatch'

/** What the database would answer when the whole history is asked for. */
const history = vi.hoisted(() => ({ full: undefined as unknown }))
vi.mock('../hooks/useSnapshot', () => ({
  useFullSnapshot: (enabled: boolean) => (enabled ? (history.full as FullSnapshot | undefined) : undefined),
}))

beforeEach(async () => {
  history.full = undefined
  await db.products.clear()
  await db.productLogs.clear()
  await db.syncState.clear()
})
afterEach(() => setRole('owner'))

const paneer: Product = {
  id: 'p1',
  farmId: FARM.id,
  name: 'Paneer',
  unit: 'kg',
  rawType: 'milk',
  salePrice: 38000,
  rawPrice: 4500,
}
/** A cow that gave 60 L yesterday on ₹1,200 of feed, so ₹20 a litre; all of it kept for products. */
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
const milk: OutputLog = {
  id: 'milk',
  farmId: FARM.id,
  date: '2026-09-15',
  targetType: 'animal',
  targetId: 'c1',
  type: 'milk',
  qty: 60,
  unit: 'litre',
  disposition: 'stored',
}
/** 40 L own, 10 L bought at ₹420, 3 kg maize (₹60) and ₹190 of labour into 7.5 kg. */
const done: ProductLog = {
  id: 'l1',
  farmId: FARM.id,
  productId: 'p1',
  type: 'made',
  date: '2026-09-15',
  qty: 7.5,
  inputs: [
    { id: 'a', kind: 'own', qty: 40, unit: 'litre' },
    { id: 'b', kind: 'bought', qty: 10, unit: 'litre', from: 'Selvi' },
    { id: 'c', kind: 'stock', qty: 3, unit: 'kg', feedItemId: MAIZE.id },
    { id: 'd', kind: 'cost', label: 'Labour' },
  ],
  inputCosts: { b: 42000, d: 19000 },
}

const farm = (over: Partial<Snapshot> = {}): Snapshot =>
  snapshot({
    farm: { ...FARM, makesProducts: true },
    animals: [cow],
    feedLogs: [fed],
    outputLogs: [milk],
    products: [paneer],
    ...over,
  })

async function open(s: Snapshot = farm(), path = '/products/p1/make') {
  // Copies: on a worker's phone the database drops the money from the very object it is given.
  await db.products.bulkPut(structuredClone(s.products))
  await db.productLogs.bulkPut(structuredClone(s.productLogs))
  history.full = s
  const page = <MakeBatch s={{ ...s, windowFrom: '2026-05-19' }} />
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={['/products', path]} initialIndex={1}>
        <Routes>
          <Route path="/products" element={<h1>The list</h1>} />
          <Route path="/products/:id/make" element={page} />
          <Route path="/products/:id/make/:logId" element={page} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

const user = () => userEvent.setup()
const add = (name: string) => user().click(screen.getByRole('button', { name: `Add: ${name}` }))
const row = (name: string) => within(screen.getByRole('group', { name }))
const type = (field: HTMLElement, text: string) => user().type(field, text)
const save = () => user().click(screen.getByRole('button', { name: 'Save' }))
const saved = () => screen.findByRole('heading', { name: 'The list' })
const tile = (label: string) => screen.getByText(label).closest('.tile') as HTMLElement
const out = () => screen.getByLabelText('Quantity made (kg)')

describe('making a batch', () => {
  it('shows cost per kg, the sale price and ₹380 against raw for the done-line batch, and saves one made log', async () => {
    await open()
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '40')
    await add('Bought')
    await type(row('Bought').getByLabelText('Quantity (litre)'), '10')
    await type(row('Bought').getByLabelText('Amount paid'), '420')
    await add('Feed stock')
    await type(row('Feed stock').getByLabelText('Quantity (kg)'), '3')
    await add('Other cost')
    await type(row('Other cost').getByLabelText('What for'), 'Labour')
    await type(row('Other cost').getByLabelText('Amount paid'), '190')
    await type(out(), '7.5')

    expect(tile('Cost per kg')).toHaveTextContent('₹196')
    expect(tile('Sells at')).toHaveTextContent('₹380')
    expect(tile('Against selling raw')).toHaveTextContent('+₹380')
    expect(screen.getByText('60 litre logged, 0 litre sold, 60 litre left')).toBeInTheDocument()

    await save()
    await saved()
    expect(screen.getByRole('status')).toHaveTextContent('Saved.')
    const logs = await db.productLogs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ productId: 'p1', type: 'made', date: '2026-09-16', qty: 7.5 })
    expect(logs[0].inputs?.map((i) => [i.kind, i.qty])).toEqual([
      ['own', 40],
      ['bought', 10],
      ['stock', 3],
      ['cost', undefined],
    ])
    expect(Object.values(logs[0].inputCosts ?? {})).toEqual([42000, 19000])
  })

  it('opens a second batch with the first one’s inputs and no amounts', async () => {
    await open(farm({ productLogs: [done] }))
    expect(row('Milk').getByLabelText('Quantity (litre)')).toHaveValue(40)
    expect(row('Bought').getByLabelText('Quantity (litre)')).toHaveValue(10)
    expect(row('Bought').getByLabelText('Bought from')).toHaveValue('Selvi')
    expect(row('Bought').getByLabelText('Amount paid')).toHaveValue(null)
    expect(row('Feed stock').getByLabelText('Item')).toHaveValue(MAIZE.id)
    expect(row('Other cost').getByLabelText('What for')).toHaveValue('Labour')
    expect(row('Other cost').getByLabelText('Amount paid')).toHaveValue(null)
    expect(out()).toHaveValue(null)
  })

  it('gives a worker no amount field and no result card, and saves inputs without costs', async () => {
    setRole('worker')
    const { container } = await open(farm({ productLogs: [{ ...done, inputCosts: undefined }] }))
    await type(out(), '7')
    expect(screen.queryByLabelText('Amount paid')).not.toBeInTheDocument()
    expect(container.querySelector('.tile')).toBeNull()
    expect(container.textContent).not.toMatch(/₹|Cost per|Cost incomplete|Against|Sells at|working it out/i)
    await save()
    await saved()
    const log = (await db.productLogs.toArray()).find((l) => l.id !== 'l1')!
    expect(log.inputs).toHaveLength(4)
    expect(log.inputCosts).toBeUndefined()
  })

  it('saves a batch that used more than was logged, and says so', async () => {
    await open()
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '70')
    await type(out(), '9')
    await save()
    await saved()
    expect(screen.getByRole('status')).toHaveTextContent('Saved. More was used than was logged.')
    expect(await db.productLogs.count()).toBe(1)
  })

  it('says cost incomplete and shows no rupee figure when no feed is logged', async () => {
    const { container } = await open(farm({ feedLogs: [], products: [{ ...paneer, rawPrice: undefined }] }))
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '40')
    await type(out(), '7.5')
    expect(screen.getByText('Cost incomplete')).toBeInTheDocument()
    expect(screen.getByText('No feed is logged for the days before this batch.')).toBeInTheDocument()
    expect(container.textContent).not.toContain('₹')
  })

  it('still shows against raw, which needs no feed logs, when the cost is incomplete', async () => {
    await open(farm({ feedLogs: [] }))
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '40')
    await type(out(), '7.5')
    expect(screen.getByText('Cost incomplete')).toBeInTheDocument()
    expect(screen.queryByText('Cost per kg')).not.toBeInTheDocument()
    expect(tile('Against selling raw')).toHaveTextContent('+₹1,050')
  })

  it('says it is working it out until the history has loaded', async () => {
    await open()
    history.full = undefined
    await type(out(), '7')
    expect(screen.getByText('working it out')).toBeInTheDocument()
  })

  it('rewrites the same row when a batch is edited', async () => {
    await open(farm({ productLogs: [{ ...done, notes: 'soft' }] }), '/products/p1/make/l1')
    expect(await screen.findByRole('heading', { name: 'Edit batch' })).toBeInTheDocument()
    expect(row('Bought').getByLabelText('Amount paid')).toHaveValue(420)
    expect(out()).toHaveValue(7.5)
    // Its own 40 L is not counted against itself.
    expect(screen.getByText('60 litre logged, 0 litre sold, 60 litre left')).toBeInTheDocument()
    expect(tile('Cost per kg')).toHaveTextContent('₹196')
    await user().clear(out())
    await type(out(), '8')
    await save()
    await saved()
    const logs = await db.productLogs.toArray()
    expect(logs).toHaveLength(1)
    expect(logs[0]).toMatchObject({ id: 'l1', qty: 8, date: '2026-09-15', notes: 'soft' })
    expect(logs[0].inputCosts).toEqual({ b: 42000, d: 19000 })
  })

  it('does not save a batch with nothing that went in', async () => {
    await open()
    await type(out(), '7')
    expect(screen.getByText('Add at least one thing that went in.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.getByText('Nothing that went in is recorded.')).toBeInTheDocument()
  })

  it('asks what an amount was for, and how much was bought for it, rather than dropping it', async () => {
    await open()
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '40')
    await type(out(), '7')
    await add('Other cost')
    await type(row('Other cost').getByLabelText(/Amount paid/), '190')
    expect(screen.getByText('Say what the amount was for.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await user().click(row('Other cost').getByRole('button', { name: 'Remove: Other cost' }))
    await add('Bought')
    await type(row('Bought').getByLabelText(/Amount paid/), '420')
    expect(screen.getByText('Enter the quantity bought.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('records by-products, and asks the name of one with a quantity', async () => {
    await open()
    await add('Milk')
    await type(row('Milk').getByLabelText('Quantity (litre)'), '40')
    await type(out(), '7')
    await user().click(screen.getByRole('button', { name: 'Add by-product' }))
    await type(row('By-product').getByLabelText('Quantity'), '30')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    await type(row('By-product').getByLabelText(/^Name/), 'Whey')
    await user().selectOptions(row('By-product').getByLabelText('Unit'), 'litre')
    await save()
    await saved()
    expect((await db.productLogs.toArray())[0].byProducts).toEqual([{ label: 'Whey', qty: 30, unit: 'litre' }])
  })

  it('offers neither the product itself nor one made from it as an input', async () => {
    const curd: Product = { ...paneer, id: 'p2', name: 'Curd' }
    const sweet: Product = { ...paneer, id: 'p3', name: 'Sweet', rawType: 'product', rawProductId: 'p1' }
    await open(farm({ products: [paneer, curd, sweet] }))
    await add('Product')
    const offered = [...row('Product').getByLabelText('Which product').querySelectorAll('option')]
    expect(offered.map((o) => o.textContent)).toEqual(['Curd'])
  })

  it('leaves a batch that has gone as missing, not as a new one', async () => {
    await open(farm(), '/products/p1/make/nope')
    await waitFor(() => expect(screen.getByRole('button', { name: 'back' })).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  })
})
