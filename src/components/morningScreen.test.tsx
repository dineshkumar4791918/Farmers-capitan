// Item 13, the morning screen. The three cards that were added to Home answer "anything wrong
// or due today" and "enough feed to get through", and the money preference is what the owner
// asked for: hidden by default, remembered on this phone, and never a rule about workers.
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReactElement } from 'react'
import { DeathsCard, HealthDueCard } from './DueToday'
import { FeedLowCard } from './FeedLowCard'
import { feedStocks } from '../calc/feed'
import { HomeMoney, MONEY_HIDDEN_KEY, MoneyToggle, homeMoney, useMoneyHidden } from './MoneyToggle'
import { addDays } from '../calc/dates'
import type { Batch, BatchCountEvent, FeedItem, FeedLog, HealthLog, Pen } from '../db/types'
import { FARM, MAIZE, TODAY, snapshot } from '../test/fixtures'

const show = (ui: ReactElement) => render(<MemoryRouter>{ui}</MemoryRouter>)

const batch = (over: Partial<Batch> = {}): Batch => ({
  id: 'batch-1',
  farmId: FARM.id,
  name: 'Lot 3',
  species: 'chicken',
  entryDate: addDays(TODAY, -24),
  initialCount: 200,
  purchasePrice: 900000,
  status: 'active',
  ...over,
})

const death = (date: string, count: number, batchId = 'batch-1'): BatchCountEvent => ({
  id: `died-${batchId}-${date}`,
  farmId: FARM.id,
  batchId,
  date,
  type: 'died',
  count,
})

describe('DeathsCard', () => {
  it('shows deaths logged today and yesterday on an open batch, summed per batch', () => {
    show(
      <DeathsCard
        s={snapshot({
          batches: [batch()],
          batchEvents: [death(TODAY, 2), death(addDays(TODAY, -1), 1), death(addDays(TODAY, -5), 9)],
        })}
      />,
    )
    expect(screen.getByText('Lot 3')).toBeInTheDocument()
    expect(screen.getByText('3 deaths since yesterday')).toBeInTheDocument()
  })

  it('says nothing about older deaths, a closed batch, or a farm with none', () => {
    const old = snapshot({ batches: [batch()], batchEvents: [death(addDays(TODAY, -2), 4)] })
    const { container } = show(<DeathsCard s={old} />)
    expect(container).toBeEmptyDOMElement()

    const closed = snapshot({ batches: [batch({ status: 'closed' })], batchEvents: [death(TODAY, 4)] })
    expect(show(<DeathsCard s={closed} />).container).toBeEmptyDOMElement()
    expect(show(<DeathsCard s={snapshot()} />).container).toBeEmptyDOMElement()
  })
})

const due = (n: number, dueDate: string): HealthLog => ({
  id: `health-${n}`,
  farmId: FARM.id,
  date: addDays(dueDate, -90),
  targetType: 'pen',
  targetId: 'pen-1',
  type: 'deworm',
  name: `Item ${n}`,
  cost: 0,
  nextDueDate: dueDate,
})

const PEN: Pen = { id: 'pen-1', farmId: FARM.id, name: 'Goat shed' }

describe('HealthDueCard', () => {
  it('shows the two most urgent items and a count that opens the rest', async () => {
    const user = userEvent.setup()
    show(
      <HealthDueCard
        s={snapshot({
          pens: [PEN],
          healthLogs: [
            due(1, addDays(TODAY, -3)),
            due(2, addDays(TODAY, -1)),
            due(3, TODAY),
            due(4, addDays(TODAY, 2)),
          ],
        })}
      />,
    )
    expect(screen.getByText('Health due (4)')).toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    expect(screen.getByText('Goat shed · Item 1')).toBeInTheDocument()
    expect(screen.getByText('3 days late')).toBeInTheDocument()
    expect(screen.queryByText('Goat shed · Item 4')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Show all (4)' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    expect(screen.getByText('Goat shed · Item 4')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show less' }))
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
  })

  it('offers no count when everything due already fits', () => {
    show(<HealthDueCard s={snapshot({ pens: [PEN], healthLogs: [due(1, TODAY), due(2, TODAY)] })} />)
    expect(screen.getByText('Health due (2)')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Show all/ })).not.toBeInTheDocument()
  })
})

/** 100 kg bought, 90 kg fed over the last nine days: about a day and a half of cover left. */
const feedLogs: FeedLog[] = Array.from({ length: 9 }, (_, i) => ({
  id: `fl-${i}`,
  farmId: FARM.id,
  date: addDays(TODAY, -i),
  session: 'morning',
  feedItemId: MAIZE.id,
  qty: 10,
  targetType: 'pen',
  targetId: 'pen-1',
}))

