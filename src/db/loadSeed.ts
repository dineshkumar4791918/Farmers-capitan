// Load-test farm: the target-user farm from docs/PRODUCT_PLAN.md at full size, for the
// performance checks (vitest timing in loadSeed.test.ts and the Playwright script that
// injects this module into a preview build). Not imported by the app, so it never reaches
// the production bundle. Same shape and conventions as demo.ts: deterministic `load-` ids,
// every date relative to `today`, money in paise.
//
//   6 pens · 80 goats over 5 pens (entries spread over 18 months, 25 sold with weights)
//   3 broiler batches of 500 (two closed, one at day 20) with weekly events and weights
//   8 feed items (2 rations) · 30 purchases · 6 months of feed logs twice a day per pen
//   weekly goat weights · monthly pen health · 40 expenses · 20 pen moves · a market rate
//   2 plots · 3 crop types · 3 seasons (two harvested and sold, one growing) with inputs (item 15)
//   1 coconut grove of 60 palms with a year of rounds, 4 of them tagged and ranked (item 16)
//   2 acres of CO-4 grass cut every 45 days and fed back to shed A at what it cost to grow (item 17)
//   6 does' milk kept for six months · 3 products, a batch of each a day for three years, a sale
//   of each every third day (item 22)

import { db, TABLE_NAMES } from './db'
import { addDays, todayISO } from '../calc/dates'
import { COBB500_ID } from '../calc/growthCurve'
import { rationCostWith } from '../calc/ration'
import type { DemoData } from './demo'
import {
  DEFAULT_SPECIES_WEIGHTS,
  type Animal,
  type Batch,
  type BatchCountEvent,
  type CropType,
  type Expense,
  type Farm,
  type FeedItem,
  type FeedLog,
  type FeedPurchase,
  type HealthLog,
  type OutputLog,
  type Pen,
  type PenMove,
  type Product,
  type ProductInput,
  type ProductLog,
  type Session,
  type WeightLog,
} from './types'

export const LOAD_FARM_ID = 'load-farm'
export const LOAD_FARM_NAME = 'Load test farm'

/** Small deterministic generator (mulberry32) so the dataset is the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const round1 = (x: number) => Math.round(x * 10) / 10
const round2 = (x: number) => Math.round(x * 100) / 100

/** How far back the products go: three years, a batch of each a day. */
const PRODUCT_DAYS = 3 * 365

/**
 * The load farm's three products and their logs: one from milk, one from a harvest, and one made
 * from that second product and a feed stock item. Exported for src/db/scale.test.ts, which puts
 * the same shape on its own farm.
 */
