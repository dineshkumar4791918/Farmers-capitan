// Shared helpers for the browser tests (backlog item 11). The flows and selectors are ported from
// the ad-hoc Playwright scripts that verified items 3 and 6–10; the app's labels and class names are
// the source of truth, so a renamed label breaks the test that relies on it, as it should.

import { test as base, expect, type Locator, type Page } from '@playwright/test'

export { expect }

export const DB_NAME = 'farmers-captain'

export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'

/** The messages React and the boundary log while the deliberate `?crash=1` error is caught. */
export const CRASH_CONSOLE_ALLOW =
  /Crash test|above error|error occurred|ErrorBoundary|componentDidCatch|React will try to recreate|error during concurrent rendering but React was able to recover/i

// ---- dates (local, like src/calc/dates.ts todayISO) ----

export function toISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
export function today(): string {
  return toISO(new Date())
}
export function daysAgo(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return toISO(d)
}
/** dd/mm/yy, as src/lib/format.ts dateShort renders it. */
export function dateShort(iso: string): string {
  const [y, m, d] = iso.split('-')
  return `${d}/${m}/${y.slice(2)}`
}

// ---- form helpers: the app wraps every control in <label class="field"><span>Label</span>…</label> ----

type Root = Page | Locator

export function field(root: Root, label: string | RegExp): Locator {
  return root.locator('label.field', { hasText: label }).first().locator('input,select,textarea').first()
}
export async function fill(root: Root, label: string | RegExp, value: string): Promise<void> {
  await field(root, label).fill(value)
}
/**
 * Picks an option: from the `<select>` of the field, or, where the redesign draws the question as
 * tiles or segments (ChoiceField in src/components/ui.tsx), by tapping the radio with that value
 * or that label.
 */
export async function select(root: Root, label: string | RegExp, value: string | { label: string }): Promise<void> {
  const f = root.locator('.field', { hasText: label }).first()
  await f.waitFor() // a form page loads lazily; count() below does not wait on its own
  if (await f.locator('select').count()) {
    await f.locator('select').selectOption(value)
    return
  }
  const choice =
    typeof value === 'string'
      ? f.locator(`input[type=radio][value="${value}"]`)
      : f.locator('label', { hasText: value.label }).first()
  await choice.click({ force: true })
}
export const sheet = (page: Page): Locator => page.locator('.sheet')
export const saveButton = (root: Root): Locator => root.getByRole('button', { name: 'Save', exact: true })

/**
 * The page text with whitespace collapsed, for regex checks across elements. Waits for a heading
 * first: the app renders nothing until the snapshot has loaded from IndexedDB after a navigation.
 */
export async function bodyText(page: Page): Promise<string> {
  await expect(page.locator('#root h1, #root h2').first()).toBeVisible()
  return (await page.locator('#root').innerText()).replace(/\s+/g, ' ')
}

export async function noHorizontalOverflow(page: Page, width = 360): Promise<void> {
  const w = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth))
  expect(w, 'page must not scroll sideways').toBeLessThanOrEqual(width)
}

// ---- farm setup ----

/**
 * The four-screen guide (src/components/Walkthrough.tsx) opens as soon as Home renders after
 * setup. Wait up to 2 s for it, dismiss it (Skip in any language, else Escape) and loop until gone.
 */
export async function dismissWalkthrough(page: Page): Promise<void> {
  const walk = page.locator('.walk')
  for (let i = 0; i < 5; i++) {
    const shown = await walk.waitFor({ state: 'visible', timeout: 2000 }).then(
      () => true,
      () => false,
    )
    if (!shown) break
    const named = walk.getByRole('button', { name: /^(Skip|Close|Done|தவிர்)$/ })
    if (await named.count())
      await named
        .first()
        .click()
        .catch(() => {})
    else if (await walk.locator('.walk-top button').count())
      await walk
        .locator('.walk-top button')
        .first()
        .click()
        .catch(() => {})
    else await page.keyboard.press('Escape')
    await walk.waitFor({ state: 'hidden', timeout: 2000 }).catch(() => {})
  }
  await expect(walk).toHaveCount(0)
}

/**
 * The first-run language dialog (src/components/LanguageChoice.tsx) owns the screen on a phone
 * that has never chosen a language, which every Playwright context is. Taps the option and
 * waits for the dialog to go; a no-op once a language is stored, so it is safe to call twice.
 */
