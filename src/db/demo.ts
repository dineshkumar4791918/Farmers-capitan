import { db, TABLE_NAMES } from './db'
import { addDays, todayISO } from '../calc/dates'
import { COBB500_ID } from '../calc/growthCurve'
import {
  DEFAULT_SPECIES_WEIGHTS,
  type Animal,
  type Batch,
  type BatchCountEvent,
  type Breeding,
  type Expense,
  type Farm,
  type FeedItem,
  type FeedLog,
  type FeedPurchase,
  type HealthLog,
  type Language,
  type OutputLog,
  type Pen,
  type PenMove,
  type Session,
  type WeightLog,
} from './types'

export const DEMO_FARM_ID = 'demo-farm'
export const DEMO_FARM_NAME = 'Demo farm'

/** Everything the demo farm contains, one array per table, built relative to `today` so it always looks current. */
export interface DemoData {
  farms: Farm[]
  pens: Pen[]
  animals: Animal[]
  batches: Batch[]
  batchEvents: BatchCountEvent[]
  feedItems: FeedItem[]
  feedPurchases: FeedPurchase[]
  feedLogs: FeedLog[]
  weightLogs: WeightLog[]
  outputLogs: OutputLog[]
  healthLogs: HealthLog[]
  expenses: Expense[]
  breedings: Breeding[]
  penMoves: PenMove[]
}