export function loadProducts(
  farmId: string,
  today: string,
  prefix: string,
  refs: { cropTypeId: string; feedItemId: string },
): { products: Product[]; productLogs: ProductLog[] } {
  const rs = (rupees: number) => Math.round(rupees * 100)
  const oilId = `${prefix}-product-oil`
  const specs: {
    key: string
    product: Omit<Product, 'id' | 'farmId' | 'salePriceOn' | 'rawPriceOn'>
    made: number
    inputs: Omit<ProductInput, 'id'>[]
    /** What was paid, for the last input. */
    paid: number
    /** Sold every third day: what three days made, less what the laddu drew of it. */
    sells: number
  }[] = [
    {
      key: 'paneer',
      product: { name: 'Paneer', nameTa: 'பனீர்', unit: 'kg', rawType: 'milk', salePrice: rs(380), rawPrice: rs(45) },
      made: 1,
      inputs: [
        { kind: 'own', qty: 6, unit: 'litre' },
        { kind: 'cost', label: 'Firewood' },
      ],
      paid: rs(30),
      sells: 3,
    },
    {
      key: 'oil',
      product: {
        name: 'Groundnut oil',
        nameTa: 'கடலை எண்ணெய்',
        unit: 'litre',
        rawType: 'harvest',
        rawCropTypeId: refs.cropTypeId,
        salePrice: rs(320),
        rawPrice: rs(60),
      },
      made: 1,
      inputs: [
        { kind: 'own', qty: 2.5, unit: 'kg' },
        { kind: 'cost', label: 'Pressing' },
      ],
      paid: rs(40),
      sells: 2.4,
    },
    {
      key: 'laddu',
      product: {
        name: 'Laddu',
        nameTa: 'லட்டு',
        unit: 'kg',
        rawType: 'product',
        rawProductId: oilId,
        salePrice: rs(400),
      },
      made: 1,
      inputs: [
        { kind: 'product', productId: oilId, qty: 0.2, unit: 'litre' },
        { kind: 'stock', feedItemId: refs.feedItemId, qty: 0.2, unit: 'kg' },
        { kind: 'bought', qty: 0.3, unit: 'kg', from: 'Salem market' },
      ],
      paid: rs(25),
      sells: 3,
    },
  ]
  const products: Product[] = []
  const productLogs: ProductLog[] = []
  for (const spec of specs) {
    const product: Product = {
      id: `${prefix}-product-${spec.key}`,
      farmId,
      ...spec.product,
      salePriceOn: addDays(today, -30),
      rawPriceOn: spec.product.rawPrice ? addDays(today, -30) : undefined,
    }
    products.push(product)
    for (let n = PRODUCT_DAYS - 1; n >= 0; n--) {
      const date = addDays(today, -n)
      const id = `${prefix}-pl-${spec.key}-${n}`
      const inputs = spec.inputs.map((i, k) => ({ id: `${id}-i${k}`, ...i }))
      productLogs.push({
        id,
        farmId,
        date,
        productId: product.id,
        type: 'made',
        qty: spec.made,
        inputs,
        inputCosts: { [inputs[inputs.length - 1].id]: spec.paid },
      })
      // Selling out is what lets the running average forget the batches that could not be priced
      // (src/calc/products.ts); today only half is sold, so there is stock in hand.
      if (n % 3 === 0)
        productLogs.push({
          id: `${id}-sold`,
          farmId,
          date,
          productId: product.id,
          type: 'sold',
          qty: n === 0 ? spec.sells / 2 : spec.sells,
          pricePerUnit: product.salePrice,
        })
    }
  }
  return { products, productLogs }
}

