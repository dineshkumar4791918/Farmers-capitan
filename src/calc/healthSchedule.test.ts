import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_HEALTH_SCHEDULES,
  allHealthDue,
  basisDate,
  canonicalHealthName,
  healthPlanFor,
  healthScheduleName,
  schedulesBySpecies,
  schedulesFor,
  scheduledHealthItems,
} from './healthSchedule'
import i18n from '../i18n'
import { dueHealthItems, type DueItem } from './health'
import type { Snapshot } from './snapshot'
import { DEFAULT_SPECIES_WEIGHTS, type Animal, type Batch, type HealthLog, type HealthScheduleRow } from '../db/types'

const farmId = 'f1'
const TODAY = '2026-09-16'
/** 100 days before TODAY. */
const BORN = '2026-06-08'

function goat(extra: Partial<Animal> = {}): Animal {
  return {
    id: 'g1',
    farmId,
    tagNo: 'G-1',
    species: 'goat',
    sex: 'female',
    dob: BORN,
    entryDate: BORN,
    entryType: 'born',
    purchasePrice: 0,
    status: 'active',
    ...extra,
  }
}
function chicks(extra: Partial<Batch> = {}): Batch {
  return {
    id: 'b1',
    farmId,
    name: 'Lot 3',
    species: 'chicken',
    entryDate: '2026-09-09',
    initialCount: 200,
    purchasePrice: 800000,
    status: 'active',
    ...extra,
  }
}
function log(extra: Partial<HealthLog>): HealthLog {
  return {
    id: extra.id ?? 'h1',
    farmId,
    date: TODAY,
    targetType: 'animal',
    targetId: 'g1',
    type: 'vaccine',
    name: 'PPR',
    cost: 0,
    ...extra,
  }
}
function snap(over: Partial<Snapshot> = {}): Snapshot {
  return {
    farm: {
      id: farmId,
      name: 'Test',
      currency: 'INR',
      language: 'en',
      speciesWeights: DEFAULT_SPECIES_WEIGHTS,
      createdAt: '',
    },
    pens: [],
    animals: [goat()],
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
    today: TODAY,
    ...over,
  }
}
const byName = (items: DueItem[], name: string) => items.find((d) => d.log.name === name)

describe('defaults and lookup', () => {
  it('has the built-in rows per species and uses them when the farm has none saved', () => {
    const names = (sp: string) =>
      DEFAULT_HEALTH_SCHEDULES.filter((r) => r.species === sp).map(
        (r) => `${r.name}:${r.firstDueDays}:${r.repeatDays ?? 0}`,
      )
    expect(names('goat')).toEqual(['PPR:120:365', 'Enterotoxaemia:90:180', 'Deworming:30:90'])
    expect(names('sheep')).toEqual(names('goat'))
    expect(names('cow')).toEqual(['FMD:120:180', 'Deworming:90:90'])
    expect(names('buffalo')).toEqual(names('cow'))
    expect(names('chicken')).toEqual(['ND Lasota:7:0', 'IBD:14:0', 'ND booster:21:0'])
    expect(names('duck')).toEqual([])
    expect(names('quail')).toEqual([])
    expect(new Set(DEFAULT_HEALTH_SCHEDULES.map((r) => r.id)).size).toBe(DEFAULT_HEALTH_SCHEDULES.length)
    expect(schedulesFor({})).toBe(DEFAULT_HEALTH_SCHEDULES)
    expect(schedulesFor({ healthSchedules: [] })).toEqual([])
  })
  it('groups rows by species in the given order, each sorted by first due day', () => {
    const g = schedulesBySpecies(DEFAULT_HEALTH_SCHEDULES, ['chicken', 'goat', 'cow'])
    expect(g.map(([sp]) => sp)).toEqual(['chicken', 'goat', 'cow', 'sheep', 'buffalo'])
    expect(g[1][1].map((r) => r.name)).toEqual(['Deworming', 'Enterotoxaemia', 'PPR'])
  })
})