const RATION: FeedItem = {
  id: 'feed-ration',
  farmId: FARM.id,
  name: 'Soaked mix',
  unit: 'bucket',
  kind: 'ration',
  recipe: [{ feedItemId: MAIZE.id, dryKg: 2 }],
  yieldWetKg: 6,
  unitWetKg: 3,
}

/**
 * The card is given its stocks, because they are a lifetime figure Home streams off the feed
 * indexes rather than reads from the window (src/db/loaders.ts). feedStocks over a full
 * snapshot is the same arithmetic, so the fixtures stay as they were.
 */
const stocksOf = (over: Parameters<typeof snapshot>[0] = {}) => feedStocks(snapshot(over))

describe('FeedLowCard', () => {
  it('warns about an item with under five days of cover, with its stock and a way to buy', () => {
    show(<FeedLowCard stocks={stocksOf({ feedLogs })} />)
    expect(screen.getByText('Feed running out')).toBeInTheDocument()
    expect(screen.getByText('Maize')).toBeInTheDocument()
    expect(screen.getByText('2 days left')).toBeInTheDocument()
    expect(screen.getByText('In stock: 10 kg')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument()
  })

  it('shows a well-stocked item as feed stock, not as running out, and stays quiet about an unused one and a ration', () => {
    // Nine days at 1 kg: 91 kg left, months of cover. Hay has never been fed at all, so it has
    // no days left to draw and no row (docs/REDESIGN.md: every item with a rate is a bar).
    const plenty = feedLogs.map((l) => ({ ...l, qty: 1 }))
    const { unmount } = show(<FeedLowCard stocks={stocksOf({ feedLogs: plenty })} />)
    expect(screen.getByText('Feed stock')).toBeInTheDocument()
    expect(screen.queryByText('Feed running out')).not.toBeInTheDocument()
    expect(screen.getByText('Maize')).toBeInTheDocument()
    expect(screen.queryByText('Hay')).not.toBeInTheDocument()
    unmount()
    // A ration is made to order and holds no stock (daysLeft: null), so it can never run out;
    // feeding it draws on its ingredients, which warn on their own line.
    // Ten buckets a day is ten dry kg of maize a day: the maize runs out, the ration cannot.
    const rationLogs = feedLogs.map((l) => ({ ...l, feedItemId: RATION.id, qty: 10 }))
    show(<FeedLowCard stocks={stocksOf({ feedItems: [MAIZE, RATION], feedLogs: rationLogs })} />)
    expect(screen.queryByText('Soaked mix')).not.toBeInTheDocument()
    expect(screen.getByText('Maize')).toBeInTheDocument()
  })
})

describe('money on Home', () => {
  beforeEach(() => localStorage.clear())

  it('is hidden until this phone says otherwise, and reads as a dash', () => {
    expect(localStorage.getItem(MONEY_HIDDEN_KEY)).toBeNull()
    expect(homeMoney(123400, true)).toBe('—')
    expect(homeMoney(123400, false)).toBe('₹1,234')
    show(<HomeMoney v={-500} hidden />)
    expect(screen.getByText('—')).toBeInTheDocument()
    expect(screen.queryByText(/₹/)).not.toBeInTheDocument()
  })

  it('shows the figure, with its sign and colour, once unhidden', () => {
    const { container } = show(<HomeMoney v={-500} hidden={false} />)
    expect(screen.getByText('-₹5')).toBeInTheDocument()
    expect(container.querySelector('.neg')).not.toBeNull()
  })

  it('remembers the choice on this phone, and survives a phone that refuses storage', async () => {
    const user = userEvent.setup()
    const Host = () => {
      const [hidden, toggle] = useMoneyHidden()
      return (
        <>
          <MoneyToggle hidden={hidden} onToggle={toggle} />
          <span>{hidden ? 'hidden' : 'shown'}</span>
        </>
      )
    }
    const first = show(<Host />)
    expect(screen.getByText('hidden')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Show money' }))
    expect(screen.getByText('shown')).toBeInTheDocument()
    expect(localStorage.getItem(MONEY_HIDDEN_KEY)).toBe('show')
    first.unmount()
    const second = show(<Host />) // the next morning, same phone
    expect(screen.getByText('shown')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Hide money' }))
    expect(localStorage.getItem(MONEY_HIDDEN_KEY)).toBe('hide')
    second.unmount()

    const get = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    show(<Host />) // a private window, or storage blocked outright
    expect(screen.getByText('hidden')).toBeInTheDocument() // hidden is the safe default
    await user.click(screen.getByRole('button', { name: 'Show money' }))
    expect(screen.getByText('shown')).toBeInTheDocument() // it still works, it just forgets
    get.mockRestore()
    set.mockRestore()
  })
})
