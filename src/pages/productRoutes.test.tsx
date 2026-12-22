// Who reaches the product screens (item 22): a farm that makes products, and for the form, its owner.
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { db } from '../db/db'
import { setRole } from '../sync/role'
import { FARM } from '../test/fixtures'

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({
    needRefresh: [false, () => {}],
    offlineReady: [false, () => {}],
    updateServiceWorker: () => {},
  }),
}))

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}

const open = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  )

async function farm(makesProducts: boolean, role: 'owner' | 'worker' = 'owner') {
  await db.farms.put({ ...FARM, makesProducts })
  if (role === 'worker') await db.syncState.put({ farmId: FARM.id, role } as never)
}

beforeEach(async () => {
  // jsdom has no scrolling; the shell scrolls to the top on every new screen.
  Element.prototype.scrollTo = () => {}
  localStorage.clear()
  await db.farms.clear()
  await db.syncState.clear()
})
afterEach(() => setRole('owner'))

describe('the product routes', () => {
  it.each(['/products', '/products/x', '/products/new', '/products/x/edit', '/products/x/make', '/products/x/make/y'])(
    '%s is home on a farm that makes nothing',
    async (path) => {
      await farm(false)
      open(path)
      await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/'))
    },
  )

  it.each(['/products/new', '/products/x/edit'])('%s is the list for a worker', async (path) => {
    await farm(true, 'worker')
    open(path)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/products'))
    expect(await screen.findByRole('tab', { name: 'Stock' })).toBeInTheDocument()
    expect(screen.queryByText(/price/i)).not.toBeInTheDocument()
  })

  it('gives the owner the form', async () => {
    await farm(true)
    open('/products/new')
    expect(await screen.findByRole('heading', { name: 'Add product' })).toBeInTheDocument()
    expect(screen.getByLabelText(/Sale price/)).toBeInTheDocument()
  })
})