describe('scheduledHealthItems: goat born 100 days ago', () => {
  it('with no logs, PPR is due in 20 days; enterotoxaemia and deworming are overdue', () => {
    const items = scheduledHealthItems(snap(), 60)
    const ppr = byName(items, 'PPR')!
    expect(ppr.dueDate).toBe('2026-10-06')
    expect(ppr.daysLeft).toBe(20)
    expect(ppr.status).toBe('soon')
    expect(ppr.source).toBe('schedule')
    expect(ppr.repeatDays).toBe(365)
    expect(ppr.log.type).toBe('vaccine')
    expect(ppr.log).toMatchObject({ targetType: 'animal', targetId: 'g1', name: 'PPR', nextDueDate: '2026-10-06' })
    expect(ppr.targetName).toBe('G-1')
    const et = byName(items, 'Enterotoxaemia')!
    expect(et.dueDate).toBe('2026-09-06')
    expect(et.daysLeft).toBe(-10)
    expect(et.status).toBe('overdue')
    const dw = byName(items, 'Deworming')!
    expect(dw.dueDate).toBe('2026-07-08')
    expect(dw.daysLeft).toBe(-70)
    expect(dw.log.type).toBe('deworm')
    expect(dw.repeatDays).toBe(90)
  })
  it('the Home horizon (7 days) keeps the overdue rows but not PPR', () => {
    const names = scheduledHealthItems(snap())
      .map((d) => d.log.name)
      .sort()
    expect(names).toEqual(['Deworming', 'Enterotoxaemia'])
  })
  it('after logging PPR today the next one is in 365 days', () => {
    const s = snap({ healthLogs: [log({ name: 'ppr' })] })
    expect(byName(scheduledHealthItems(s, 7), 'PPR')).toBeUndefined()
    const ppr = byName(scheduledHealthItems(s, 400), 'PPR')!
    expect(ppr.dueDate).toBe('2027-09-16')
    expect(ppr.daysLeft).toBe(365)
    expect(ppr.log.date).toBe(TODAY)
  })
  it('a row without repeat disappears once it is logged', () => {
    const rows: HealthScheduleRow[] = [
      { id: 'x', species: 'goat', type: 'vaccine', name: 'Once', firstDueDays: 10, basis: 'birth' },
    ]
    const before = scheduledHealthItems(snap({ farm: { ...snap().farm, healthSchedules: rows } }), 7)
    expect(before.map((d) => d.log.name)).toEqual(['Once'])
    expect(before[0].repeatDays).toBe(0)
    const after = scheduledHealthItems(
      snap({
        farm: { ...snap().farm, healthSchedules: rows },
        healthLogs: [log({ name: 'Once', date: '2026-09-01' })],
      }),
      400,
    )
    expect(after).toEqual([])
  })
  it('a pen-level log for the pen the goat was in that day counts as done', () => {
    const s = snap({
      pens: [{ id: 'p1', farmId, name: 'Pen A' }],
      animals: [goat({ penId: 'p1' })],
      healthLogs: [log({ targetType: 'pen', targetId: 'p1', type: 'deworm', name: 'Deworming', date: '2026-09-06' })],
    })
    const dw = byName(scheduledHealthItems(s, 100), 'Deworming')!
    expect(dw.dueDate).toBe('2026-12-05')
    expect(dw.daysLeft).toBe(80)
    const other = snap({
      pens: [
        { id: 'p1', farmId, name: 'Pen A' },
        { id: 'p2', farmId, name: 'Pen B' },
      ],
      animals: [goat({ penId: 'p2' })],
      healthLogs: s.healthLogs,
    })
    expect(byName(scheduledHealthItems(other, 100), 'Deworming')!.dueDate).toBe('2026-07-08')
  })
  it('an edited row (PPR first at 150 days) moves the date', () => {
    const rows = DEFAULT_HEALTH_SCHEDULES.map((r) => (r.id === 'goat-ppr' ? { ...r, firstDueDays: 150 } : r))
    const ppr = byName(scheduledHealthItems(snap({ farm: { ...snap().farm, healthSchedules: rows } }), 60), 'PPR')!
    expect(ppr.dueDate).toBe('2026-11-05')
    expect(ppr.daysLeft).toBe(50)
  })
  it('a missing date of birth falls back to the entry date; the entry basis ignores the dob', () => {
    const noDob = scheduledHealthItems(
      snap({ animals: [goat({ dob: undefined, entryDate: BORN, entryType: 'purchased' })] }),
      60,
    )
    expect(byName(noDob, 'PPR')!.dueDate).toBe('2026-10-06')
    const bought = goat({ dob: '2025-01-01', entryDate: '2026-09-10', entryType: 'purchased' })
    const rows: HealthScheduleRow[] = [
      { id: 'x', species: 'goat', type: 'deworm', name: 'Deworming', firstDueDays: 7, basis: 'entry', repeatDays: 90 },
    ]
    const items = scheduledHealthItems(snap({ animals: [bought], farm: { ...snap().farm, healthSchedules: rows } }), 60)
    expect(items[0].dueDate).toBe('2026-09-17')
    expect(basisDate({ type: 'animal', row: bought }, 'birth')).toBe('2025-01-01')
    expect(basisDate({ type: 'animal', row: bought }, 'entry')).toBe('2026-09-10')
  })
  it('exited animals and other species are excluded', () => {
    const s = snap({
      animals: [
        goat({ status: 'sold', exitDate: '2026-09-10', exitType: 'meat' }),
        goat({ id: 'g2', tagNo: 'G-2', status: 'dead', exitDate: '2026-09-01', exitType: 'dead' }),
        goat({ id: 'c1', tagNo: 'C-1', species: 'cow' }),
      ],
    })
    const items = scheduledHealthItems(s, 60)
    expect(items.every((d) => d.log.targetId === 'c1')).toBe(true)
    expect(items.map((d) => [d.log.name, d.dueDate])).toEqual([
      ['FMD', '2026-10-06'],
      ['Deworming', '2026-09-06'],
    ])
    expect(scheduledHealthItems(snap({ farm: { ...snap().farm, healthSchedules: [] } }), 60)).toEqual([])
  })
})