export async function chooseLanguage(page: Page, lang: 'en' | 'ta' = 'en'): Promise<void> {
  const dialog = page.locator('.lang-choice')
  const shown = await dialog.waitFor({ state: 'visible', timeout: 5000 }).then(
    () => true,
    () => false,
  )
  if (!shown) return
  await dialog.getByRole('button', { name: lang === 'ta' ? 'தமிழ்' : 'English', exact: true }).click()
  await expect(dialog).toHaveCount(0)
}

/**
 * The welcome screen (item 13) is the first thing a phone without a farm shows, and it asks for
 * nothing: the name, one line and two buttons. "Start my farm" opens the second step, which is
 * where the farm name lives. Taps it and leaves the page on that step.
 */
export async function startMyFarm(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Farmers Captain' })).toBeVisible()
  await page.getByRole('button', { name: /^(Start my farm|என் பண்ணையைத் தொடங்கு)$/ }).click()
}

/**
 * Creates a farm through the two-step welcome and lands on Home with the walkthrough dismissed.
 * `keeps` is the third question of the setup form (item 15): animals, crops, or both.
 */
export async function setupFarm(
  page: Page,
  name = 'Hill farm',
  opts: { keeps?: 'animals' | 'crops' | 'both'; lang?: 'en' | 'ta'; makesProducts?: boolean } = {},
): Promise<void> {
  await page.goto('/')
  await chooseLanguage(page, opts.lang ?? 'en') // first run asks for a language before the welcome
  await startMyFarm(page) // the welcome asks for nothing; the form is a tap away
  await expect(page.getByRole('heading', { name: /Set up your farm|உங்கள் பண்ணையை/ })).toBeVisible()
  await page.getByLabel(/Farm name|பண்ணை பெயர்/).fill(name)
  if (opts.keeps && opts.keeps !== 'animals') await select(page, /What do you keep|என்ன வளர்க்/, opts.keeps)
  if (opts.makesProducts) await page.getByLabel(/This farm makes products|பண்ணை பொருட்கள் தயாரிக்கிறது/).check()
  await page.getByRole('button', { name: /^(Start|தொடங்கு)$/, exact: true }).click()
  await expect(page.locator('h1', { hasText: name })).toBeVisible()
  await dismissWalkthrough(page)
}

// ---- crops (item 15) ----

/** Adds a plot on the Pens screen: a name and, optionally, its area in acres. Works in either language. */
export async function addPlot(page: Page, name: string, acres?: string): Promise<void> {
  if (!page.url().endsWith('/more/pens')) await page.goto('/more/pens')
  await page.getByRole('button', { name: /^(Add (plot|pen)|(நிலம்|கொட்டகை) சேர்)$/ }).click()
  await fill(sheet(page), /Plot name|Pen name|நிலத்தின் பெயர்|கொட்டகை பெயர்/, name)
  const kind = sheet(page).locator('.field', { hasText: /Kind|வகை/ })
  if (await kind.count()) await select(sheet(page), /Kind|வகை/, 'plot')
  if (acres) await fill(sheet(page), /^(Area|பரப்பு)$/, acres)
  await sheet(page)
    .getByRole('button', { name: /^(Save|சேமி)$/, exact: true })
    .click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('.list li', { hasText: name })).toBeVisible()
}

export interface CropOpts {
  crop: string
  planted?: string
  area?: string
  plants?: string
  cost?: string
  plot?: string
}

/** Plants a crop and returns its page path (/crops/<id>). */
export async function addCrop(page: Page, name: string, opts: CropOpts): Promise<string> {
  await page.goto('/crops/new')
  await page.getByLabel('Name', { exact: true }).fill(name)
  await select(page, 'Crop', { label: opts.crop })
  if (opts.planted) await fill(page, 'Planted on', opts.planted)
  if (opts.area) await fill(page, 'Area planted', opts.area)
  if (opts.plants) await fill(page, 'Number of plants', opts.plants)
  if (opts.cost) await fill(page, /Seed and planting cost/, opts.cost)
  if (opts.plot) await select(page, 'Plot', { label: opts.plot })
  await saveButton(page).click()
  await page.waitForURL(/\/crops\/(?!new)[^/]+$/)
  await expect(page.locator('h1', { hasText: name })).toBeVisible()
  return new URL(page.url()).pathname
}

