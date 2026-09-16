// Item 3, the sell signal for meat goats: no verdict before a market rate, then "paying" for a goat
// that gained 6 kg, "costing" for one that gained 0.3 kg, no verdict for one weighed once; Home
// counts the costing goats and links to the list sorted by verdict; a stale rate is flagged.
import {
  addFeedItem,
  addGoat,
  addPen,
  addPurchase,
  daysAgo,
  expect,
  fill,
  logFeed,
  logWeight,
  saveButton,
  setFarmValue,
  setupFarm,
  sheet,
  test,
} from './helpers'

async function weigh(page: Parameters<typeof setupFarm>[0], tag: string, entries: [string, string][]) {
  await page.goto('/animals')
  await page.locator('.list li', { hasText: tag }).click()
  await expect(page.locator('h1')).toHaveText(tag)
  for (const [date, kg] of entries) await logWeight(page, kg, { date })
}

test('verdicts per goat, and the costing count on Home', async ({ page }) => {
  await setupFarm(page, 'Kumar Goat Farm')
  await addPen(page, 'Goat shed')
  await addFeedItem(page, 'Concentrate', 'kg')
  await addPurchase(page, 'Concentrate', '100', '4000')
  for (const [tag, price] of [
    ['G-101', '6000'],
    ['G-102', '5500'],
    ['G-103', '5000'],
  ]) {
    await addGoat(page, tag, { entryDate: daysAgo(46), purchasePrice: price, pen: 'Goat shed' })
  }
  // Pen-level feed: 30 kg today (₹1,200 shared by three goats) plus 15 kg ten days ago.
  await logFeed(page, 'Goat shed', '30')
  await logFeed(page, 'Goat shed', '15', { date: daysAgo(10) })
  // G-101 gains 6 kg over 42 days (paying); G-102 gains 0.3 kg (costing); G-103 weighed once (no verdict).
  await weigh(page, 'G-101', [
    [daysAgo(42), '18'],
    [daysAgo(0), '24'],
  ])
  await weigh(page, 'G-102', [
    [daysAgo(42), '20'],
    [daysAgo(0), '20.3'],
  ])
  await weigh(page, 'G-103', [[daysAgo(0), '15']])

  // No rate yet: the card asks for it, and so does Home.
  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-101' }).click()
  const card = page.locator('.card', { hasText: 'Sell signal' })
  await expect(card).toContainText('Set the market rate to get a verdict.')
  await expect(card).toContainText('No verdict')
  await page.goto('/')
  await expect(page.getByText('Set the goat market rate to see which goats to sell.')).toBeVisible()

  // Set ₹400/kg from the animal page's sheet.
  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-101' }).click()
  await page.getByRole('button', { name: 'Set market rate' }).click()
  await fill(sheet(page), 'Rate per kg', '400')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(card).toContainText('Keeping it is paying.')
  await expect(card).toContainText('Paying')
  await expect(card).toContainText('6 kg')
  await expect(card).toContainText('Market rate: ₹400/kg')

  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-102' }).click()
  await expect(card).toContainText('Costing more than it gains.')
  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-103' }).click()
  await expect(card).toContainText('Weigh it twice, at least 7 days apart, to get a verdict.')

  // Home: the costing count links to the list sorted by verdict, costing first.
  await page.goto('/')
  await expect(page.getByText('Set the goat market rate')).toHaveCount(0)
  const link = page.getByRole('link', { name: '1 goat costing more than it gains' })
  await expect(link).toBeVisible()
  await link.click()
  await page.waitForURL(/sort=verdict/)
  await expect(page.locator('.list li .title')).toHaveCount(3)
  await expect(page.locator('.list li .title').first()).toContainText('G-102')
  await expect(page.locator('.list li .title').first()).toContainText('Costing')
})

test('a rate older than 30 days is flagged on the animal page and Home until it is updated', async ({ page }) => {
  await setupFarm(page, 'Kumar Goat Farm')
  await addGoat(page, 'G-101', { entryDate: daysAgo(46), purchasePrice: '6000' })

  await page.goto('/')
  await page.getByRole('button', { name: 'Set market rate' }).click()
  await fill(sheet(page), 'Rate per kg', '400')
  await saveButton(sheet(page)).click()
  await expect(page.locator('.toast')).toHaveText('Rate saved.')
  await expect(page.getByText('Set the goat market rate')).toHaveCount(0)

  // Back-date the rate through the database, as a phone that has not opened Settings for 40 days would show.
  await setFarmValue(page, ['marketRates', 'goat', 'enteredOn'], daysAgo(40))
  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-101' }).click()
  await expect(page.locator('.card', { hasText: 'Sell signal' })).toContainText('Over 30 days old. Update it.')
  await expect(page.locator('.card', { hasText: 'Sell signal' })).toContainText('40 days old')
  await page.goto('/')
  await expect(page.getByText('Goat market rate is 40 days old.')).toBeVisible()
  await page.getByRole('button', { name: 'Update rate' }).click()
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  await expect(page.getByText(/days old/)).toHaveCount(0)
})