describe('scheduledHealthItems: chicken batch by age', () => {
  it('a batch at day 7 has ND Lasota due today, IBD in 7 and the booster in 14 days', () => {
    const items = scheduledHealthItems(snap({ animals: [], batches: [chicks()] }), 60)
    expect(items.map((d) => [d.log.name, d.daysLeft, d.status])).toEqual([
      ['ND Lasota', 0, 'today'],
      ['IBD', 7, 'soon'],
      ['ND booster', 14, 'soon'],
    ])
    expect(items[0].targetName).toBe('Lot 3')
    expect(items[0].log.targetType).toBe('batch')
    expect(items[0].repeatDays).toBe(0)
  })
  it('allows for the age at arrival and skips closed batches', () => {
    const arrived = scheduledHealthItems(
      snap({ animals: [], batches: [chicks({ entryDate: '2026-09-10', ageAtArrivalDays: 1 })] }),
      60,
    )
    expect(byName(arrived, 'ND Lasota')!.daysLeft).toBe(0)
    expect(basisDate({ type: 'batch', row: chicks({ entryDate: '2026-09-10', ageAtArrivalDays: 1 }) }, 'age')).toBe(
      '2026-09-09',
    )
    expect(
      scheduledHealthItems(
        snap({ animals: [], batches: [chicks({ status: 'closed', closedDate: '2026-09-15' })] }),
        60,
      ),
    ).toEqual([])
  })
  it('a logged vaccine drops off the list', () => {
    const s = snap({
      animals: [],
      batches: [chicks()],
      healthLogs: [log({ targetType: 'batch', targetId: 'b1', name: 'nd lasota' })],
    })
    expect(scheduledHealthItems(s, 60).map((d) => d.log.name)).toEqual(['IBD', 'ND booster'])
  })
})

