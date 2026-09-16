import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ErrorBoundary } from './ErrorBoundary'
import { ToastProvider } from '../hooks/useToast'
import { ERRORS_KEY, readErrors } from '../lib/errorLog'

let explode = true
function Screen() {
  if (explode) throw new Error('kaboom on Reports for Test farm')
  return <div>Reports are back</div>
}
function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>
}

function renderCrashed() {
  render(
    <MemoryRouter initialEntries={['/more/reports']}>
      <ToastProvider>
        <ErrorBoundary screen="/more/reports" names={{ names: ['Test farm'] }}>
          <Screen />
        </ErrorBoundary>
        <Where />
      </ToastProvider>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  explode = true
  localStorage.removeItem(ERRORS_KEY)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('ErrorBoundary', () => {
  it('shows the "data is safe" card instead of a blank screen and records the redacted error', () => {
    renderCrashed()
    const card = screen.getByRole('alert')
    expect(card).toHaveTextContent('Something went wrong')
    expect(card).toHaveTextContent('Your data is safe. Nothing you logged is lost.')
    expect(screen.queryByText('Reports are back')).not.toBeInTheDocument()
    const [entry] = readErrors()
    expect(entry.screen).toBe('/more/reports')
    expect(entry.message).toContain('kaboom on Reports')
    expect(entry.message).not.toContain('Test farm')
  })

  it('Go Home navigates to / and renders the children again', async () => {
    renderCrashed()
    explode = false
    await userEvent.click(screen.getByRole('button', { name: 'Go Home' }))
    expect(screen.getByTestId('where')).toHaveTextContent('/')
    expect(screen.getByText('Reports are back')).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('Report a problem opens the sheet showing what would be sent', async () => {
    renderCrashed()
    await userEvent.click(screen.getByRole('button', { name: 'Report a problem' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Nothing is sent until you tap Send.')
    expect(screen.getByTestId('report-body')).toHaveTextContent('kaboom on Reports')
    expect(screen.getByTestId('report-body')).not.toHaveTextContent('Test farm')
  })
})