/** Builds the demo farm. Ids are deterministic (prefixed `demo-`) and every date is relative to `today`. */
export function buildDemoFarm(today: string = todayISO(), language: Language = 'en'): DemoData {
  const F = DEMO_FARM_ID
  const d = (n: number) => addDays(today, -n)
  const rs = (rupees: number) => Math.round(rupees * 100)

  const farm: Farm = {
    id: F,
    name: DEMO_FARM_NAME,
    currency: 'INR',
    language,
    speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
    createdAt: new Date(d(90) + 'T08:00:00Z').toISOString(),
    demo: true,
    marketRates: { goat: { perKgLive: rs(450), enteredOn: d(5) } },
  }
  const goatPen: Pen = { id: 'demo-pen-goats', farmId: F, name: 'Goat shed' }
  const chickPen: Pen = { id: 'demo-pen-chicks', farmId: F, name: 'Chick shed' }

  // Goats: start weight and gain per 14 days (kg). G-03 was sold for meat 12 days ago; G-04 barely grows.
  const goatSpec: {
    id: string
    tag: string
    breed: string
    sex: 'male' | 'female'
    entry: number
    price: number
    w0: number
    gain: number
    ageAtEntryDays: number
    source: string
  }[] = [
    {
      id: 'demo-goat-1',
      tag: 'G-01',
      breed: 'Boer',
      sex: 'female',
      entry: 90,
      price: 7500,
      w0: 22.0,
      gain: 1.3,
      ageAtEntryDays: 300,
      source: 'Salem market',
    },
    {
      id: 'demo-goat-2',
      tag: 'G-02',
      breed: 'Tellicherry',
      sex: 'female',
      entry: 90,
      price: 6800,
      w0: 19.0,
      gain: 1.2,
      ageAtEntryDays: 270,
      source: 'Salem market',
    },
    {
      id: 'demo-goat-3',
      tag: 'G-03',
      breed: 'Boer',
      sex: 'male',
      entry: 90,
      price: 8000,
      w0: 24.0,
      gain: 1.6,
      ageAtEntryDays: 240,
      source: 'Salem market',
    },
    {
      id: 'demo-goat-4',
      tag: 'G-04',
      breed: 'Sirohi',
      sex: 'male',
      entry: 60,
      price: 6500,
      w0: 20.0,
      gain: 0.4,
      ageAtEntryDays: 200,
      source: 'Neighbour',
    },
    {
      id: 'demo-goat-5',
      tag: 'G-05',
      breed: 'Jamunapari',
      sex: 'female',
      entry: 60,
      price: 7000,
      w0: 21.0,
      gain: 1.5,
      ageAtEntryDays: 220,
      source: 'Neighbour',
    },
  ]
  const animals: Animal[] = goatSpec.map((g) => ({
    id: g.id,
    farmId: F,
    tagNo: g.tag,
    species: 'goat',
    breed: g.breed,
    sex: g.sex,
    dob: d(g.entry + g.ageAtEntryDays),
    entryDate: d(g.entry),
    entryType: 'purchased',
    purchasePrice: rs(g.price),
    source: g.source,
    penId: goatPen.id,
    status: 'active',
  }))
  const weightLogs: WeightLog[] = []
  const weigh = (targetType: 'animal' | 'batch', targetId: string, date: string, kg: number, sampleSize?: number) =>
    weightLogs.push({
      id: `demo-w-${targetId}-${date}`,
      farmId: F,
      date,
      targetType,
      targetId,
      weightKg: Math.round(kg * 100) / 100,
      method: 'scale',
      sampleSize,
    })

  // Sold for meat: G-03 left 12 days ago at 33 kg live weight, ₹450 a kilo.
  const sold = animals[2]
  const soldDaysAgo = 12
  sold.status = 'sold'
  sold.exitDate = d(soldDaysAgo)
  sold.exitType = 'meat'
  sold.exitWeightKg = 33
  sold.exitWeightBasis = 'live'
  sold.exitRatePerKg = rs(450)
  sold.exitPrice = rs(33 * 450)
  sold.exitNotes = 'Festival order'

  // Weighed on arrival and every two weeks since (until the exit for the sold one).
  for (const g of goatSpec) {
    const last = g.id === sold.id ? soldDaysAgo : 0
    for (let k = 0; g.entry - 14 * k >= last; k++) weigh('animal', g.id, d(g.entry - 14 * k), g.w0 + g.gain * k)
  }

  // Kid born on the farm 30 days ago to G-01, with the breeding record that produced it.
  const kid: Animal = {
    id: 'demo-goat-6',
    farmId: F,
    tagNo: 'G-01-K1',
    species: 'goat',
    breed: 'Boer',
    sex: 'male',
    dob: d(30),
    entryDate: d(30),
    entryType: 'born',
    purchasePrice: 0,
    motherId: 'demo-goat-1',
    penId: goatPen.id,
    status: 'active',
  }
  animals.push(kid)
  weigh('animal', kid.id, d(30), 3.2)
  weigh('animal', kid.id, d(16), 5.0)
  weigh('animal', kid.id, d(2), 6.8)
  const breedings: Breeding[] = [
    {
      id: 'demo-breeding-1',
      farmId: F,
      motherId: 'demo-goat-1',
      sireNote: 'Boer buck (neighbour)',
      matingDate: d(180),
      expectedDate: d(30),
      status: 'delivered',
      birthDate: d(30),
      bornAlive: 1,
      stillborn: 0,
    },
  ]

  // Broiler batch: 200 Cobb 500 chicks 24 days ago, a few deaths, weekly sample weights a little behind the curve.
  const batch: Batch = {
    id: 'demo-batch-1',
    farmId: F,
    name: 'Broiler lot 1',
    species: 'chicken',
    entryDate: d(24),
    initialCount: 200,
    purchasePrice: rs(9000),
    penId: chickPen.id,
    status: 'active',
    ageAtArrivalDays: 0,
    growthCurveId: COBB500_ID,
    notes: 'Cobb 500, day-old chicks',
  }
  const batchEvents: BatchCountEvent[] = [
    { id: 'demo-be-1', farmId: F, batchId: batch.id, date: d(20), type: 'died', count: 2 },
    { id: 'demo-be-2', farmId: F, batchId: batch.id, date: d(13), type: 'died', count: 1 },
    { id: 'demo-be-3', farmId: F, batchId: batch.id, date: d(5), type: 'died', count: 1 },
  ]
  weigh('batch', batch.id, d(24), 0.05, 20)
  weigh('batch', batch.id, d(17), 0.18, 10)
  weigh('batch', batch.id, d(10), 0.47, 10)
  weigh('batch', batch.id, d(3), 0.88, 10)

  // Feed: two items with purchases, logged at pen level morning and evening.
  const concentrate: FeedItem = { id: 'demo-feed-goat', farmId: F, name: 'Goat concentrate', unit: 'kg' }
  const starter: FeedItem = { id: 'demo-feed-broiler', farmId: F, name: 'Broiler starter', unit: 'kg' }
  const feedPurchases: FeedPurchase[] = [
    { id: 'demo-fp-1', farmId: F, feedItemId: concentrate.id, date: d(90), qty: 100, totalCost: rs(3800) },
    { id: 'demo-fp-2', farmId: F, feedItemId: concentrate.id, date: d(40), qty: 100, totalCost: rs(4000) },
    { id: 'demo-fp-3', farmId: F, feedItemId: starter.id, date: d(24), qty: 100, totalCost: rs(4600) },
    { id: 'demo-fp-4', farmId: F, feedItemId: starter.id, date: d(10), qty: 150, totalCost: rs(6900) },
  ]
  const costPerKg = (item: FeedItem) => {
    const ps = feedPurchases.filter((p) => p.feedItemId === item.id)
    return ps.reduce((a, p) => a + p.totalCost, 0) / ps.reduce((a, p) => a + p.qty, 0)
  }
  const feedLogs: FeedLog[] = []
  const logFeed = (date: string, session: Session, item: FeedItem, qty: number, penId: string) =>
    feedLogs.push({
      id: `demo-fl-${penId}-${date}-${session}`,
      farmId: F,
      date,
      session,
      feedItemId: item.id,
      qty,
      costAtLog: Math.round(qty * costPerKg(item)),
      targetType: 'pen',
      targetId: penId,
    })
  // Goats: 2 kg concentrate per session for the last 30 days. This morning is logged, this evening is not yet.
  for (let n = 30; n >= 0; n--) {
    logFeed(d(n), 'morning', concentrate, 2, goatPen.id)
    if (n > 0) logFeed(d(n), 'evening', concentrate, 2, goatPen.id)
  }
  // Chicks: the ration grows with age, from 1.5 kg a day to about 15 kg (roughly 1.3 kg feed per kg gained).
  for (let age = 0; age <= 24; age++) {
    const n = 24 - age
    const half = Math.round(((1.5 + 0.58 * age) / 2) * 10) / 10
    logFeed(d(n), 'morning', starter, half, chickPen.id)
    if (n > 0) logFeed(d(n), 'evening', starter, half, chickPen.id)
  }

  // Milk from the two does over the last two weeks: G-02 sold at ₹60 a litre, G-05 used at home.
  const outputLogs: OutputLog[] = []
  for (let n = 14; n >= 1; n--) {
    outputLogs.push({
      id: `demo-o-g2-${n}`,
      farmId: F,
      date: d(n),
      session: 'morning',
      targetType: 'animal',
      targetId: 'demo-goat-2',
      type: 'milk',
      qty: 0.8,
      unit: 'litre',
      pricePerUnit: rs(60),
      disposition: 'sold',
    })
    if (n % 2 === 0)
      outputLogs.push({
        id: `demo-o-g5-${n}`,
        farmId: F,
        date: d(n),
        session: 'morning',
        targetType: 'animal',
        targetId: 'demo-goat-5',
        type: 'milk',
        qty: 0.6,
        unit: 'litre',
        pricePerUnit: rs(60),
        disposition: 'home',
      })
  }

  // Health: a pen-wide deworming that is due again in 5 days, and the batch's vaccine.
  const healthLogs: HealthLog[] = [
    {
      id: 'demo-h-1',
      farmId: F,
      date: d(85),
      targetType: 'pen',
      targetId: goatPen.id,
      type: 'deworm',
      name: 'Albendazole',
      cost: rs(120),
      nextDueDate: addDays(today, 5),
    },
    {
      id: 'demo-h-2',
      farmId: F,
      date: d(17),
      targetType: 'batch',
      targetId: batch.id,
      type: 'vaccine',
      name: 'Lasota (ND)',
      cost: rs(200),
    },
  ]
  const expenses: Expense[] = [
    {
      id: 'demo-e-1',
      farmId: F,
      targetType: 'farm',
      category: 'labour',
      amount: rs(6000),
      periodStart: d(30),
      periodEnd: d(1),
      notes: 'Monthly wages',
    },
  ]

  return {
    farms: [farm],
    pens: [goatPen, chickPen],
    animals,
    batches: [batch],
    batchEvents,
    feedItems: [concentrate, starter],
    feedPurchases,
    feedLogs,
    weightLogs,
    outputLogs,
    healthLogs,
    expenses,
    breedings,
    penMoves: [],
  }
}

/** Replaces everything on this phone with the demo farm. */
export async function seedDemoFarm(today: string = todayISO(), language: Language = 'en'): Promise<void> {
  const data = buildDemoFarm(today, language)
  await db.transaction(
    'rw',
    TABLE_NAMES.map((n) => db.table(n)),
    async () => {
      for (const name of TABLE_NAMES) {
        await db.table(name).clear()
        const rows = data[name]
        if (rows.length) await db.table(name).bulkAdd(rows as never[])
      }
    },
  )
}