/** Builds the load-test farm relative to `today`. */
export function buildLoadFarm(today: string = todayISO()): DemoData {
  const F = LOAD_FARM_ID
  const d = (n: number) => addDays(today, -n)
  const rs = (rupees: number) => Math.round(rupees * 100)
  const rand = rng(20260916)
  const between = (lo: number, hi: number) => lo + rand() * (hi - lo)

  const farm: Farm = {
    id: F,
    name: LOAD_FARM_NAME,
    currency: 'INR',
    language: 'en',
    speciesWeights: { ...DEFAULT_SPECIES_WEIGHTS },
    createdAt: new Date(d(560) + 'T08:00:00Z').toISOString(),
    demo: true,
    keeps: 'both',
    makesProducts: true,
    marketRates: { goat: { perKgLive: rs(480), enteredOn: d(5) } },
  }

  // Pens: five goat sheds and one broiler house.
  const goatPens: Pen[] = ['A', 'B', 'C', 'D', 'E'].map((x, i) => ({
    id: `load-pen-${i + 1}`,
    farmId: F,
    name: `Shed ${x}`,
  }))
  const broilerPen: Pen = { id: 'load-pen-broiler', farmId: F, name: 'Broiler house' }
  // Two plots, because the farm keeps both (item 15): the crops carry their own costs and the
  // shared bills still go to the animals, which is what the window has to stay small through.
  const plots: Pen[] = [
    { id: 'load-plot-1', farmId: F, name: 'North field', kind: 'plot', area: 2, areaUnit: 'acre' },
    { id: 'load-plot-2', farmId: F, name: 'Well field', kind: 'plot', area: 75, areaUnit: 'cent' },
  ]
  const pens = [...goatPens, broilerPen, ...plots]

  // Goats: 80 spread over the last 18 months, 16 per shed. In each block of 16 the first 5 were sold.
  const breeds = ['Boer', 'Tellicherry', 'Sirohi', 'Jamunapari', 'Kanni']
  const animals: Animal[] = []
  const weightLogs: WeightLog[] = []
  const weigh = (targetType: 'animal' | 'batch', targetId: string, date: string, kg: number, sampleSize?: number) =>
    weightLogs.push({
      id: `load-w-${targetId}-${date}`,
      farmId: F,
      date,
      targetType,
      targetId,
      weightKg: round2(kg),
      method: 'scale',
      sampleSize,
    })
  const goatSpec: { id: string; entry: number; exit?: number; w0: number; gain: number; pen: number }[] = []
  for (let i = 0; i < 80; i++) {
    const id = `load-goat-${String(i + 1).padStart(2, '0')}`
    const entry = 540 - Math.floor((i * 540) / 80)
    const pen = i % 5
    const ageAtEntry = Math.round(between(150, 300))
    const w0 = round1(between(14, 22))
    const gain = between(0.06, 0.12)
    const sold = i % 16 < 5
    const exit = sold ? Math.max(3, entry - 60 - Math.floor(rand() * 200)) : undefined
    goatSpec.push({ id, entry, exit, w0, gain, pen })
    const a: Animal = {
      id,
      farmId: F,
      tagNo: `G-${String(i + 1).padStart(3, '0')}`,
      species: 'goat',
      breed: breeds[i % breeds.length],
      sex: i % 3 === 0 ? 'male' : 'female',
      dob: d(entry + ageAtEntry),
      entryDate: d(entry),
      entryType: 'purchased',
      purchasePrice: rs(Math.round(between(5000, 9000))),
      source: i % 2 ? 'Salem market' : 'Neighbour',
      penId: goatPens[pen].id,
      status: 'active',
    }
    if (exit !== undefined) {
      const kg = round1(Math.min(48, w0 + gain * (entry - exit)))
      const rate = Math.round(between(420, 480))
      a.status = 'sold'
      a.exitDate = d(exit)
      a.exitType = 'meat'
      a.exitWeightKg = kg
      a.exitWeightBasis = 'live'
      a.exitRatePerKg = rs(rate)
      a.exitPrice = rs(Math.round(kg * rate))
    }
    animals.push(a)
  }
  // Weights: on arrival, every 4 weeks before that, weekly over the last 30 weeks, and at exit.
  const weightOn = (g: (typeof goatSpec)[number], daysAgo: number) =>
    Math.min(48, g.w0 + g.gain * (g.entry - daysAgo) * (1 - (g.entry - daysAgo) / 2000))
  for (const g of goatSpec) {
    const last = g.exit ?? 0
    const dates = new Set<number>()
    dates.add(g.entry)
    for (let n = g.entry - 28; n > 210; n -= 28) if (n >= last) dates.add(n)
    for (let n = 210; n >= last; n -= 7) if (n <= g.entry) dates.add(n)
    if (g.exit !== undefined) dates.add(g.exit)
    for (const n of dates) weigh('animal', g.id, d(n), weightOn(g, n))
  }

  // Pen moves: 20 active goats moved once to the next shed.
  const penMoves: PenMove[] = []
  for (let i = 0; i < 80; i++) {
    if (![5, 7, 9, 11].includes(i % 16)) continue
    const g = goatSpec[i]
    const from = goatPens[g.pen],
      to = goatPens[(g.pen + 1) % 5]
    const when = Math.min(g.entry - 5, 30 + ((i * 7) % 120))
    penMoves.push({
      id: `load-move-${g.id}`,
      farmId: F,
      targetType: 'animal',
      targetId: g.id,
      date: d(when),
      fromPenId: from.id,
      penId: to.id,
    })
    animals[i].penId = to.id
  }

  // Broilers: three lots of 500 Cobb 500 in the broiler house; two closed at day 42, one at day 20.
  const batchSpec = [
    { id: 'load-batch-1', name: 'Broiler lot 1', entry: 150, days: 42, closed: true },
    { id: 'load-batch-2', name: 'Broiler lot 2', entry: 95, days: 42, closed: true },
    { id: 'load-batch-3', name: 'Broiler lot 3', entry: 20, days: 20, closed: false },
  ]
  const cobb = [0.045, 0.19, 0.49, 0.95, 1.52, 2.16, 2.85]
  const batches: Batch[] = []
  const batchEvents: BatchCountEvent[] = []
  const healthLogs: HealthLog[] = []
  for (const b of batchSpec) {
    const batch: Batch = {
      id: b.id,
      farmId: F,
      name: b.name,
      species: 'chicken',
      entryDate: d(b.entry),
      initialCount: 500,
      purchasePrice: rs(500 * 45),
      penId: broilerPen.id,
      status: b.closed ? 'closed' : 'active',
      closedDate: b.closed ? d(b.entry - b.days) : undefined,
      ageAtArrivalDays: 0,
      growthCurveId: COBB500_ID,
    }
    batches.push(batch)
    let alive = 500
    weigh('batch', b.id, d(b.entry), cobb[0], 20)
    for (let w = 1; w * 7 <= b.days; w++) {
      const died = Math.round(between(2, 6))
      alive -= died
      batchEvents.push({
        id: `load-be-${b.id}-w${w}`,
        farmId: F,
        batchId: b.id,
        date: d(b.entry - w * 7 + 1),
        type: 'died',
        count: died,
      })
      weigh('batch', b.id, d(b.entry - w * 7), cobb[w] * between(0.9, 1.0), 20)
    }
    if (b.closed) {
      const kg = Math.round(alive * 2.7)
      batchEvents.push({
        id: `load-be-${b.id}-sold`,
        farmId: F,
        batchId: b.id,
        date: d(b.entry - b.days),
        type: 'sold',
        count: alive,
        totalWeightKg: kg,
        price: rs(kg * 95),
      })
    }
    const vaccines: [number, string][] = [
      [7, 'ND Lasota'],
      [14, 'IBD'],
      [21, 'ND booster'],
    ]
    for (const [day, name] of vaccines)
      if (day <= b.days)
        healthLogs.push({
          id: `load-h-${b.id}-${day}`,
          farmId: F,
          date: d(b.entry - day),
          targetType: 'batch',
          targetId: b.id,
          type: 'vaccine',
          name,
          cost: rs(600),
        })
  }

  // Feed: six bought items and two rations made from the grain.
  const conc: FeedItem = { id: 'load-feed-conc', farmId: F, name: 'Goat concentrate', unit: 'kg' }
  const green: FeedItem = { id: 'load-feed-green', farmId: F, name: 'Green fodder', unit: 'bundle' }
  const corn: FeedItem = { id: 'load-feed-corn', farmId: F, name: 'Corn', unit: 'kg' }
  const millet: FeedItem = { id: 'load-feed-millet', farmId: F, name: 'Millet', unit: 'kg' }
  const starter: FeedItem = { id: 'load-feed-starter', farmId: F, name: 'Broiler starter', unit: 'kg' }
  const finisher: FeedItem = { id: 'load-feed-finisher', farmId: F, name: 'Broiler finisher', unit: 'kg' }
  const soaked: FeedItem = {
    id: 'load-feed-soaked',
    farmId: F,
    name: 'Soaked corn',
    unit: 'bucket',
    kind: 'ration',
    recipe: [
      { feedItemId: corn.id, dryKg: 10 },
      { feedItemId: millet.id, dryKg: 5 },
    ],
    yieldWetKg: 27,
    unitWetKg: 3,
  }
  const sprouted: FeedItem = {
    id: 'load-feed-sprout',
    farmId: F,
    name: 'Sprouted millet',
    unit: 'mug',
    kind: 'ration',
    recipe: [{ feedItemId: millet.id, dryKg: 8 }],
    yieldWetKg: 20,
    unitWetKg: 0.5,
  }
  const feedItems = [conc, green, corn, millet, starter, finisher, soaked, sprouted]
  const priceOf: Record<string, [number, number]> = {
    [conc.id]: [38, 40],
    [green.id]: [14, 16],
    [corn.id]: [24, 26],
    [millet.id]: [30, 32],
    [starter.id]: [46, 48],
    [finisher.id]: [44, 45],
  }
  const qtyOf: Record<string, number> = {
    [conc.id]: 300,
    [green.id]: 400,
    [corn.id]: 500,
    [millet.id]: 250,
    [starter.id]: 400,
    [finisher.id]: 600,
  }
  const feedPurchases: FeedPurchase[] = []
  for (const item of [conc, green, corn, millet, starter, finisher]) {
    for (let k = 0; k < 5; k++) {
      const [lo, hi] = priceOf[item.id]
      const qty = qtyOf[item.id]
      feedPurchases.push({
        id: `load-fp-${item.id}-${k}`,
        farmId: F,
        feedItemId: item.id,
        date: d(185 - k * 36 - Math.floor(rand() * 5)),
        qty,
        totalCost: rs(Math.round(qty * between(lo, hi))),
      })
    }
  }
  const costPerUnit = (id: string) => {
    const ps = feedPurchases.filter((p) => p.feedItemId === id)
    return ps.length ? ps.reduce((a, p) => a + p.totalCost, 0) / ps.reduce((a, p) => a + p.qty, 0) : 0
  }
  const rationPerUnit = new Map(
    feedItems.filter((f) => f.kind === 'ration').map((f) => [f.id, rationCostWith(f, costPerUnit).perUnit]),
  )
  const feedLogs: FeedLog[] = []
  const logFeed = (date: string, session: Session, item: FeedItem, qty: number, penId: string) => {
    const cost =
      item.kind === 'ration'
        ? Math.round(qty * (rationPerUnit.get(item.id) ?? 0))
        : Math.round(qty * costPerUnit(item.id))
    feedLogs.push({
      id: `load-fl-${penId}-${date}-${session}`,
      farmId: F,
      date,
      session,
      feedItemId: item.id,
      qty,
      costAtLog: cost,
      targetType: 'pen',
      targetId: penId,
    })
  }
  // Goat sheds, six months: a ration or concentrate every morning, green fodder every evening (this evening not yet).
  for (let n = 180; n >= 0; n--) {
    for (let p = 0; p < 5; p++) {
      const morning = p < 2 ? ([soaked, 6] as const) : p < 4 ? ([conc, 8] as const) : ([sprouted, 20] as const)
      logFeed(d(n), 'morning', morning[0], morning[1], goatPens[p].id)
      if (n > 0) logFeed(d(n), 'evening', green, 10, goatPens[p].id)
    }
  }
  // Broiler house, three times a day while a lot is in (not on the day it is sold): starter to day 21, finisher after; the ration grows with age.
  for (const b of batchSpec) {
    for (let age = 0; age < b.days + (b.closed ? 0 : 1); age++) {
      const n = b.entry - age
      const alive = 500 - 4 * Math.floor(age / 7)
      const perSession = round1((alive * (0.02 + 0.0045 * age)) / 3)
      const item = age <= 21 ? starter : finisher
      for (const session of ['morning', 'noon', 'evening'] as Session[]) {
        if (n === 0 && session === 'evening') continue
        logFeed(d(n), session, item, perSession, broilerPen.id)
      }
    }
  }

  // Health: one pen-wide item a month per goat shed, matching the default schedule names.
  const monthly: [HealthLog['type'], string][] = [
    ['deworm', 'Deworming'],
    ['vaccine', 'PPR'],
    ['vaccine', 'Enterotoxaemia'],
    ['deworm', 'Deworming'],
    ['treatment', 'Hoof trim'],
    ['deworm', 'Deworming'],
  ]
  for (let m = 0; m < 6; m++) {
    const [type, name] = monthly[m]
    for (let p = 0; p < 5; p++) {
      healthLogs.push({
        id: `load-h-pen${p + 1}-m${m}`,
        farmId: F,
        date: d(15 + 30 * m),
        targetType: 'pen',
        targetId: goatPens[p].id,
        type,
        name,
        cost: rs(Math.round(between(150, 400))),
      })
    }
  }

  // Crops (item 15): groundnut and paddy harvested and sold, maize still growing. Each season
  // is a batch, each application a feed log on the plot, each harvest an output log on the lot.
  const expenses: Expense[] = []
  const cropTypes: CropType[] = [
    {
      id: 'load-crop-groundnut',
      farmId: F,
      name: 'Groundnut',
      nameTa: 'நிலக்கடலை',
      shape: 'season',
      unit: 'kg',
      schedules: [
        { id: 'load-cs-gn-top', kind: 'apply', category: 'fertilizer', name: 'Top dressing', firstDueDays: 25 },
        { id: 'load-cs-gn-harvest', kind: 'harvest', name: 'Harvest', firstDueDays: 105 },
      ],
    },
    {
      id: 'load-crop-paddy',
      farmId: F,
      name: 'Paddy',
      nameTa: 'நெல்',
      shape: 'season',
      unit: 'bag',
      schedules: [
        {
          id: 'load-cs-pd-top',
          kind: 'apply',
          category: 'fertilizer',
          name: 'Top dressing',
          firstDueDays: 25,
          repeatDays: 25,
        },
        { id: 'load-cs-pd-harvest', kind: 'harvest', name: 'Harvest', firstDueDays: 115 },
      ],
    },
    {
      id: 'load-crop-maize',
      farmId: F,
      name: 'Maize',
      nameTa: 'மக்காச்சோளம்',
      shape: 'season',
      unit: 'kg',
      schedules: [{ id: 'load-cs-mz-harvest', kind: 'harvest', name: 'Harvest', firstDueDays: 100 }],
    },
  ]
  cropTypes.push({
    id: 'load-crop-coconut',
    farmId: F,
    name: 'Coconut',
    nameTa: 'தென்னை',
    shape: 'standing',
    unit: 'nos',
    grades: [
      { id: 'load-grade-nut', name: 'Nuts', nameTa: 'தேங்காய்', unit: 'nos' },
      { id: 'load-grade-copra', name: 'Copra', nameTa: 'கொப்பரை', unit: 'kg' },
    ],
    schedules: [{ id: 'load-cs-cn-pick', kind: 'harvest', name: 'Pick nuts', firstDueDays: 45, repeatDays: 45 }],
  })
  const urea: FeedItem = { id: 'load-in-urea', farmId: F, name: 'Urea', unit: 'kg', category: 'fertilizer' }
  const dap: FeedItem = { id: 'load-in-dap', farmId: F, name: 'DAP', unit: 'bag', category: 'fertilizer' }
  feedItems.push(urea, dap)
  feedPurchases.push(
    { id: 'load-fp-urea', farmId: F, feedItemId: urea.id, date: d(300), qty: 400, totalCost: rs(400 * 26) },
    { id: 'load-fp-dap', farmId: F, feedItemId: dap.id, date: d(300), qty: 20, totalCost: rs(20 * 1350) },
  )

  const seasonSpec: {
    id: string
    name: string
    type: string
    plot: Pen
    planted: number
    days: number
    acres: number
    seed: number
    harvest?: { qty: number; price: number }
  }[] = [
    {
      id: 'load-lot-groundnut',
      name: 'Groundnut 2026',
      type: 'load-crop-groundnut',
      plot: plots[0],
      planted: 300,
      days: 105,
      acres: 2,
      seed: 3500,
      harvest: { qty: 800, price: 60 },
    },
    {
      id: 'load-lot-paddy',
      name: 'Paddy kuruvai',
      type: 'load-crop-paddy',
      plot: plots[1],
      planted: 170,
      days: 115,
      acres: 0.75,
      seed: 2800,
      harvest: { qty: 26, price: 1450 },
    },
    {
      id: 'load-lot-maize',
      name: 'Maize 2026',
      type: 'load-crop-maize',
      plot: plots[0],
      planted: 40,
      days: 100,
      acres: 2,
      seed: 2200,
    },
  ]
  const outputLogs: OutputLog[] = []
  for (const c of seasonSpec) {
    const done = !!c.harvest
    batches.push({
      id: c.id,
      farmId: F,
      name: c.name,
      species: 'crop',
      kind: 'crop',
      cropTypeId: c.type,
      entryDate: d(c.planted),
      initialCount: 1,
      purchasePrice: rs(c.seed),
      penId: c.plot.id,
      areaPlanted: c.acres,
      areaUnit: 'acre',
      status: done ? 'closed' : 'active',
      closedDate: done ? d(c.planted - c.days) : undefined,
    })
    // Two dressings a season, spread over the whole plot, so the split by area is exercised.
    for (const [k, day] of [25, 55].entries()) {
      // Only what has already happened: a season still growing has not had its later dressing,
      // and a log dated in the future would belong to nobody (src/calc/headcount.ts countOn).
      if (day > c.days || day > c.planted) continue
      const qty = 50
      feedLogs.push({
        id: `load-fl-${c.id}-${k}`,
        farmId: F,
        date: d(c.planted - day),
        session: 'morning',
        feedItemId: urea.id,
        qty,
        costAtLog: Math.round(qty * costPerUnit(urea.id)),
        targetType: 'pen',
        targetId: c.plot.id,
      })
    }
    expenses.push({
      id: `load-e-${c.id}-plough`,
      farmId: F,
      targetType: 'batch',
      targetId: c.id,
      category: 'labour',
      amount: rs(Math.round(c.acres * 2000)),
      periodStart: d(c.planted),
      periodEnd: d(c.planted),
      notes: 'Ploughing',
    })
    if (c.harvest)
      outputLogs.push({
        id: `load-h-${c.id}`,
        farmId: F,
        date: d(c.planted - c.days),
        targetType: 'batch',
        targetId: c.id,
        type: 'harvest',
        qty: c.harvest.qty,
        unit: cropTypes.find((x) => x.id === c.type)!.unit,
        pricePerUnit: rs(c.harvest.price),
        disposition: 'sold',
      })
  }

  // A coconut grove (item 16): planted eight years ago, bearing for two, picked every 45 days.
  // Four palms are tagged, one of them a poor bearer, so the ranking has something to rank.
  const grovePlot = plots[1]
  batches.push({
    id: 'load-grove',
    farmId: F,
    name: 'Thennai thottam',
    species: 'crop',
    kind: 'grove',
    cropTypeId: 'load-crop-coconut',
    entryDate: d(8 * 365),
    bearingFrom: d(2 * 365),
    initialCount: 60,
    purchasePrice: rs(45000),
    penId: grovePlot.id,
    status: 'active',
  })
  // Eight rounds over the year, 45 days apart, around 1,800 nuts each.
  for (let k = 0; k < 8; k++) {
    outputLogs.push({
      id: `load-round-${k}`,
      farmId: F,
      date: d(20 + k * 45),
      targetType: 'batch',
      targetId: 'load-grove',
      type: 'harvest',
      qty: Math.round(between(1650, 1950)),
      unit: 'nos',
      grade: 'load-grade-nut',
      pricePerUnit: rs(12),
      disposition: 'sold',
    })
  }
  // One copra sale, weighed rather than counted, so the two are never added together.
  outputLogs.push({
    id: 'load-round-copra',
    farmId: F,
    date: d(60),
    targetType: 'batch',
    targetId: 'load-grove',
    type: 'harvest',
    qty: 120,
    unit: 'kg',
    grade: 'load-grade-copra',
    pricePerUnit: rs(130),
    disposition: 'sold',
  })
  const palmYield = [118, 96, 88, 34]
  palmYield.forEach((nuts, k) => {
    const id = `load-palm-${k + 1}`
    animals.push({
      id,
      farmId: F,
      tagNo: `P-0${k + 1}`,
      species: 'tree',
      kind: 'tree',
      cropTypeId: 'load-crop-coconut',
      breed: 'Chowghat Orange Dwarf',
      sex: 'female',
      entryDate: d(8 * 365),
      bearingFrom: d(2 * 365),
      entryType: 'purchased',
      purchasePrice: 0,
      penId: grovePlot.id,
      status: 'active',
    })
    outputLogs.push({
      id: `load-round-${id}`,
      farmId: F,
      date: d(20),
      targetType: 'animal',
      targetId: id,
      type: 'harvest',
      qty: nuts,
      unit: 'nos',
      grade: 'load-grade-nut',
      pricePerUnit: rs(12),
      disposition: 'sold',
    })
  })
  expenses.push({
    id: 'load-e-climbing',
    farmId: F,
    targetType: 'batch',
    targetId: 'load-grove',
    category: 'labour',
    amount: rs(9000),
    periodStart: d(360),
    periodEnd: d(20),
    notes: 'Climbing',
  })

  // Fodder and the loop (item 17): two acres of CO-4 on the north field, planted a year ago,
  // cut every 45 days and every cutting fed back. Its cuttings go into a kg feed item that shed
  // A eats every week; those logs carry no costAtLog, because the owner's summary prices them
  // from what the lot cost (calc/fodder.ts), which is the whole point of the item.
  const co4Feed: FeedItem = { id: 'load-feed-co4', farmId: F, name: 'CO-4 grass', unit: 'kg', category: 'feed' }
  feedItems.push(co4Feed)
  cropTypes.push({
    id: 'load-crop-co4',
    farmId: F,
    name: 'CO-4 grass',
    nameTa: 'CO-4 புல்',
    shape: 'fodder',
    unit: 'kg',
    feedItemId: co4Feed.id,
    schedules: [{ id: 'load-cs-co4-cut', kind: 'harvest', name: 'Cut', firstDueDays: 75, repeatDays: 45 }],
  })
  batches.push({
    id: 'load-lot-co4',
    farmId: F,
    name: 'CO-4 north',
    species: 'crop',
    kind: 'crop',
    cropTypeId: 'load-crop-co4',
    entryDate: d(365),
    initialCount: 1,
    purchasePrice: rs(4000),
    penId: plots[0].id,
    areaPlanted: 2,
    areaUnit: 'acre',
    status: 'active',
  })
  for (const [category, amount, notes] of [
    ['water', 6000, 'Irrigation'],
    ['labour', 8000, 'Cutting'],
  ] as const)
    expenses.push({
      id: `load-e-co4-${category}`,
      farmId: F,
      targetType: 'batch',
      targetId: 'load-lot-co4',
      category,
      amount: rs(amount),
      periodStart: d(365),
      periodEnd: d(1),
      notes,
    })
  // Seven cuttings of around 850 kg, 45 days apart from day 75, every one fed back.
  for (let k = 0; k < 7; k++) {
    outputLogs.push({
      id: `load-cut-${k}`,
      farmId: F,
      date: d(365 - 75 - k * 45),
      targetType: 'batch',
      targetId: 'load-lot-co4',
      type: 'harvest',
      qty: Math.round(between(750, 950)),
      unit: 'kg',
      disposition: 'fed_back',
    })
  }
  // Shed A gets 60 kg of it every week for the last six months, logged as a worker would.
  for (let w = 0; w < 26; w++) {
    const date = d(2 + w * 7)
    feedLogs.push({
      id: `load-fl-co4-${date}`,
      farmId: F,
      date,
      session: 'noon',
      feedItemId: co4Feed.id,
      qty: 60,
      targetType: 'pen',
      targetId: goatPens[0].id,
    })
  }

  // Four farm-wide bills a month for six months, ten shed repairs, six medicines for single goats.
  const bills: [Expense['category'], number][] = [
    ['labour', 9000],
    ['electricity', 1200],
    ['water', 600],
    ['rent', 4000],
  ]
  for (let m = 0; m < 6; m++) {
    const end = d(1 + 30 * m),
      start = d(30 + 30 * m)
    for (const [category, amount] of bills)
      expenses.push({
        id: `load-e-${category}-m${m}`,
        farmId: F,
        targetType: 'farm',
        category,
        amount: rs(amount),
        periodStart: start,
        periodEnd: end,
      })
  }
  for (let k = 0; k < 10; k++) {
    const p = k % 5
    expenses.push({
      id: `load-e-repair-${k}`,
      farmId: F,
      targetType: 'pen',
      targetId: goatPens[p].id,
      category: 'other',
      amount: rs(Math.round(between(500, 2500))),
      periodStart: d(170 - k * 15),
      periodEnd: d(170 - k * 15),
      notes: 'Shed repair',
    })
  }
  for (let k = 0; k < 6; k++) {
    const g = goatSpec[10 + k * 11]
    expenses.push({
      id: `load-e-med-${k}`,
      farmId: F,
      targetType: 'animal',
      targetId: g.id,
      category: 'other',
      amount: rs(Math.round(between(200, 600))),
      periodStart: d(20 + k * 25),
      periodEnd: d(20 + k * 25),
      notes: 'Medicine',
    })
  }

  // Products (item 22). Six does' milk is kept for them every morning of the last six months, so a
  // recent litre has a cost; the harvest is the groundnut's and the laddu draws millet from stock.
  for (const a of animals.filter((x) => x.status === 'active' && x.sex === 'female' && x.kind !== 'tree').slice(0, 6))
    for (let n = 180; n >= 1; n--)
      outputLogs.push({
        id: `load-milk-${a.id}-${n}`,
        farmId: F,
        date: d(n),
        session: 'morning',
        targetType: 'animal',
        targetId: a.id,
        type: 'milk',
        qty: 1,
        unit: 'litre',
        disposition: 'stored',
      })
  const made = loadProducts(F, today, 'load', { cropTypeId: 'load-crop-groundnut', feedItemId: millet.id })

  return {
    farms: [farm],
    pens,
    animals,
    batches,
    batchEvents,
    feedItems,
    feedPurchases,
    feedLogs,
    weightLogs,
    outputLogs,
    healthLogs,
    expenses,
    breedings: [],
    penMoves,
    cropTypes,
    products: made.products,
    productLogs: made.productLogs,
  }
}

/** Replaces everything on this phone with the load-test farm. */
export async function seedLoadFarm(today: string = todayISO()): Promise<void> {
  const data = buildLoadFarm(today)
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