/** On a crop's page: opens Log harvest, fills the sheet and saves it. */
export async function logHarvest(
  page: Page,
  qty: string,
  opts: { disposition?: 'stored' | 'sold' | 'home'; price?: string; date?: string } = {},
): Promise<void> {
  await page.getByRole('button', { name: 'Log harvest' }).click()
  const sh = sheet(page)
  if (opts.date) await fill(sh, 'Date', opts.date)
  await fill(sh, /Harvested \(/, qty)
  if (opts.disposition) await select(sh, 'What happened to it', opts.disposition)
  if (opts.price) await fill(sh, /Price per unit/, opts.price)
  await saveButton(sh).click()
  await expect(sh).toHaveCount(0)
}

/** Adds a crop input (a feed item with a category) on the Feed screen. */
export async function addInput(page: Page, name: string, category: string, unit = 'kg'): Promise<void> {
  await page.goto('/feed')
  await page.getByRole('button', { name: /^Add (input|feed item)$/ }).click()
  await page.waitForURL(/\/feed\/item\/new$/)
  await fill(page, /Input name|Feed name/, name)
  await select(page, 'Unit', unit)
  await select(page, 'Category', category)
  await saveButton(page).click()
  await page.waitForURL(/\/feed$/)
  await expect(page.locator('.card', { hasText: name })).toBeVisible()
}

// ---- products (item 22). Every label is matched in English and Tamil. ----

export interface ProductOpts {
  name: string
  unit?: 'kg' | 'litre' | 'count'
  /** What it is made from; milk when not said. */
  from?: 'milk' | 'eggs' | 'harvest' | 'manure' | 'other' | 'product'
  /** `from: 'product'` only: that product's name. */
  whichProduct?: string
  salePrice?: string
  rawPrice?: string
}

/** Adds a product through its form and returns to the Products list. */
export async function addProduct(page: Page, p: ProductOpts): Promise<void> {
  await page.goto('/products/new')
  await fill(page, /^(Name|பெயர்)$/, p.name)
  if (p.unit) await select(page, /^(Unit|அலகு)/, p.unit)
  if (p.from) await select(page, /Made from|எதிலிருந்து/, p.from)
  if (p.whichProduct) await select(page, /Which product|எந்தப் பொருள்/, { label: p.whichProduct })
  if (p.salePrice) await fill(page, /Sale price per|விற்பனை விலை/, p.salePrice)
  if (p.rawPrice) await fill(page, /Raw material price|மூலப்பொருள் விலை/, p.rawPrice)
  await page.getByRole('button', { name: /^(Save|சேமி)$/ }).click()
  await page.waitForURL(/\/products$/)
  await expect(page.locator('.list li', { hasText: p.name })).toBeVisible()
}

/** Goes to the Products list and opens the product's page. */
export async function openProduct(page: Page, name: string): Promise<void> {
  await page.goto('/products')
  await page.locator('.list li', { hasText: name }).getByRole('button').click()
  await expect(page.locator('h1', { hasText: name })).toBeVisible()
}

/** One thing that went into a batch: `own` is the farm's raw material, named by what it is. */
export interface BatchRow {
  kind: 'own' | 'bought' | 'stock' | 'cost' | 'product'
  qty?: string
  amount?: string
  /** `cost`: what the money was for. */
  label?: string
  /** `stock`: the feed item's name. `product`: the product's name. */
  item?: string
}

const ROW_NAMES: Record<BatchRow['kind'], string> = {
  own: 'Milk|Eggs|Manure|பால்|முட்டை|எரு',
  bought: 'Bought|வாங்கியது',
  stock: 'Feed stock|தீவன இருப்பு',
  cost: 'Other cost|பிற செலவு',
  product: 'Product|பொருள்',
}

/**
 * On the Make a batch form: adds each row in order and fills in what came out. Nothing is saved, so
 * the caller can read the result card first.
 */
export async function makeBatch(page: Page, rows: BatchRow[], made: string): Promise<void> {
  const form = page.locator('.form-page')
  await expect(form.getByRole('heading', { name: /^(Went in|உள்ளே சென்றவை)$/ })).toBeVisible()
  for (const r of rows) {
    await form.getByRole('button', { name: new RegExp(`^(Add|சேர்): (${ROW_NAMES[r.kind]})$`) }).click()
    const row = form.getByRole('group', { name: new RegExp(`^(${ROW_NAMES[r.kind]})$`) }).last()
    if (r.item)
      await select(row, r.kind === 'stock' ? /^(Item|பொருள்)/ : /Which product|எந்தப் பொருள்/, { label: r.item })
    if (r.qty) await fill(row, /^(Quantity|அளவு) \(/, r.qty)
    if (r.label) await fill(row, /What for|எதற்காக/, r.label)
    if (r.amount) await fill(row, /Amount paid|கொடுத்த தொகை/, r.amount)
  }
  await fill(form, /Quantity made|தயாரித்த அளவு/, made)
}

/** The Make a batch form's Save, back to wherever the form was opened from. */
export async function saveForm(page: Page): Promise<void> {
  await page.getByRole('button', { name: /^(Save|சேமி)$/ }).click()
  await expect(page.locator('.form-page')).toHaveCount(0)
}

/** On a product's page: takes a quantity out as sold, at the price the sheet offers. */
export async function sellProduct(page: Page, qty: string): Promise<void> {
  await page.getByRole('button', { name: /^(Take out|வெளியே எடு)$/ }).click()
  const sh = sheet(page)
  await fill(sh, /^(Quantity|அளவு) \(/, qty)
  await sh.getByRole('button', { name: /^(Save|சேமி)$/ }).click()
  await expect(sh).toHaveCount(0)
}

/** A tile by its label. */
export const tile = (root: Root, label: string | RegExp): Locator => root.locator('.tile', { hasText: label })

// ---- data entry ----

export async function addPen(page: Page, name: string): Promise<void> {
  if (!page.url().endsWith('/more/pens')) await page.goto('/more/pens')
  await page.getByRole('button', { name: 'Add pen' }).click()
  await fill(sheet(page), 'Pen name', name)
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.locator('.list li', { hasText: name })).toBeVisible()
}

export async function addFeedItem(page: Page, name: string, unit: 'kg' | 'bundle' | 'litre' = 'kg'): Promise<void> {
  if (!page.url().endsWith('/feed')) await page.goto('/feed')
  await page.getByRole('button', { name: 'Add feed item' }).click()
  await page.waitForURL(/\/feed\/item\/new$/)
  await fill(page, 'Feed name', name)
  await select(page, 'Unit', unit)
  await saveButton(page).click()
  await page.waitForURL(/\/feed$/)
  await expect(page.locator('.card', { hasText: name })).toBeVisible()
}

/** Records a purchase for a feed item on the Feed screen: quantity in the item's unit, total paid in rupees. */
export async function addPurchase(page: Page, item: string, qty: string, totalPaid: string): Promise<void> {
  if (!page.url().endsWith('/feed')) await page.goto('/feed')
  await page.locator('.card', { hasText: item }).getByRole('button', { name: 'Buy', exact: true }).click()
  await fill(sheet(page), 'Quantity bought', qty)
  await fill(sheet(page), 'Total paid', totalPaid)
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
}

export interface RationSpec {
  name: string
  /** Wet kg of one trough unit (a bucket by default). */
  unitWetKg: string
  /** Dry ingredients of one batch: [feed item name, dry kg]. */
  ingredients: [string, string][]
  /** Wet kg one batch yields. */
  yieldWetKg: string
}

/** Builds a ration on the Feed screen (item 9) and returns the sheet's computed lines before saving. */
export async function addRation(page: Page, r: RationSpec): Promise<string> {
  if (!page.url().endsWith('/feed')) await page.goto('/feed')
  await page.getByRole('button', { name: 'Add ration' }).click()
  await page.waitForURL(/\/feed\/ration\/new$/)
  const sh = page.locator('.form-page')
  await sh.getByLabel('Ration name').fill(r.name)
  await sh.getByLabel(/Wet kg per bucket/).fill(r.unitWetKg)
  const rows = sh.locator('.ration-row')
  for (let i = 0; i < r.ingredients.length; i++) {
    if (i > 0) await sh.getByRole('button', { name: /Add ingredient/ }).click()
    const [name, dry] = r.ingredients[i]
    await rows.nth(i).getByLabel('Ingredient').selectOption({ label: name })
    await rows.nth(i).getByLabel('Dry kg').fill(dry)
  }
  await sh.getByLabel(/Wet kg one batch yields/).fill(r.yieldWetKg)
  const computed = (await sh.locator('.muted.small').innerText()).replace(/\s+/g, ' ')
  await saveButton(sh).click()
  await page.waitForURL(/\/feed$/)
  await expect(page.locator('.card', { hasText: r.name })).toBeVisible()
  return computed
}

export interface GoatOpts {
  entryDate?: string
  dob?: string
  entryType?: 'purchased' | 'born' | 'transferred'
  purchasePrice?: string
  pen?: string
}

/** Adds a goat through the animal form and returns its detail path (/animals/<id>). */
export async function addGoat(page: Page, tag: string, opts: GoatOpts = {}): Promise<string> {
  await page.goto('/animals/new')
  await fill(page, 'Tag no.', tag)
  if (opts.dob) await fill(page, 'Date of birth', opts.dob)
  if (opts.entryType) await select(page, 'How it came', opts.entryType)
  if (opts.entryDate) await fill(page, 'Entry date', opts.entryDate)
  if (opts.purchasePrice && opts.entryType !== 'born') await fill(page, 'Purchase price', opts.purchasePrice)
  if (opts.pen) await select(page, 'Pen', { label: opts.pen })
  await saveButton(page).click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
  await expect(page.locator('h1', { hasText: tag })).toBeVisible()
  return new URL(page.url()).pathname
}

export interface BatchOpts {
  entryDate?: string
  count: string
  totalPrice?: string
  pen?: string
}

/** Adds a chicken batch and returns its detail path (/batches/<id>). */
export async function addBatch(page: Page, name: string, opts: BatchOpts): Promise<string> {
  await page.goto('/batches/new')
  await page.getByLabel('Name', { exact: true }).fill(name)
  if (opts.entryDate) await fill(page, 'Entry date', opts.entryDate)
  await fill(page, 'Number of birds', opts.count)
  if (opts.totalPrice) await fill(page, 'Total price', opts.totalPrice)
  if (opts.pen) await select(page, 'Pen', { label: opts.pen })
  await saveButton(page).click()
  await page.waitForURL(/\/batches\/(?!new)[^/]+$/)
  await expect(page.locator('h1', { hasText: name })).toBeVisible()
  return new URL(page.url()).pathname
}

export interface FeedLogOpts {
  session?: 'morning' | 'noon' | 'evening'
  date?: string
  item?: string
}

/** Opens the Log screen, picks the target and saves a feed entry. Resolves once the form has closed. */
export async function logFeed(page: Page, target: string, qty: string, opts: FeedLogOpts = {}): Promise<void> {
  await page.goto('/log')
  await page.locator('.list li', { hasText: target }).first().click()
  if (opts.item) await select(page, 'Feed', { label: opts.item })
  await fill(page, 'Quantity', qty)
  if (opts.session) await select(page, 'Session', opts.session)
  if (opts.date) await fill(page, 'Date', opts.date)
  await saveButton(page).click()
  await feedFormClosed(page)
}

/** The feed form has closed (its Save landed) and the target list is back. */
export async function feedFormClosed(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()
}

/** On an animal or batch page: opens Log weight, fills the sheet and saves it. */
export async function logWeight(page: Page, kg: string, opts: { date?: string; sample?: string } = {}): Promise<void> {
  await page.getByRole('button', { name: 'Log weight' }).click()
  const sh = sheet(page)
  if (opts.date) await fill(sh, 'Date', opts.date)
  await fill(sh, /Weight \(kg\)|Average weight/, kg)
  if (opts.sample) await fill(sh, 'Birds weighed', opts.sample)
  await saveButton(sh).click()
  await expect(sh).toHaveCount(0)
}

/** Opens the Batches segment of the Animals screen and taps the batch. */
export async function openBatch(page: Page, name: string): Promise<void> {
  await page.goto('/animals')
  await page.getByRole('tab', { name: 'Batches' }).click()
  await page.locator('.list li', { hasText: name }).click()
  await expect(page.locator('h1', { hasText: name })).toBeVisible()
}

/** Settings: picks the farm language and saves. */
export async function setLanguage(page: Page, lang: 'en' | 'ta'): Promise<void> {
  await page.goto('/more/settings')
  await select(page, /Language|மொழி/, lang) // two segments, English and தமிழ், in either language
  await page.locator('button.primary').first().click()
  await expect(page.locator('.toast')).toBeVisible()
}

// ---- IndexedDB access, the way the ad-hoc scripts did it ----

/**
 * Links the farm on this phone as a worker (item 4): writes the syncState row the engine would
 * write after "Open on this phone", then reloads so the role store reads it. No server involved.
 */
export async function asWorker(page: Page): Promise<void> {
  await page.evaluate(async (dbName) => {
    await new Promise<void>((res, rej) => {
      const r = indexedDB.open(dbName)
      r.onerror = () => rej(r.error)
      r.onsuccess = () => {
        const db = r.result
        const tx = db.transaction(['farms', 'syncState'], 'readwrite')
        const get = tx.objectStore('farms').getAll()
        get.onsuccess = () => {
          const id = get.result[0].id
          const now = new Date().toISOString() // everything written so far counts as pushed
          tx.objectStore('syncState').put({
            farmId: id,
            role: 'worker',
            userId: 'u-worker',
            lastPulledAt: now,
            lastPushedAt: now,
            dirty: false,
          })
        }
        tx.onerror = () => rej(tx.error)
        tx.oncomplete = () => {
          db.close()
          res()
        }
      }
    })
  }, DB_NAME)
  await page.reload()
  await expect(page.locator('#root h1').first()).toBeVisible()
}

/** Reads the (single) farm row straight from IndexedDB. */
export async function readFarm(page: Page): Promise<Record<string, unknown>> {
  return page.evaluate(
    async (dbName) =>
      new Promise<Record<string, unknown>>((res, rej) => {
        const r = indexedDB.open(dbName)
        r.onerror = () => rej(r.error)
        r.onsuccess = () => {
          const db = r.result
          const g = db.transaction('farms').objectStore('farms').getAll()
          g.onsuccess = () => {
            db.close()
            res(g.result[0])
          }
          g.onerror = () => rej(g.error)
        }
      }),
    DB_NAME,
  )
}

/** Sets one nested value on the (single) farm row in IndexedDB, e.g. ['marketRates', 'goat', 'enteredOn']. */
export async function setFarmValue(page: Page, path: string[], value: unknown): Promise<void> {
  await page.evaluate(
    async ({ dbName, path, value }) => {
      await new Promise<void>((res, rej) => {
        const r = indexedDB.open(dbName)
        r.onerror = () => rej(r.error)
        r.onsuccess = () => {
          const db = r.result
          const tx = db.transaction('farms', 'readwrite')
          const st = tx.objectStore('farms')
          const g = st.getAll()
          g.onsuccess = () => {
            const f = g.result[0] as Record<string, unknown>
            let o = f
            for (const k of path.slice(0, -1)) o = (o[k] ??= {}) as Record<string, unknown>
            o[path[path.length - 1]] = value
            st.put(f)
          }
          tx.onerror = () => rej(tx.error)
          tx.oncomplete = () => {
            db.close()
            res()
          }
        }
      })
    },
    { dbName: DB_NAME, path, value },
  )
}

// ---- the test object: every test fails on a console error or page error ----

interface Options {
  /**
   * Console or page errors the test expects (the deliberate crash), as one pattern: a `test.use`
   * value that is an array would be read as a fixture tuple, so this is a RegExp, not a list.
   */
  allowedErrors: RegExp | null
}

export const test = base.extend<Options & { noConsoleErrors: string[] }>({
  allowedErrors: [null, { option: true }],
  noConsoleErrors: [
    async ({ page, allowedErrors }, use) => {
      const errors: string[] = []
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 300))
      })
      page.on('pageerror', (e) => errors.push('pageerror: ' + e.message.slice(0, 300)))
      page.on('dialog', (d) => void d.accept()) // confirm() before a delete or a reset
      await use(errors)
      const stray = errors.filter((e) => !(allowedErrors && allowedErrors.test(e)))
      expect(stray, 'console or page errors during the test').toEqual([])
    },
    { auto: true },
  ],
})
