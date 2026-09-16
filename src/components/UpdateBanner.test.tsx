import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UpdateBanner } from './UpdateBanner'
import { bindUpdater, markNeedRefresh, resetAppUpdate } from '../lib/appUpdate'

afterEach(() => {
  resetAppUpdate()
})

describe('UpdateBanner', () => {
  it('renders nothing until a new service worker is waiting, then the line and its Update button', () => {
    render(<UpdateBanner />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    act(() => {
      markNeedRefresh()
    })
    expect(screen.getByRole('status')).toHaveTextContent('New version ready')
    expect(screen.getByRole('button', { name: 'Update' })).toBeEnabled()
  })

  it('Update hands over to the waiting worker with a reload, and shows Updating… meanwhile', async () => {
    let finish!: () => void
    const updater = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    bindUpdater(updater)
    markNeedRefresh()
    render(<UpdateBanner />)
    await userEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(updater).toHaveBeenCalledTimes(1)
    expect(updater).toHaveBeenCalledWith(true)
    expect(screen.getByRole('button', { name: 'Updating…' })).toBeDisabled()
    // A second tap while the reload is on its way does nothing.
    await userEvent.click(screen.getByRole('button', { name: 'Updating…' }))
    expect(updater).toHaveBeenCalledTimes(1)
    await act(async () => {
      finish()
    })
  })

  it('returns to Update when the hand-over fails, so it can be tried again', async () => {
    bindUpdater(vi.fn(() => Promise.reject(new Error('no worker'))))
    markNeedRefresh()
    render(<UpdateBanner />)
    await userEvent.click(screen.getByRole('button', { name: 'Update' }))
    expect(await screen.findByRole('button', { name: 'Update' })).toBeEnabled()
  })
})
