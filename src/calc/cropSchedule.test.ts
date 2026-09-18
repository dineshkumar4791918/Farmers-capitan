// The crop calendar (item 15): a row is due from planting until it is done, and what counts as
// done is a log the farmer wrote anyway — an input of the right category on the lot or its
// plot, or a harvest on the lot.

import { describe, expect, it } from 'vitest'
import { cropDueItems, cropPlanFor, nextCropDue } from './cropSchedule'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Batch, type CropType, type FeedLog, type OutputLog } from '../db/types'

const farmId = 'f1'
const TODAY = '2026-09-18'
const PLANTED = '2026-06-05' // day 0; today is day 105

const TYPE: CropType = {
  id: 'ct',
  farmId,
  name: 'Groundnut',
  shape: 'season',
  unit: 'kg',
  schedules: [
    { id: 'r-basal', kind: 'apply', category: 'fertilizer', name: 'Basal fertilizer', firstDueDays: 0 },
    { id: 'r-spray', kind: 'apply', category: 'pesticide', name: 'Spray', firstDueDays: 30, repeatDays: 15 },
    { id: 'r-harvest', kind: 'harvest', name: 'Harvest', firstDueDays: 105 },
  ],
}

const LOT: Batch = {
  id: 'lot-1',
  farmId,
  name: 'Groundnut 2026',
  species: 'crop',
  kind: 'crop',
  cropTypeId: 'ct',
  entryDate: PLANTED,
  initialCount: 1,
  purchasePrice: 0,
  penId: 'plot-1',
  status: 'active',
}

const feed = (over: Partial<FeedLog>): FeedLog => ({
  id: 'f1',
  farmId,
  date: PLANTED,
  session: 'morning',
  feedItemId: 'urea',
  qty: 10,
  targetType: 'batch',
  targetId: 'lot-1',
  ...over,
})

function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'T',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
      keeps: 'crops',
    },
    pens: [{ id: 'plot-1', farmId, name: 'North field', kind: 'plot', area: 2, areaUnit: 'acre' }],
    animals: [],
    batches: [LOT],
    batchEvents: [],
    feedItems: [
      { id: 'urea', farmId, name: 'Urea', unit: 'kg', category: 'fertilizer' },
      { id: 'spray', farmId, name: 'Neem oil', unit: 'litre', category: 'pesticide' },
      { id: 'hay', farmId, name: 'Hay', unit: 'kg' },
    ],
    feedPurchases: [],
    feedLogs: [],
    weightLogs: [],
    outputLogs: [],
    healthLogs: [],
    expenses: [],
    breedings: [],
    penMoves: [],
    cropTypes: [TYPE],
    today: TODAY,
    ...over,
  }
}

describe('when a calendar row is next due', () => {
  it('counts the first one from the day the crop went in', () => {
    const s = snap()
    expect(nextCropDue(s, LOT, TYPE.schedules![0])!.dueDate).toBe(PLANTED)
    expect(nextCropDue(s, LOT, TYPE.schedules![2])!.dueDate).toBe(TODAY) // day 105
  })

  it('a row that does not repeat drops off once it is done', () => {
    const s = snap({ feedLogs: [feed({ date: PLANTED })] })
    expect(nextCropDue(s, LOT, TYPE.schedules![0])).toBeUndefined()
  })

  it('a repeating row comes back that many days after the last time', () => {
    const s = snap({ feedLogs: [feed({ id: 'f2', feedItemId: 'spray', date: '2026-09-10' })] })
    expect(nextCropDue(s, LOT, TYPE.schedules![1])!.dueDate).toBe('2026-09-25')
  })

  it('is closed by an input of its own category and by nothing else', () => {
    // Hay on the lot is not a fertilizer, so the basal row is still waiting.
    const hay = snap({ feedLogs: [feed({ id: 'f3', feedItemId: 'hay' })] })
    expect(nextCropDue(hay, LOT, TYPE.schedules![0])).toBeDefined()
    // Fertilizer spread over the whole plot counts for the crop standing on it.
    const onPlot = snap({ feedLogs: [feed({ id: 'f4', targetType: 'pen', targetId: 'plot-1' })] })
    expect(nextCropDue(onPlot, LOT, TYPE.schedules![0])).toBeUndefined()
    // An input on another plot is somebody else's work.
    const elsewhere = snap({ feedLogs: [feed({ id: 'f5', targetType: 'pen', targetId: 'plot-9' })] })
    expect(nextCropDue(elsewhere, LOT, TYPE.schedules![0])).toBeDefined()
  })

  it('a harvest row is closed by a harvest', () => {
    const picked: OutputLog = {
      id: 'h1',
      farmId,
      date: '2026-09-16',
      targetType: 'batch',
      targetId: 'lot-1',
      type: 'harvest',
      qty: 800,
      unit: 'kg',
      disposition: 'stored',
    }
    expect(nextCropDue(snap({ outputLogs: [picked] }), LOT, TYPE.schedules![2])).toBeUndefined()
  })
})

describe('what is due on the farm', () => {
  it('lists the late and the near, soonest first, and says how late', () => {
    const due = cropDueItems(snap())
    expect(due.map((d) => d.row.id)).toEqual(['r-basal', 'r-spray', 'r-harvest'])
    expect(due[0].daysLeft).toBe(-105)
    expect(due[0].status).toBe('overdue')
    expect(due[2].status).toBe('today')
    expect(due[2].id).toBe('crop:r-harvest:lot-1')
  })

  it('says nothing about a season that has ended', () => {
    const closed = snap({ batches: [{ ...LOT, status: 'closed', closedDate: '2026-09-17' }] })
    expect(cropDueItems(closed)).toEqual([])
  })

  it('keeps a far-off row off the morning screen but on the lot page', () => {
    // Nothing is due within a week of planting except the basal row.
    const justPlanted = snap({ today: PLANTED })
    expect(cropDueItems(justPlanted).map((d) => d.row.id)).toEqual(['r-basal'])
    expect(cropPlanFor(justPlanted, 'lot-1').map((d) => d.row.id)).toEqual(['r-basal', 'r-spray'])
  })

  it('has nothing to say about a crop type with no calendar', () => {
    expect(cropDueItems(snap({ cropTypes: [{ ...TYPE, schedules: undefined }] }))).toEqual([])
  })
})
