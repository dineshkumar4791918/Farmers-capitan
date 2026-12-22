import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, test, vi } from 'vitest'
import { DIALOG_QUERY, WIDE_QUERY } from '../lib/wide'
import { HealthSheet, SheetActions } from './sheets'
import { Sheet } from './ui'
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

/**
 * A window the test can widen, with a keyboard up: a bottom sheet then carries inline geometry.
 * `touch` is a tablet: as wide as a laptop, without a mouse.
 */
function stubWindow(wide: boolean, { touch = false } = {}) {
  const lists: Record<string, EventTarget & { matches: boolean }> = {
    [WIDE_QUERY]: Object.assign(new EventTarget(), { matches: wide }),
    [DIALOG_QUERY]: Object.assign(new EventTarget(), { matches: wide && !touch }),
  }
  vi.stubGlobal('matchMedia', (query: string) => lists[query])
  vi.stubGlobal('visualViewport', Object.assign(new EventTarget(), { height: 400, offsetTop: 0, scale: 1 }))
  return (matches: boolean) =>
    act(() => {
      lists[WIDE_QUERY].matches = matches
      lists[DIALOG_QUERY].matches = matches && !touch
      for (const list of Object.values(lists)) list.dispatchEvent(new Event('change'))
    })
}

describe('a sheet by width, pointer and keyboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  function open({ disabled = false, danger = false } = {}) {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(
      <Sheet open onClose={onClose} title="Weight">
        <input aria-label="kg" />
        <textarea aria-label="notes" />
        <select aria-label="method">
          <option>scale</option>
        </select>
        <SheetActions busy={false} disabled={disabled} danger={danger} onCancel={onClose} onSave={onSave} />
      </Sheet>,
    )
    const dialog = screen.getByRole('dialog')
    return { onSave, onClose, dialog, back: dialog.parentElement! }
  }

  test('on a phone with the keyboard up a sheet carries its geometry', () => {
    stubWindow(false)
    const { dialog, back } = open()
    expect(back).toHaveAttribute('style')
    expect(dialog).toHaveAttribute('style')
  })

  test('on wide a sheet carries no keyboard geometry', () => {
    stubWindow(true)
    const { dialog, back } = open()
    fireEvent.focusIn(screen.getByLabelText('kg'))
    expect(back).not.toHaveAttribute('style')
    expect(dialog).not.toHaveAttribute('style')
  })

  test('on a wide touch screen the keyboard is on the screen, so a sheet carries its geometry', () => {
    stubWindow(true, { touch: true })
    const { dialog, back } = open()
    expect(back).toHaveAttribute('style')
    expect(dialog).toHaveAttribute('style')
  })

  test('on wide Enter in a field saves', async () => {
    stubWindow(true)
    const { onSave } = open()
    await userEvent.type(screen.getByLabelText('kg'), '12{Enter}')
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  test('on wide Enter in a textarea, a select or on a button does not save', async () => {
    stubWindow(true)
    const { onSave, onClose } = open()
    await userEvent.type(screen.getByLabelText('notes'), 'a{Enter}b')
    screen.getByLabelText('method').focus()
    await userEvent.keyboard('{Enter}')
    screen.getByRole('button', { name: 'Cancel' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(onSave).not.toHaveBeenCalled()
  })

  test('Enter that finishes composing a word does not save', () => {
    stubWindow(true)
    const { onSave } = open()
    fireEvent.keyDown(screen.getByLabelText('kg'), { key: 'Enter', isComposing: true })
    expect(onSave).not.toHaveBeenCalled()
  })

  test('a held Enter saves once', () => {
    stubWindow(true)
    const { onSave } = open()
    const kg = screen.getByLabelText('kg')
    fireEvent.keyDown(kg, { key: 'Enter' })
    fireEvent.keyDown(kg, { key: 'Enter', repeat: true })
    fireEvent.keyDown(kg, { key: 'Enter', repeat: true })
    expect(onSave).toHaveBeenCalledTimes(1)
  })

  test('on wide Enter does nothing while Save is disabled', async () => {
    stubWindow(true)
    const { onSave } = open({ disabled: true })
    await userEvent.type(screen.getByLabelText('kg'), '{Enter}')
    expect(onSave).not.toHaveBeenCalled()
  })

  test('Enter never confirms a destructive action', async () => {
    stubWindow(true)
    const { onSave } = open({ danger: true })
    await userEvent.type(screen.getByLabelText('kg'), '{Enter}')
    expect(onSave).not.toHaveBeenCalled()
  })

  test('on a phone Enter in a field does not save', async () => {
    stubWindow(false)
    const { onSave } = open()
    await userEvent.type(screen.getByLabelText('kg'), '12{Enter}')
    expect(onSave).not.toHaveBeenCalled()
  })

  test('a sheet survives the window crossing 900 px', () => {
    const widen = stubWindow(false)
    const { dialog } = open()
    fireEvent.change(screen.getByLabelText('kg'), { target: { value: '12' } })
    widen(true)
    expect(screen.getByRole('dialog')).toBe(dialog)
    // React leaves an empty attribute behind when it takes the last inline style away.
    expect(dialog.getAttribute('style')).toBe('')
    expect(screen.getByLabelText('kg')).toHaveValue('12')
    widen(false)
    expect(dialog).toHaveAttribute('style')
    expect(screen.getByLabelText('kg')).toHaveValue('12')
  })

  test('Escape and a tap on the backdrop close a sheet on wide', async () => {
    stubWindow(true)
    const { onClose, back } = open()
    await userEvent.keyboard('{Escape}')
    await userEvent.click(back)
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
