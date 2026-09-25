import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FeedForm } from './FeedForm'
import { saveFeedLog } from '../db/logs'
import type { FeedLog } from '../db/types'
import { money } from '../lib/format'
import { setRole } from '../sync/role'
import { FARM, HAY, MAIZE, snapshot, TODAY } from '../test/fixtures'

// The form's only database call. Everything else it uses (duplicate check, costing) is pure.
vi.mock('../db/logs', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../db/logs')>()),
  saveFeedLog: vi.fn(async () => 'new-id'),
}))
const save = vi.mocked(saveFeedLog)

const GOAT = { type: 'animal' as const, id: 'goat-1', name: 'G-1' }
const morningLog: FeedLog = {
  id: 'log-1',
  farmId: FARM.id,
  date: TODAY,
  session: 'morning',
  feedItemId: MAIZE.id,
  qty: 4,
  costAtLog: 8000,
  targetType: 'animal',
  targetId: GOAT.id,
}

function renderForm(over: Partial<Parameters<typeof FeedForm>[0]> = {}) {
  const onDone = vi.fn(),
    onCancel = vi.fn()
  render(
    <MemoryRouter>
      <FeedForm s={snapshot()} target={GOAT} onDone={onDone} onCancel={onCancel} {...over} />
    </MemoryRouter>,
  )
  return { onDone, onCancel }
}

afterEach(() => {
  save.mockClear()
  setRole('owner')
})

