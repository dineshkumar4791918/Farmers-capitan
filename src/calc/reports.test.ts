import { describe, expect, it } from 'vitest'
import { lastMonths, monthEnd, monthlyCashFlow, productCash } from './reports'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS } from '../db/types'
import { rupees, toCsv } from '../lib/csv'

const farmId = 'f1'
function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'T',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
    },
    pens: [],
    animals: [],
    batches: [],
    batchEvents: [],
    feedItems: [],
    feedPurchases: [],
    feedLogs: [],
    weightLogs: [],
    outputLogs: [],
    healthLogs: [],
    expenses: [],
    breedings: [],
    penMoves: [],
    cropTypes: [],
    products: [],
    productLogs: [],
    today: '2026-03-15',
    ...over,
  }
}

describe('monthly cash flow', () => {
  it('lists the last n months oldest first across a year boundary', () => {
    expect(lastMonths('2026-02-10', 3)).toEqual(['2025-12', '2026-01', '2026-02'])
    expect(monthEnd('2026-02')).toBe('2026-02-28')
  })
  it('books purchases, sales and prorated expenses in the right month', () => {
    const s = snap({
      animals: [
        {
          id: 'a',
          farmId,
          tagNo: 'a',
          species: 'goat',
          sex: 'male',
          entryDate: '2026-01-10',
          entryType: 'purchased',
          purchasePrice: 500000,
          status: 'sold',
          exitDate: '2026-03-01',
          exitType: 'meat',
          exitPrice: 900000,
        },
      ],
      batches: [
        {
          id: 'b',
          farmId,
          name: 'Lot',
          species: 'chicken',
          entryDate: '2026-01-20',
          initialCount: 100,
          purchasePrice: 300000,
          status: 'active',
        },
      ],
      // Fifty more birds bought into the lot in February are a cost that month, like the first hundred were in January.
      batchEvents: [{ id: 'ev', farmId, batchId: 'b', date: '2026-02-12', type: 'added', count: 50, price: 150000 }],
      feedPurchases: [{ id: 'p', farmId, feedItemId: 'x', date: '2026-02-05', qty: 10, totalCost: 40000 }],
      outputLogs: [
        {
          id: 'o',
          farmId,
          date: '2026-02-20',
          targetType: 'animal',
          targetId: 'a',
          type: 'milk',
          qty: 10,
          unit: 'litre',
          pricePerUnit: 6000,
          disposition: 'sold',
        },
      ],
      // 31 days Jan + 28 days Feb = 59 days, ₹5,900 → ₹3,100 Jan, ₹2,800 Feb
      expenses: [
        {
          id: 'e',
          farmId,
          targetType: 'farm',
          category: 'labour',
          amount: 590000,
          periodStart: '2026-01-01',
          periodEnd: '2026-02-28',
        },
      ],
    })
    const rows = monthlyCashFlow(s, lastMonths(s.today, 3))
    expect(rows.map((r) => r.month)).toEqual(['2026-01', '2026-02', '2026-03'])
    expect(rows[0].cost).toBeCloseTo(500000 + 310000 + 300000, 3) // the goat, the expense's share, the first hundred birds
    expect(rows[1].cost).toBeCloseTo(40000 + 280000 + 150000, 3) // the feed, the expense's share, the fifty birds added
    expect(rows[1].revenue).toBe(60000)
    expect(rows[2].revenue).toBe(900000)
    expect(rows[2].profit).toBe(900000)
  })
})

