import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { HealthSheet, SheetActions } from './sheets'
import type { HealthLog } from '../db/types'
import { FARM, snapshot, TODAY } from '../test/fixtures'

const GOAT = { type: 'animal' as const, id: 'goat-1' }
const existing: HealthLog = {
  id: 'health-1',
  farmId: FARM.id,
  date: '2026-09-10',
  targetType: 'animal',
  targetId: GOAT.id,
  type: 'vaccine',
  name: 'PPR',
  cost: 15000,
  nextDueDate: '2026-10-10',
  notes: 'left ear',
}

describe('HealthSheet', () => {
  it('starts empty for a new entry, dated today, and cannot save without a name', () => {
    render(<HealthSheet s={snapshot()} target={GOAT} open onClose={vi.fn()} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Log health')
    expect(screen.getByLabelText('Date')).toHaveValue(TODAY)
    expect(screen.getByRole('radio', { name: 'Deworming' })).toBeChecked()
    expect(screen.getByLabelText('Medicine / vaccine')).toHaveValue('')
    expect(screen.getByLabelText('Repeat in')).toHaveValue('0')
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
  })

  it('prefills every field from the existing entry, with the repeat derived from its next due date', () => {
    const onDelete = vi.fn()
    render(<HealthSheet s={snapshot()} target={GOAT} open onClose={vi.fn()} existing={existing} onDelete={onDelete} />)
    expect(screen.getByRole('dialog')).toHaveTextContent('Correct entry')
    expect(screen.getByRole('radio', { name: 'Vaccine' })).toBeChecked()
    expect(screen.getByLabelText('Date')).toHaveValue('2026-09-10')
    expect(screen.getByLabelText('Medicine / vaccine')).toHaveValue('PPR')
    expect(screen.getByLabelText(`Cost (${FARM.currency})`)).toHaveValue(150)
    expect(screen.getByLabelText(/^Repeat in/)).toHaveValue('30')
    expect(screen.getByText('Next due: 10/10/26')).toBeInTheDocument()
    expect(screen.getByLabelText('Notes')).toHaveValue('left ear')
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })

  it('prefills the type, name and repeat from a schedule', () => {
    render(
      <HealthSheet
        s={snapshot()}
        target={GOAT}
        open
        onClose={vi.fn()}
        prefill={{ type: 'deworm', name: 'Albendazole', repeatDays: 90 }}
      />,
    )
    expect(screen.getByRole('radio', { name: 'Deworming' })).toBeChecked()
    expect(screen.getByLabelText('Medicine / vaccine')).toHaveValue('Albendazole')
    expect(screen.getByLabelText(/^Repeat in/)).toHaveValue('90')
    expect(screen.getByText(`Next due: 15/12/26`)).toBeInTheDocument()
  })
})

describe('SheetActions', () => {
  it('shows Delete only when the entry may be deleted, and the note explaining why not', () => {
    const { rerender } = render(<SheetActions busy={false} onCancel={vi.fn()} onSave={vi.fn()} />)
    expect(screen.queryByRole('button', { name: 'Delete' })).not.toBeInTheDocument()
    rerender(<SheetActions busy={false} onCancel={vi.fn()} onSave={vi.fn()} note="Only the owner can delete this." />)
    expect(screen.getByText('Only the owner can delete this.')).toBeInTheDocument()
    rerender(<SheetActions busy={false} onCancel={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
    rerender(<SheetActions busy onCancel={vi.fn()} onSave={vi.fn()} onDelete={vi.fn()} />)
    for (const name of ['Delete', 'Cancel', 'Save']) expect(screen.getByRole('button', { name })).toBeDisabled()
  })
})