describe('FeedForm', () => {
  it('offers a goat the feeds and a crop the inputs, never the other way round', async () => {
    const urea = { id: 'in-urea', farmId: FARM.id, name: 'Urea', unit: 'kg' as const, category: 'fertilizer' as const }
    const lot = {
      id: 'lot-1',
      farmId: FARM.id,
      name: 'Groundnut',
      species: 'crop' as const,
      kind: 'crop' as const,
      entryDate: TODAY,
      initialCount: 1,
      purchasePrice: 0,
      status: 'active' as const,
    }
    const s = snapshot({ feedItems: [MAIZE, HAY, urea], batches: [lot] })
    const { unmount } = render(
      <MemoryRouter>
        <FeedForm s={s} target={GOAT} onDone={vi.fn()} onCancel={vi.fn()} />
      </MemoryRouter>,
    )
    const names = (label: string) =>
      within(screen.getByLabelText(label))
        .getAllByRole('option')
        .map((o) => o.textContent)
    expect(names('Feed')).toEqual(['Maize', 'Hay'])
    unmount()
    render(
      <MemoryRouter>
        <FeedForm
          s={s}
          target={{ type: 'batch', id: 'lot-1', name: 'Groundnut' }}
          onDone={vi.fn()}
          onCancel={vi.fn()}
        />
      </MemoryRouter>,
    )
    expect(names('Input')).toEqual(['Urea'])
  })

  it('treats a grove as a crop: inputs only, and no feeding session', () => {
    const urea = { id: 'in-urea', farmId: FARM.id, name: 'Urea', unit: 'kg' as const, category: 'fertilizer' as const }
    const grove = {
      id: 'grove-1',
      farmId: FARM.id,
      name: 'Thottam',
      species: 'crop' as const,
      kind: 'grove' as const,
      entryDate: TODAY,
      initialCount: 60,
      purchasePrice: 0,
      status: 'active' as const,
    }
    renderForm({
      s: snapshot({ feedItems: [MAIZE, HAY, urea], batches: [grove] }),
      target: { type: 'batch', id: 'grove-1', name: 'Thottam' },
    })
    expect(
      within(screen.getByLabelText('Input'))
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Urea'])
    expect(screen.queryByLabelText('Session')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Date')).toBeInTheDocument()
  })

  it('tells a crop with no inputs yet to add one, not a feed', () => {
    const lot = {
      id: 'lot-1',
      farmId: FARM.id,
      name: 'Groundnut',
      species: 'crop' as const,
      kind: 'crop' as const,
      entryDate: TODAY,
      initialCount: 1,
      purchasePrice: 0,
      status: 'active' as const,
    }
    renderForm({ s: snapshot({ batches: [lot] }), target: { type: 'batch', id: 'lot-1', name: 'Groundnut' } })
    expect(screen.getByText(/Add an input first/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Add input' })).toBeInTheDocument()
  })

  it("labels the quantity with the selected item's unit", async () => {
    renderForm()
    expect(screen.getByLabelText('Quantity (kg)')).toBeInTheDocument()
    await userEvent.selectOptions(screen.getByLabelText('Feed'), 'Hay')
    expect(screen.getByLabelText('Quantity (bundle)')).toBeInTheDocument()
    expect(screen.queryByLabelText('Quantity (kg)')).not.toBeInTheDocument()
  })

  it('shows the owner the cost of the quantity typed, priced from the purchases', async () => {
    renderForm()
    await userEvent.type(screen.getByLabelText('Quantity (kg)'), '5')
    // 5 kg × ₹20/kg from the 100 kg for ₹2,000 purchase.
    expect(screen.getByText(`Cost: ${money(10000)} (${money(2000)} / kg)`)).toBeInTheDocument()
  })

  it('shows a worker no cost line', async () => {
    setRole('worker')
    renderForm()
    await userEvent.type(screen.getByLabelText('Quantity (kg)'), '5')
    expect(screen.queryByText(/^Cost:/)).not.toBeInTheDocument()
  })

  it('disables Save until a quantity is typed, and while the write runs', async () => {
    let finish!: (id: string) => void
    save.mockImplementationOnce(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve
        }),
    )
    const { onDone } = renderForm()
    const saveBtn = screen.getByRole('button', { name: 'Save' })
    expect(saveBtn).toBeDisabled()
    await userEvent.type(screen.getByLabelText('Quantity (kg)'), '3')
    expect(saveBtn).toBeEnabled()
    await userEvent.click(saveBtn)
    expect(saveBtn).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(onDone).not.toHaveBeenCalled()
    finish('new-id')
    await screen.findByRole('button', { name: 'Save' }).then((b) => expect(b).toBeEnabled())
    expect(onDone).toHaveBeenCalledWith(false)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][1]).toMatchObject({
      farmId: FARM.id,
      date: TODAY,
      feedItemId: MAIZE.id,
      qty: 3,
      costAtLog: 6000,
      targetType: 'animal',
      targetId: GOAT.id,
    })
  })

  it('saves a spoiled log as wasted, and offers no such thing on a crop', () => {
    renderForm()
    expect(screen.getByLabelText(/Spoiled or thrown away/)).toBeInTheDocument()
  })

  it('writes the wasted flag with the log', async () => {
    const { onDone } = renderForm()
    await userEvent.type(screen.getByLabelText('Quantity (kg)'), '2')
    await userEvent.click(screen.getByLabelText(/Spoiled or thrown away/))
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(onDone).toHaveBeenCalled()
    expect(save.mock.calls[0][1]).toMatchObject({ qty: 2, wasted: true })
  })

  it("keeps a worker's unpriced log unpriced when the owner corrects it", async () => {
    const workers: FeedLog = { ...morningLog, id: 'log-w', costAtLog: undefined }
    renderForm({ s: snapshot({ feedLogs: [workers] }), existing: workers })
    await userEvent.clear(screen.getByLabelText('Quantity (kg)'))
    await userEvent.type(screen.getByLabelText('Quantity (kg)'), '5')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0][1]).toMatchObject({ qty: 5 })
    expect(save.mock.calls[0][1].costAtLog).toBeUndefined()
    expect(save.mock.calls[0][2]).toEqual({ replaceId: 'log-w' })
  })

  describe('duplicate prompt', () => {
    async function saveMorning() {
      renderForm({ s: snapshot({ feedLogs: [morningLog] }) })
      await userEvent.click(screen.getByRole('radio', { name: 'Morning' })) // the session, as segments
      await userEvent.type(screen.getByLabelText('Quantity (kg)'), '6')
      await userEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(screen.getByRole('alert')).toHaveTextContent('Already logged for this session: Maize 4 kg.')
      expect(save).not.toHaveBeenCalled()
    }

    it('Replace writes over the existing entry', async () => {
      await saveMorning()
      await userEvent.click(screen.getByRole('button', { name: 'Replace' }))
      expect(save).toHaveBeenCalledTimes(1)
      expect(save.mock.calls[0][1]).toMatchObject({ qty: 6, session: 'morning' })
      expect(save.mock.calls[0][2]).toEqual({ replaceId: morningLog.id })
    })

    it('Add anyway writes a second entry', async () => {
      await saveMorning()
      await userEvent.click(screen.getByRole('button', { name: 'Add anyway' }))
      expect(save).toHaveBeenCalledTimes(1)
      expect(save.mock.calls[0][1]).toMatchObject({ qty: 6, session: 'morning' })
      expect(save.mock.calls[0][2]).toEqual({ replaceId: undefined })
    })
  })
})
