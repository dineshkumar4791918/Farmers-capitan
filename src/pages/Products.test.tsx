// The Products screens (item 22): what is in stock, what a unit cost, and who may see that.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it } from 'vitest'
import type { Product, ProductLog } from '../db/types'
import { setRole } from '../sync/role'
import { FARM, snapshot } from '../test/fixtures'
import ProductForm from './ProductForm'
import Products from './Products'

afterEach(() => {
  setRole('owner')
})

const product = (id: string, name: string, over: Partial<Product> = {}): Product => ({
  id,
  farmId: FARM.id,
  name,
  unit: 'kg',
  rawType: 'other',
  ...over,
})
const paneer = product('p1', 'Paneer', { rawType: 'milk', keepsDays: 2, salePrice: 38000 })
/** 8 kg for ₹800 of bought milk, so ₹100 a kg; 3 kg sold at ₹380 the next day. */
const made: ProductLog = {
  id: 'l1',
  farmId: FARM.id,
  productId: 'p1',
  type: 'made',
  date: '2026-09-10',
  qty: 8,
  inputs: [{ id: 'i1', kind: 'bought', qty: 50, unit: 'litre' }],
  inputCosts: { i1: 80000 },
}
const sold: ProductLog = {
  id: 'l2',
  farmId: FARM.id,
  productId: 'p1',
  type: 'sold',
  date: '2026-09-11',
  qty: 3,
  pricePerUnit: 38000,
}

const windowed = (products: Product[], productLogs: ProductLog[] = []) => ({
  ...snapshot({ farm: { ...FARM, makesProducts: true }, products, productLogs }),
  windowFrom: '2026-05-19',
})

function list(products: Product[] = [paneer], logs: ProductLog[] = [made, sold]) {
  return render(
    <MemoryRouter>
      <Products s={windowed(products, logs)} />
    </MemoryRouter>,
  )
}

describe('the products list', () => {
  it('shows the stock view with quantity and, for the owner, cost per unit', () => {
    list([paneer, product('p2', 'Ghee')])
    expect(screen.getByRole('tab', { name: 'Stock' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByText('5 kg')).toBeInTheDocument()
    expect(screen.getByText('Cost ₹100 per kg')).toBeInTheDocument()
    // Nothing made: no figure, and no zero.
    expect(screen.getByText('Cost —')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add product' })).toBeInTheDocument()
  })

  it('shows a worker the quantity and no cost anywhere on the page', async () => {
    setRole('worker')
    const { container } = list()
    expect(screen.getByText('5 kg')).toBeInTheDocument()
    for (const view of ['Stock', 'Made', 'Sold']) {
      await userEvent.click(screen.getByRole('tab', { name: view }))
      expect(container.textContent).not.toMatch(/₹|Cost/)
    }
    expect(screen.queryByRole('button', { name: 'Add product' })).not.toBeInTheDocument()
  })

  it('marks a product past its keeping days, and no other', () => {
    list([paneer, product('p2', 'Ghee', { keepsDays: 90 })], [made, { ...made, id: 'l3', productId: 'p2' }])
    expect(screen.getAllByText('Sell today')).toHaveLength(1)
    expect(screen.getByText('Sell today').closest('li')).toHaveTextContent('Paneer')
  })

  it('groups what was made and what was sold by day, newest first', async () => {
    const later = { ...made, id: 'l3', date: '2026-09-14', qty: 4 }
    list([paneer], [made, sold, later])
    await userEvent.click(screen.getByRole('tab', { name: 'Made' }))
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['14/09/2026', '10/09/2026'])
    await userEvent.click(screen.getByRole('tab', { name: 'Sold' }))
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['11/09/2026'])
    expect(screen.getByText('3 kg')).toBeInTheDocument()
    expect(screen.getByText('₹1,140')).toBeInTheDocument()
  })

  it('offers the owner of an empty farm a first product', () => {
    list([], [])
    expect(screen.getByRole('button', { name: 'Add product' })).toBeInTheDocument()
  })
})

describe('the product form', () => {
  it('does not offer a product as its own raw material, nor one made from it', () => {
    const copra = product('c', 'Copra')
    const oil = product('o', 'Oil', { rawType: 'product', rawProductId: 'c' })
    const soap = product('s', 'Soap', { rawType: 'product', rawProductId: 'o' })
    const cake = product('k', 'Cake', { rawType: 'product', rawProductId: 'x' })
    render(
      <MemoryRouter initialEntries={['/products/o/edit']}>
        <Routes>
          <Route path="/products/:id/edit" element={<ProductForm s={windowed([copra, oil, soap, cake])} />} />
        </Routes>
      </MemoryRouter>,
    )
    const offered = [...screen.getByRole('combobox', { name: 'Which product' }).querySelectorAll('option')]
    expect(offered.map((o) => o.textContent)).toEqual(['Cake', 'Copra'])
  })
})
