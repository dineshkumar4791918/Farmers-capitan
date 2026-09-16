import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { RationSheet } from './RationSheet'
import type { FeedItem, FeedPurchase } from '../db/types'
import { money } from '../lib/format'
import { FARM, HAY, MAIZE, MAIZE_PURCHASE, snapshot } from '../test/fixtures'

const MILLET: FeedItem = { id: 'feed-millet', farmId: FARM.id, name: 'Millet', unit: 'kg' }
/** 50 kg for ₹1,500: ₹30 per kg. */
const MILLET_PURCHASE: FeedPurchase = {
  id: 'buy-2',
  farmId: FARM.id,
  feedItemId: MILLET.id,
  date: '2026-09-01',
  qty: 50,
  totalCost: 150000,
}
const s = snapshot({ feedItems: [HAY, MAIZE, MILLET], feedPurchases: [MAIZE_PURCHASE, MILLET_PURCHASE] })

describe('RationSheet', () => {
  it('offers only kg feed items as ingredients and computes the dry lines as the farmer types', async () => {
    render(<RationSheet s={s} onClose={vi.fn()} onSaved={vi.fn()} />)
    const options = [...screen.getByLabelText('Ingredient').querySelectorAll('option')].map((o) => o.textContent)
    expect(options).toEqual(['Maize', 'Millet'])
    expect(screen.getByText('Dry per batch: 0 kg · Dry per bucket: 0 kg')).toBeInTheDocument()
    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()

    // docs/REQUIREMENTS.md §4: corn 10 kg + millet 5 kg dry, 27 kg wet yield, bucket = 3 kg wet.
    // Whole values per change event: what the state sees after typing, without the per-keystroke cost.
    const enter = (el: HTMLElement, value: string) => fireEvent.change(el, { target: { value } })
    enter(screen.getByLabelText('Ration name'), 'Soaked grain')
    enter(screen.getByLabelText('Wet kg per bucket'), '3')
    enter(screen.getByLabelText('Dry kg'), '10')
    await userEvent.click(screen.getByRole('button', { name: '+ Add ingredient' }))
    await userEvent.selectOptions(screen.getAllByLabelText('Ingredient')[1], 'Millet')
    enter(screen.getAllByLabelText('Dry kg')[1], '5')
    expect(screen.getByText('Dry per batch: 15 kg · Dry per bucket: 0 kg')).toBeInTheDocument()
    expect(save).toBeDisabled()

    enter(screen.getByLabelText(/^Wet kg one batch yields/), '27')
    // One bucket = 3 × 15/27 = 1.667 kg dry, costing 10/15 × ₹20 + 5/15 × ₹30 = ₹23.33 per dry kg.
    expect(screen.getByText('Dry per batch: 15 kg · Dry per bucket: 1.67 kg')).toBeInTheDocument()
    expect(screen.getByText(`Cost per bucket today: ${money(3889)}`)).toBeInTheDocument()
    expect(save).toBeEnabled()
  })

  it('names the ingredients that have never been bought', async () => {
    const BRAN: FeedItem = { id: 'feed-bran', farmId: FARM.id, name: 'Bran', unit: 'kg' }
    render(<RationSheet s={snapshot({ feedItems: [MAIZE, BRAN] })} onClose={vi.fn()} onSaved={vi.fn()} />)
    await userEvent.selectOptions(screen.getByLabelText('Ingredient'), 'Bran')
    fireEvent.change(screen.getByLabelText('Dry kg'), { target: { value: '4' } })
    expect(screen.getByText('Not bought yet: Bran. Counted as 0 until a purchase is recorded.')).toBeInTheDocument()
  })

  it('prefills an existing ration and drops the wet-kg field for a ration logged in kg', () => {
    const ration: FeedItem = {
      id: 'ration-1',
      farmId: FARM.id,
      name: 'Sprouted maize',
      unit: 'kg',
      kind: 'ration',
      recipe: [{ feedItemId: MAIZE.id, dryKg: 10 }],
      yieldWetKg: 25,
    }
    render(<RationSheet s={s} existing={ration} onClose={vi.fn()} onSaved={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Edit ration')
    expect(screen.getByLabelText('Ration name')).toHaveValue('Sprouted maize')
    expect(screen.getByLabelText('Trough unit')).toHaveValue('kg')
    expect(screen.queryByLabelText(/^Wet kg per/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Ingredient')).toHaveValue(MAIZE.id)
    expect(screen.getByLabelText('Dry kg')).toHaveValue(10)
    expect(screen.getByLabelText(/^Wet kg one batch yields/)).toHaveValue(25)
    expect(screen.getByText('Dry per batch: 10 kg · Dry per kg: 0.4 kg')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })
})
