import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { FARM, snapshot } from '../test/fixtures'
import More from './More'

describe('More', () => {
  it('does not list Feed on a farm that keeps both, because the tab bar has it', () => {
    render(
      <MemoryRouter>
        <More s={{ ...snapshot({ farm: { ...FARM, keeps: 'both' } }), windowFrom: '2026-01-01' }} />
      </MemoryRouter>,
    )
    expect(screen.getByRole('link', { name: /Pens and plots/ })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /Feed stock/ })).not.toBeInTheDocument()
  })

  it('lists Privacy once', () => {
    render(
      <MemoryRouter>
        <More s={{ ...snapshot(), windowFrom: '2026-01-01' }} />
      </MemoryRouter>,
    )
    expect(screen.getAllByRole('link', { name: /Privacy/ })).toHaveLength(1)
  })

  it.each([
    ['animals', /^Feed/],
    ['crops', /^Inputs/],
  ] as const)('lists Feed first on a farm of %s that makes products', (keeps, name) => {
    render(
      <MemoryRouter>
        <More s={{ ...snapshot({ farm: { ...FARM, keeps, makesProducts: true } }), windowFrom: '2026-01-01' }} />
      </MemoryRouter>,
    )
    const first = screen.getAllByRole('link')[0]
    expect(first).toHaveAttribute('href', '/feed')
    expect(first).toHaveAccessibleName(name)
  })

  it('lists neither Feed nor Products without the setting', () => {
    render(
      <MemoryRouter>
        <More s={{ ...snapshot(), windowFrom: '2026-01-01' }} />
      </MemoryRouter>,
    )
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).not.toContain('/feed')
    expect(hrefs).not.toContain('/products')
  })
})