describe('what products move in cash', () => {
  const makes = snap({
    feedItems: [{ id: 'salt', farmId, name: 'Salt', unit: 'kg' }],
    feedPurchases: [{ id: 'p', farmId, feedItemId: 'salt', date: '2026-01-05', qty: 10, totalCost: 40000 }],
    products: [{ id: 'paneer', farmId, name: 'Paneer', unit: 'kg', rawType: 'milk' }],
    productLogs: [
      {
        id: 'made',
        farmId,
        date: '2026-02-27',
        productId: 'paneer',
        type: 'made',
        qty: 7.5,
        inputs: [
          { id: 'own', kind: 'own', qty: 40, unit: 'litre' },
          { id: 'milk', kind: 'bought', qty: 10, unit: 'litre', from: 'Neighbour' },
          { id: 'salt', kind: 'stock', feedItemId: 'salt', qty: 3 },
          { id: 'labour', kind: 'cost', label: 'Labour' },
          { id: 'gas', kind: 'cost', label: 'Gas' },
        ],
        // Nobody has said what the gas cost.
        inputCosts: { milk: 42000, labour: 19000 },
      },
      { id: 'sold', farmId, date: '2026-03-02', productId: 'paneer', type: 'sold', qty: 5, pricePerUnit: 38000 },
      { id: 'home', farmId, date: '2026-03-02', productId: 'paneer', type: 'home', qty: 1 },
      { id: 'orphan', farmId, date: '2026-03-02', productId: 'gone', type: 'sold', qty: 5, pricePerUnit: 38000 },
    ],
  })

  it('the month gains the sale and the cash paid, and not the stock input', () => {
    const [jan, feb, mar] = monthlyCashFlow(makes, lastMonths(makes.today, 3))
    expect(jan).toMatchObject({ revenue: 0, cost: 40000 }) // the salt, the day it was bought
    expect(feb).toMatchObject({ revenue: 0, cost: 61000, profit: -61000 })
    expect(mar).toMatchObject({ revenue: 190000, cost: 0, profit: 190000 })
  })

  it('names each row by its product and says what it was', () => {
    expect(productCash(makes)).toEqual([
      { date: '2026-02-27', kind: 'bought', name: 'Paneer', detail: 'Neighbour 10 litre', amount: 42000 },
      { date: '2026-02-27', kind: 'cost', name: 'Paneer', detail: 'Labour', amount: 19000 },
      { date: '2026-03-02', kind: 'sold', name: 'Paneer', detail: '5 kg', amount: 190000 },
    ])
  })

  it('a sale with no price has no amount: an empty cell in the CSV, not a 0, and nothing in the month', () => {
    const s = snap({
      products: makes.products,
      productLogs: [{ id: 'sold', farmId, date: '2026-03-02', productId: 'paneer', type: 'sold', qty: 5 }],
    })
    const rows = productCash(s)
    expect(rows).toEqual([{ date: '2026-03-02', kind: 'sold', name: 'Paneer', detail: '5 kg', amount: undefined }])
    expect(toCsv(['detail', 'amount'], [[rows[0].detail, rupees(rows[0].amount)]])).toContain('5 kg,\r\n')
    expect(monthlyCashFlow(s, ['2026-03'])).toEqual([{ month: '2026-03', revenue: 0, cost: 0, profit: 0 }])
  })
})

describe('csv', () => {
  it('escapes commas, quotes and newlines and adds a BOM', () => {
    const out = toCsv(
      ['a', 'b'],
      [
        ['x,y', 'say "hi"'],
        [1, 'two\nlines'],
        [undefined, null],
      ],
    )
    expect(out.startsWith('﻿')).toBe(true)
    expect(out).toContain('"x,y","say ""hi"""')
    expect(out).toContain('1,"two\nlines"')
    expect(out.trim().endsWith(',')).toBe(true)
  })

  const lineOf = (v: string | number) =>
    toCsv(['a'], [[v]])
      .split('\r\n')
      .slice(1, -1)
      .join('\r\n')

  it.each([
    ['=1+1', "'=1+1"],
    ['+91 98', "'+91 98"],
    ['-1+2', "'-1+2"],
    ['@SUM(A1)', "'@SUM(A1)"],
    ['\tx', `"'\tx"`],
    ['\rx', `"'\rx"`],
    ['  =1+1', "'  =1+1"],
    ['=HYPERLINK("x","y")', `"'=HYPERLINK(""x"",""y"")"`],
    // Not at the start, but where some spreadsheet splits the line.
    ['x;=1+1', `"x;'=1+1"`],
    ['x\t=1+1', `"x\t'=1+1"`],
    ['a\n=1+1', `"a\n'=1+1"`],
    ['a\r\n @SUM(A1)', `"a\r\n '@SUM(A1)"`],
    ['a,+1', `"a,'+1"`],
  ])('a text a spreadsheet would run as a formula is kept as text: %j', (text, cell) => {
    expect(lineOf(text)).toBe(cell)
  })

  it.each([
    ['a;b', '"a;b"'],
    ['a\tb', '"a\tb"'],
  ])('a text with a separator some spreadsheet splits on is quoted, unchanged: %j', (text, cell) => {
    expect(lineOf(text)).toBe(cell)
  })

  it('leaves numbers and ordinary text alone', () => {
    expect(lineOf(-12.5)).toBe('-12.5')
    expect(lineOf(3)).toBe('3')
    expect(lineOf('Goat-1 = best @ home')).toBe('Goat-1 = best @ home')
    expect(lineOf('2026-03-15')).toBe('2026-03-15')
    expect(lineOf('பனீர்')).toBe('பனீர்')
  })
})