describe('allHealthDue: merge with manual reminders', () => {
  it('a manual reminder for the same target, type and name replaces the schedule item', () => {
    const manual = log({ date: '2026-09-01', nextDueDate: '2026-09-20' })
    const s = snap({ healthLogs: [manual] })
    const items = allHealthDue(s, 60)
    const pprs = items.filter((d) => d.log.name === 'PPR')
    expect(pprs).toHaveLength(1)
    expect(pprs[0].source).toBe('log')
    expect(pprs[0].log.id).toBe('h1')
    expect(pprs[0].dueDate).toBe('2026-09-20')
    expect(pprs[0].repeatDays).toBe(19)
    expect(dueHealthItems(s, 60)).toHaveLength(1)
  })
  it('a manual reminder beyond the horizon still silences the schedule item', () => {
    const s = snap({ healthLogs: [log({ date: '2026-09-01', nextDueDate: '2027-01-01' })] })
    expect(allHealthDue(s, 60).filter((d) => d.log.name === 'PPR')).toEqual([])
  })
  it('is sorted by due date and carries the source of every item', () => {
    const s = snap({
      healthLogs: [
        log({ id: 'h9', type: 'treatment', name: 'Hoof trim', date: '2026-09-10', nextDueDate: '2026-09-17' }),
      ],
    })
    const items = allHealthDue(s, 60)
    expect(items.map((d) => d.dueDate)).toEqual([...items.map((d) => d.dueDate)].sort())
    expect(items.map((d) => `${d.log.name}:${d.source}`)).toEqual([
      'Deworming:schedule',
      'Enterotoxaemia:schedule',
      'Hoof trim:log',
      'PPR:schedule',
    ])
  })
  it('healthPlanFor lists one target over 60 days', () => {
    const s = snap({ animals: [goat(), goat({ id: 'g2', tagNo: 'G-2' })], batches: [chicks()] })
    const plan = healthPlanFor(s, { type: 'animal', id: 'g2' })
    expect(plan.every((d) => d.log.targetId === 'g2')).toBe(true)
    expect(plan.map((d) => d.log.name)).toEqual(['Deworming', 'Enterotoxaemia', 'PPR'])
    expect(healthPlanFor(s, { type: 'batch', id: 'b1' }).map((d) => d.log.name)).toEqual([
      'ND Lasota',
      'IBD',
      'ND booster',
    ])
  })
})

describe('harden review: pen logs and exits', () => {
  it('a pen-level log from before the animal was on the farm does not count as done', () => {
    // Pen A had PPR on 1 Sep; G-2 (138 days old) arrived in Pen A on 10 Sep and was never vaccinated.
    const bought = goat({
      id: 'g2',
      tagNo: 'G-2',
      dob: '2026-05-01',
      entryDate: '2026-09-10',
      entryType: 'purchased',
      penId: 'p1',
    })
    const s = snap({
      pens: [{ id: 'p1', farmId, name: 'Pen A' }],
      animals: [bought],
      healthLogs: [log({ targetType: 'pen', targetId: 'p1', date: '2026-09-01' })],
    })
    const ppr = byName(scheduledHealthItems(s, 60), 'PPR')
    expect(ppr?.dueDate).toBe('2026-08-29')
    expect(ppr?.status).toBe('overdue')
    // A pen-level log while it was there still counts.
    const there = snap({ ...s, healthLogs: [log({ targetType: 'pen', targetId: 'p1', date: '2026-09-12' })] })
    expect(byName(scheduledHealthItems(there, 60), 'PPR')).toBeUndefined()
    expect(byName(scheduledHealthItems(there, 400), 'PPR')!.dueDate).toBe('2027-09-12')
  })
  it('an animal sold today and a batch closed today are no longer scheduled', () => {
    const s = snap({
      animals: [goat({ status: 'sold', exitDate: TODAY, exitType: 'live' })],
      batches: [chicks({ status: 'closed', closedDate: TODAY })],
      // A manual reminder on the sold goat must not offer "Done" either.
      healthLogs: [
        log({ id: 'h9', type: 'treatment', name: 'Hoof trim', date: '2026-09-10', nextDueDate: '2026-09-17' }),
      ],
    })
    expect(scheduledHealthItems(s, 60)).toEqual([])
    expect(dueHealthItems(s, 60)).toEqual([])
    expect(allHealthDue(s, 60)).toEqual([])
  })
})

