// Signing out of a linked farm takes the farm off the phone with it.
//
// Without that, a shared phone hands the next account everything the last one had, money
// included: the rows and the local role sit in IndexedDB and neither is tied to who is signed
// in. A farm that was never linked lives nowhere else, so signing out must leave it alone.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Session } from '@supabase/supabase-js'
import type { SyncState } from '../db/types'
import { ToastProvider } from '../hooks/useToast'
import { FARM, snapshot } from '../test/fixtures'

const signOut = vi.fn(async () => {})
const leaveFarm = vi.fn(async () => {})
const sync = vi.fn(async () => ({}))
const rpc = vi.fn(async (name: string) => (name === 'my_farms' ? [] : null))

vi.mock('../cloud/supabase', () => ({
  signOut,
  sendOtp: vi.fn(),
  verifyOtp: vi.fn(),
}))
vi.mock('../sync', () => ({
  getEngine: () => ({ api: { rpc }, leaveFarm, sync, deleteFarm: vi.fn(), uploadFarm: vi.fn(), openFarm: vi.fn() }),
}))

let linked: SyncState | undefined
let status: { state: string; pendingCount?: number } = { state: 'ok' }
vi.mock('../sync/useSync', () => ({
  useLinkedFarm: () => linked,
  useSyncStatus: () => status,
}))
vi.mock('../components/Members', () => ({ Members: () => null }))

const { default: Cloud } = await import('./Cloud')

const session = { user: { id: 'u-1', email: 'owner@x.test' } } as Session
const show = () =>
  render(
    <MemoryRouter>
      <ToastProvider>
        <Cloud s={snapshot()} cloud={{ configured: true, session, ready: true }} />
      </ToastProvider>
    </MemoryRouter>,
  )

const LINKED: SyncState = {
  farmId: FARM.id,
  role: 'owner',
  userId: 'u-1',
  lastPulledAt: '2026-09-16T00:00:00.000Z',
  lastPushedAt: '2026-09-16T00:00:00.000Z',
  dirty: false,
}

describe('signing out', () => {
  beforeEach(() => {
    linked = undefined
    status = { state: 'ok' }
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('takes a linked farm off the phone, after saying so', async () => {
    linked = LINKED
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(signOut).toHaveBeenCalled())
    expect(leaveFarm).toHaveBeenCalledOnce()
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('removes this farm from this phone'))
  })

  it('does nothing at all when the warning is declined', async () => {
    linked = LINKED
    vi.stubGlobal(
      'confirm',
      vi.fn(() => false),
    )
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(leaveFarm).not.toHaveBeenCalled()
    expect(signOut).not.toHaveBeenCalled()
  })

  it('warns about unpushed rows before anything is lost, naming the number', async () => {
    linked = LINKED
    status = { state: 'ok', pendingCount: 3 }
    const confirm = vi.fn(() => false)
    vi.stubGlobal('confirm', confirm)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('3 change(s)'))
    expect(leaveFarm).not.toHaveBeenCalled()
  })

  it('offers to sync first while rows are still waiting', async () => {
    linked = LINKED
    status = { state: 'ok', pendingCount: 2 }
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Sync and sign out' }))

    await waitFor(() => expect(signOut).toHaveBeenCalled())
    expect(sync).toHaveBeenCalledBefore(leaveFarm)
    expect(leaveFarm).toHaveBeenCalledOnce()
  })

  it('leaves a farm that is only on this phone alone: it exists nowhere else', async () => {
    linked = undefined
    const confirm = vi.fn(() => true)
    vi.stubGlobal('confirm', confirm)
    show()
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(signOut).toHaveBeenCalled())
    expect(leaveFarm).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  })
})

describe('a member whose access was withdrawn', () => {
  beforeEach(() => {
    linked = LINKED
    status = { state: 'privilege' }
    vi.clearAllMocks()
  })

  it('is told why nothing syncs and can clear the phone', async () => {
    vi.stubGlobal(
      'confirm',
      vi.fn(() => true),
    )
    show()
    expect(screen.getByText('No access to this farm', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getByText(/The owner removed this phone from the farm/)).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Remove this farm from this phone' }))
    await waitFor(() => expect(leaveFarm).toHaveBeenCalledOnce())
    expect(signOut).not.toHaveBeenCalled() // leaving the farm is not signing out of the account
  })

  it('is not offered a sync that cannot work', async () => {
    status = { state: 'privilege', pendingCount: 4 }
    show()
    expect(screen.queryByRole('button', { name: 'Sync and sign out' })).toBeNull()
  })
})
