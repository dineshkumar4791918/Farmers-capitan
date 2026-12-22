// The product page (item 22): what is in stock, the batches, what went out, and who may see and change it.
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLiveQuery } from 'dexie-react-hooks'
import type { ComponentType } from 'react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PageProps } from '../App'
import type { FullSnapshot, Snapshot } from '../calc/snapshot'
import { db } from '../db/db'
import type { Product, ProductLog } from '../db/types'
import { ToastProvider } from '../hooks/useToast'
import { setRole } from '../sync/role'
import { FARM, snapshot } from '../test/fixtures'
import MakeBatch from './MakeBatch'
import ProductDetail from './ProductDetail'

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
afterEach(() => {
  setRole('owner')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const paneer: Product = {
  id: 'p1',
  farmId: FARM.id,
  name: 'Paneer',
  unit: 'kg',
  rawType: 'milk',
  salePrice: 38000,
  rawPrice: 4500,
}
/** 7.5 kg for ₹750 of bought milk, so ₹100 a kg. The fixtures' today is 2026-09-16. */
const made: ProductLog = {
  id: 'l1',
  farmId: FARM.id,
  productId: 'p1',
  type: 'made',
  date: '2026-09-15',
  qty: 7.5,
  inputs: [{ id: 'i1', kind: 'bought', qty: 50, unit: 'litre' }],
  inputCosts: { i1: 75000 },
}
const sold: ProductLog = {
  id: 'l2',
  farmId: FARM.id,
  productId: 'p1',
  type: 'sold',
  date: '2026-09-16',
  qty: 5,
  pricePerUnit: 38000,
}

const farm = (productLogs: ProductLog[] = [made, sold], products: Product[] = [paneer]): Snapshot =>
  snapshot({ farm: { ...FARM, makesProducts: true }, products, productLogs })

/** The page as the app draws it: what is saved or deleted comes back in the snapshot. */
function Live({ base, page: Page }: { base: Snapshot; page: ComponentType<PageProps> }) {
  const rows = useLiveQuery(() => db.productLogs.toArray())
  if (!rows) return null
  const s = { ...base, productLogs: rows.filter((l) => !l.deletedAt), windowFrom: '2026-05-19' }
  return <Page s={s} />
}

async function open(s: Snapshot = farm(), path = '/products/p1') {
  // Copies: on a worker's phone the database drops the money from the very object it is given.
  await db.products.bulkPut(structuredClone(s.products))
  await db.productLogs.bulkPut(structuredClone(s.productLogs))
  history.full = s
  return render(
    <ToastProvider>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/products/:id" element={<Live base={s} page={ProductDetail} />} />
          <Route path="/products/:id/edit" element={<h1>The product form</h1>} />
          <Route path="/products/:id/make" element={<h1>The batch form</h1>} />
          <Route path="/products/:id/make/:logId" element={<Live base={s} page={MakeBatch} />} />
        </Routes>
      </MemoryRouter>
    </ToastProvider>,
  )
}

const user = () => userEvent.setup()
const click = (name: string | RegExp) => user().click(screen.getByRole('button', { name }))
const tile = (label: string) => screen.getByText(label, { selector: '.tile .label' }).closest('.tile') as HTMLElement
const loaded = () => screen.findByRole('heading', { name: 'Paneer' })
const sheet = () => within(screen.getByRole('dialog'))
const logs = async () => (await db.productLogs.toArray()).filter((l) => !l.deletedAt)

describe('the product page', () => {
  it('after 7.5 kg made and 5 kg sold shows 2.5 kg in stock, what a kg cost and what it sells at', async () => {
    await open()
    await loaded()
    expect(tile('In stock')).toHaveTextContent('2.5 kg')
    expect(tile('Cost per kg')).toHaveTextContent('₹100')
    expect(tile('Sells at')).toHaveTextContent('₹380')
    // 7.5 x ₹380, less the ₹750 bought; no own milk went in.
    expect(tile('Against selling raw')).toHaveTextContent('+₹2,100')
    expect(tile('Against selling raw')).toHaveTextContent('Last 28 days')
    expect(screen.getByRole('button', { name: /15\/09\/2026/ })).toHaveTextContent('Cost ₹100 per kg')
    expect(screen.getByRole('button', { name: /16\/09\/2026/ })).toHaveTextContent('₹1,900')
  })

  it('leads to the batch form, and the owner to the product form', async () => {
    const first = await open()
    await loaded()
    await click('Make a batch')
    expect(screen.getByRole('heading', { name: 'The batch form' })).toBeInTheDocument()
    first.unmount()
    await open()
    await loaded()
    await click('Edit product')
    expect(screen.getByRole('heading', { name: 'The product form' })).toBeInTheDocument()
  })

  it('saves a sale with its price for the owner, prefilled with the sale price', async () => {
    await open(farm([made]))
    await loaded()
    await click('Take out')
    expect(sheet().getByLabelText('Price per kg')).toHaveValue(380)
    await user().type(sheet().getByLabelText('Quantity (kg)'), '2')
    await user().click(sheet().getByRole('button', { name: 'Save' }))
    await vi.waitFor(async () => expect(await logs()).toHaveLength(2))
    expect((await logs()).find((l) => l.id !== 'l1')).toMatchObject({
      type: 'sold',
      date: '2026-09-16',
      qty: 2,
      pricePerUnit: 38000,
    })
    await vi.waitFor(() => expect(tile('In stock')).toHaveTextContent('5.5 kg'))
  })

  it('saves a sale without a price for a worker, who is shown no money', async () => {
    setRole('worker')
    const { container } = await open(farm([made]))
    await loaded()
    expect(tile('In stock')).toHaveTextContent('7.5 kg')
    await click('Take out')
    expect(sheet().queryByLabelText(/Price/)).not.toBeInTheDocument()
    await user().type(sheet().getByLabelText('Quantity (kg)'), '2')
    await user().click(sheet().getByRole('button', { name: 'Save' }))
    await vi.waitFor(async () => expect(await logs()).toHaveLength(2))
    const sale = (await logs()).find((l) => l.id !== 'l1')!
    expect(sale).toMatchObject({ type: 'sold', qty: 2 })
    expect(sale.pricePerUnit).toBeUndefined()
    expect(document.body.textContent).not.toMatch(/₹|Cost|Price|Sells at|Against/i)
    expect(container.querySelectorAll('.tile')).toHaveLength(1)
  })

  it('saves home use of more than is in stock, and says so', async () => {
    await open()
    await loaded()
    await click('Take out')
    await user().click(sheet().getByRole('radio', { name: 'Used at home' }))
    expect(sheet().queryByLabelText(/Price/)).not.toBeInTheDocument()
    await user().type(sheet().getByLabelText('Quantity (kg)'), '4')
    await user().click(sheet().getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('status')).toHaveTextContent('Saved. More was taken out than is in stock.')
    await vi.waitFor(() => expect(tile('In stock')).toHaveTextContent('-1.5 kg'))
    expect((await logs()).find((l) => l.type === 'home')).toMatchObject({ qty: 4 })
  })

  it('corrects and deletes what was taken out', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    await open()
    await loaded()
    await click(/16\/09\/2026/)
    const qty = sheet().getByLabelText('Quantity (kg)')
    expect(qty).toHaveValue(5)
    await user().clear(qty)
    await user().type(qty, '6')
    await user().click(sheet().getByRole('button', { name: 'Save' }))
    await vi.waitFor(() => expect(tile('In stock')).toHaveTextContent('1.5 kg'))
    expect(await logs()).toHaveLength(2)
    await click(/16\/09\/2026/)
    await user().click(sheet().getByRole('button', { name: 'Delete' }))
    await vi.waitFor(() => expect(tile('In stock')).toHaveTextContent('7.5 kg'))
    expect(await logs()).toHaveLength(1)
  })

  it('lets a worker edit their own batch and not the owner’s', async () => {
    setRole('worker')
    await db.syncState.put({ farmId: FARM.id, role: 'worker', userId: 'worker-1' } as never)
    await open(
      farm([
        { ...made, createdBy: 'owner-1' },
        { ...made, id: 'l3', date: '2026-09-14', createdBy: 'worker-1' },
        { ...sold, createdBy: 'owner-1' },
      ]),
    )
    await loaded()
    const own = await screen.findByRole('button', { name: /14\/09\/2026/ })
    expect(screen.queryByRole('button', { name: /15\/09\/2026/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /16\/09\/2026/ })).not.toBeInTheDocument()
    expect(screen.getByText('15/09/2026')).toBeInTheDocument()
    await user().click(own)
    expect(await screen.findByRole('heading', { name: 'Edit batch' })).toBeInTheDocument()
    // It is in the cloud already: only the owner deletes it.
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('takes a deleted batch out of the stock', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    await open(farm([made, { ...made, id: 'l3', date: '2026-09-14', qty: 4 }]))
    await loaded()
    expect(tile('In stock')).toHaveTextContent('11.5 kg')
    await click(/15\/09\/2026/)
    await user().click(await screen.findByRole('button', { name: 'Delete' }))
    expect(confirm).toHaveBeenCalled()
    await vi.waitFor(() => expect(tile('In stock')).toHaveTextContent('4 kg'))
    expect((await logs()).map((l) => l.id)).toEqual(['l3'])
  })

  it('says what is missing and shows no cost when a batch cannot be costed', async () => {
    const { container } = await open(
      farm([{ ...made, inputCosts: undefined }], [{ ...paneer, salePrice: undefined, rawPrice: undefined }]),
    )
    await loaded()
    expect(tile('Cost per kg')).toHaveTextContent('Cost incomplete')
    expect(screen.getByText('An amount paid is missing.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /15\/09\/2026/ })).toHaveTextContent('Cost incomplete')
    expect(tile('Sells at')).toHaveTextContent('No price set')
    expect(tile('Against selling raw')).toHaveTextContent('Needs a sale price and a raw material price')
    expect(container.textContent).not.toContain('₹')
  })

  it('keeps against raw on a batch whose cost is incomplete', async () => {
    // Own milk with no feed logged: no cost, but 7.5 x ₹380 less 40 x ₹45 is known.
    await open(farm([{ ...made, inputs: [{ id: 'o', kind: 'own', qty: 40, unit: 'litre' }], inputCosts: undefined }]))
    await loaded()
    expect(tile('Cost per kg')).toHaveTextContent('Cost incomplete')
    expect(tile('Against selling raw')).toHaveTextContent('+₹1,050')
  })

  it('says it is working out a cost that needs the history until that has loaded', async () => {
    const s = farm([{ ...made, inputs: [{ id: 'o', kind: 'own', qty: 40, unit: 'litre' }], inputCosts: undefined }])
    await db.products.bulkPut(structuredClone(s.products))
    await db.productLogs.bulkPut(structuredClone(s.productLogs))
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/products/p1']}>
          <Routes>
            <Route path="/products/:id" element={<Live base={s} page={ProductDetail} />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    )
    await loaded()
    expect(tile('Cost per kg')).toHaveTextContent('working it out')
    expect(screen.queryByText('Cost incomplete')).not.toBeInTheDocument()
  })

  it('shows the missing card for a product that no longer exists', async () => {
    await open(farm([], []))
    expect(await screen.findByRole('button', { name: 'back' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Take out' })).not.toBeInTheDocument()
  })

  it('shows the batches as a table on wide', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('min-width'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
    await open()
    await loaded()
    const table = within(screen.getByRole('table', { name: 'Batches' }))
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Date', 'Quantity', 'Cost per kg'])
    const [, row] = table.getAllByRole('row')
    expect(row).toHaveTextContent('7.5 kg')
    expect(row).toHaveTextContent('₹100')
    await user().click(table.getByRole('button', { name: '15/09/2026' }))
    expect(await screen.findByRole('heading', { name: 'Edit batch' })).toBeInTheDocument()
  })
})