// Item 13: the built-in names are stored in English on the farm row and translated on the way to
// the screen, so a Tamil phone never shows Latin beside a translated type — and never rewrites a
// row that is already in the cloud. What holds it together is the matching rule: a schedule row is
// closed by a log of the same type whose name has the same canonical key, and every rendering of a
// built-in name, in every language, has the same key as the stored English one.
describe('built-in names: shown translated, matched in either language', () => {
  const PPR_TA = 'பி.பி.ஆர்.'
  const DEWORM_TA = 'குடற்புழு நீக்கம்'
  /** The goat's PPR log, and the next due date its 365-day repeat lands on. */
  const LOGGED_ON = '2026-09-10'
  const NEXT_DUE = '2027-09-10'

  const inTamil = async (body: () => void) => {
    await i18n.changeLanguage('ta')
    body()
  }
  afterEach(async () => {
    await i18n.changeLanguage('en')
  })

  it('folds every rendering of a built-in name onto the stored English one, and nothing else', () => {
    expect(canonicalHealthName('PPR')).toBe('ppr')
    expect(canonicalHealthName(' ppr ')).toBe('ppr')
    expect(canonicalHealthName(PPR_TA)).toBe('ppr')
    expect(canonicalHealthName(DEWORM_TA)).toBe('deworming')
    // A name the farmer typed is nobody's built-in: it stands for itself, in any script.
    expect(canonicalHealthName('Hoof trim')).toBe('hoof trim')
    expect(canonicalHealthName('குளம்பு வெட்டு')).toBe('குளம்பு வெட்டு')
  })

  it('shows English in English and Tamil in Tamil, and an own name exactly as typed', async () => {
    expect(healthScheduleName('PPR')).toBe('PPR')
    expect(byName(scheduledHealthItems(snap(), 60), 'PPR')).toBeDefined()
    await inTamil(() => {
      expect(healthScheduleName('PPR')).toBe(PPR_TA)
      expect(healthScheduleName('Deworming')).toBe(DEWORM_TA)
      expect(healthScheduleName('Hoof trim')).toBe('Hoof trim')
      // What Home's due list and the Health plan draw — and what their prefill carries to the form.
      expect(byName(scheduledHealthItems(snap(), 60), PPR_TA)).toBeDefined()
      expect(byName(scheduledHealthItems(snap(), 60), 'PPR')).toBeUndefined()
    })
  })

  it('closes the row from a Tamil prefill, and keeps it closed when the phone goes back to English', async () => {
    // The farmer taps Done on a Tamil phone, so the log is saved under the name Tamil showed.
    const s = snap({ healthLogs: [log({ name: PPR_TA, date: LOGGED_ON })] })
    await inTamil(() => {
      expect(byName(scheduledHealthItems(s, 60), PPR_TA)).toBeUndefined()
      expect(byName(scheduledHealthItems(s, 400), PPR_TA)!.dueDate).toBe(NEXT_DUE)
    })
    await i18n.changeLanguage('en')
    expect(byName(scheduledHealthItems(s, 60), 'PPR')).toBeUndefined()
    expect(byName(scheduledHealthItems(s, 400), 'PPR')!.dueDate).toBe(NEXT_DUE)
  })

  it('closes the row on a Tamil phone from an English log written before this change', async () => {
    const s = snap({ healthLogs: [log({ name: 'PPR', date: LOGGED_ON })] })
    expect(byName(scheduledHealthItems(s, 60), 'PPR')).toBeUndefined()
    await inTamil(() => {
      expect(byName(scheduledHealthItems(s, 60), PPR_TA)).toBeUndefined()
      expect(byName(scheduledHealthItems(s, 400), PPR_TA)!.dueDate).toBe(NEXT_DUE)
    })
  })

  it('does not list a reminder and a schedule item twice when the two are in different languages', async () => {
    // A manual reminder saved in Tamil covers the English-named row it came from, and the other way.
    const s = snap({ healthLogs: [log({ name: PPR_TA, date: '2026-09-01', nextDueDate: '2026-09-20' })] })
    const pprs = allHealthDue(s, 60).filter((d) => canonicalHealthName(d.log.name) === 'ppr')
    expect(pprs).toHaveLength(1)
    expect(pprs[0].source).toBe('log')
    await inTamil(() => {
      expect(allHealthDue(s, 60).filter((d) => canonicalHealthName(d.log.name) === 'ppr')).toHaveLength(1)
    })
  })

  it('leaves the stored rows and the saved list on the farm in English', async () => {
    await inTamil(() => {
      expect(DEFAULT_HEALTH_SCHEDULES.map((r) => r.name)).toContain('PPR')
      expect(schedulesFor({}).map((r) => r.name)).toContain('Deworming')
    })
  })
})
