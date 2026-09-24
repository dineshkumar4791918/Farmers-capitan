// Item 17's done line in a browser: two acres of CO-4 with slips, water and labour, cut and fed
// back, prices the grass per kg; a goat fed that grass carries the cost in its feed cost and its
// FCR; the Feed screen shows grown against bought; and a worker logging a cutting on their
// phone never sees the cost.

import {
  addCrop,
  addGoat,
  addPen,
  addPlot,
  asWorker,
  bodyText,
  daysAgo,
  expect,
  fill,
  logFeed,
  logWeight,
  noHorizontalOverflow,
  saveButton,
  select,
  setupFarm,
  sheet,
  test,
} from './helpers'

const PLANTED = daysAgo(365)

/** A cutting fed back, which is what the sheet offers first on a fodder lot. */
async function cutGrass(page: import('@playwright/test').Page, kg: string, days: number) {
  await page.getByRole('button', { name: 'Log harvest' }).click()
  const sh = sheet(page)
  await fill(sh, 'Date', daysAgo(days))
  await fill(sh, /Harvested \(kg\)/, kg)
  await expect(sh.getByLabel('What happened to it')).toHaveValue('fed_back')
  await saveButton(sh).click()
  await expect(sh).toHaveCount(0)
}

async function chargeToCrop(page: import('@playwright/test').Page, category: string, amount: string) {
  await page.goto('/more/expenses/new')
  await select(page, 'Category', category)
  await fill(page, /^Amount/, amount)
  await fill(page, 'From', PLANTED)
  await select(page, 'Charge to', { label: 'Crop: CO-4 east' })
  await saveButton(page).click()
  await page.waitForURL(/\/more\/expenses$/)
}

/** The farm of the done line, up to the goat's feed: returns the crop and goat page paths. */
async function grassFarm(page: import('@playwright/test').Page) {
  await setupFarm(page, 'Mixed farm', { keeps: 'both' })
  await addPlot(page, 'Grass field', '2')
  // Planting CO-4 makes the feed item its cuttings go into, named after the crop.
  await page.goto('/crops/new')
  await select(page, 'Crop', { label: 'CO-4 grass' })
  expect(await bodyText(page)).toMatch(/A feed item called CO-4 grass will be created/)
  const crop = await addCrop(page, 'CO-4 east', { crop: 'CO-4 grass', planted: PLANTED, area: '2', cost: '4000' })
  await chargeToCrop(page, 'water', '6000')
  await chargeToCrop(page, 'labour', '8000')

  // Four cuttings of 1,500 kg over the year, every one fed back: 6,000 kg for Rs 18,000.
  await page.goto(crop)
  for (const [i, days] of [300, 220, 140, 60].entries()) await cutGrass(page, '1500', days - i)

  await addPen(page, 'Shed')
  const goat = await addGoat(page, 'G1', { entryDate: daysAgo(100), purchasePrice: '5000', pen: 'Shed' })
  await logWeight(page, '20', { date: daysAgo(90) })
  await logWeight(page, '26', { date: daysAgo(6) })
  return { crop, goat }
}

test('grass grown on the farm is priced per kg and lands in the goat that ate it', async ({ page }) => {
  const { crop, goat } = await grassFarm(page)

  // The lot prices its grass: Rs 18,000 over 6,000 kg is Rs 3 a kg, all of it fed.
  await page.goto(crop)
  let body = await bodyText(page)
  expect(body).toMatch(/Cut 6,000 kg/)
  expect(body).toMatch(/Into feed stock 6,000 kg/)
  expect(body).toMatch(/Cost per kg as feed ₹3\.00 \/ kg/)
  expect(body).toMatch(/Cuttings fed back go into CO-4 grass stock/)
  expect(body).not.toMatch(/Break-even/)

  // The feed form does not price the grass on the phone: the summary does, from the lot.
  await page.goto('/log')
  await page.locator('.list li', { hasText: 'G1' }).first().click()
  await select(page, 'Feed', { label: 'CO-4 grass' })
  await fill(page, 'Quantity', '60')
  expect(await bodyText(page)).toMatch(/Cost: Priced at what it cost to grow/)
  await saveButton(page).click()
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()

  // 60 kg at Rs 3 is Rs 180 of feed, and 60 kg for 6 kg of goat is an FCR of 10.
  await page.goto(goat)
  body = await bodyText(page)
  expect(body).toMatch(/Feed ₹180/)
  expect(body).toMatch(/FCR 10 kg feed per kg gained/)

  // The Feed screen shows grown beside bought, each at its own price.
  await page.goto('/feed')
  const card = page.locator('.card', { hasText: 'CO-4 grass' })
  await expect(card).toContainText('In stock: 5,940 kg')
  await expect(card).toContainText('₹3 / kg')
  await expect(card).toContainText('Grown: 6,000 kg (₹3.00 / kg) · Bought: 0 kg')
  await noHorizontalOverflow(page)

  // A water bill that arrives later reprices every kilo already fed: Rs 24,000 / 6,000 kg = Rs 4.
  await chargeToCrop(page, 'water', '6000')
  await page.goto(goat)
  expect(await bodyText(page)).toMatch(/Feed ₹240/)
})

test('a worker cuts grass and logs the feed without ever seeing a rupee', async ({ page }) => {
  const { crop, goat } = await grassFarm(page)
  await logFeed(page, 'G1', '60', { item: 'CO-4 grass' })
  await asWorker(page)

  // The lot: the kilos, where they go, and no price.
  await page.goto(crop)
  let body = await bodyText(page)
  expect(body).toMatch(/Cut 6,000 kg/)
  expect(body).toMatch(/Into feed stock 6,000 kg/)
  expect(body).not.toMatch(/₹|Cost per kg/)
  // The cutting sheet leads with "Fed back" and says whose stock it lands in, and has no price.
  await page.getByRole('button', { name: 'Log harvest' }).click()
  const sh = sheet(page)
  await expect(sh.getByLabel('What happened to it')).toHaveValue('fed_back')
  await expect(sh).toContainText('Cuttings fed back go into CO-4 grass stock')
  expect(await sh.innerText()).not.toMatch(/Price per unit/)
  await fill(sh, /Harvested \(kg\)/, '500')
  await saveButton(sh).click()
  await expect(sh).toHaveCount(0)

  // The feed form and the goat: no cost line, no feed cost.
  await page.goto('/log')
  await page.locator('.list li', { hasText: 'G1' }).first().click()
  await select(page, 'Feed', { label: 'CO-4 grass' })
  expect(await bodyText(page)).not.toMatch(/Cost:|₹/)
  await page.goto(goat)
  body = await bodyText(page)
  expect(body).not.toMatch(/₹/)
  expect(body).toMatch(/FCR 10 kg feed per kg gained/) // kilos are the worker's to see

  // The Feed screen: grown kilos, no price and no purchases.
  await page.goto('/feed')
  const card = page.locator('.card', { hasText: 'CO-4 grass' })
  await expect(card).toContainText('Grown: 6,500 kg')
  expect(await card.innerText()).not.toMatch(/₹|Bought|Purchases/)
})
