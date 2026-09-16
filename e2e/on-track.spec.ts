// Item 1, batch on track: a broiler batch at day 24 with a day-21 weight of 0.85 kg against the Cobb 500
// reference of 0.95 kg shows "behind" on the batch page and on Home, and Home taps through to the batch.
import {
  addBatch,
  addFeedItem,
  addPurchase,
  daysAgo,
  expect,
  fill,
  logFeed,
  logWeight,
  noHorizontalOverflow,
  openBatch,
  saveButton,
  setupFarm,
  sheet,
  test,
} from './helpers'

test('the batch page and Home give the weight verdict against the curve', async ({ page }) => {
  await setupFarm(page, 'Kumar Farm')
  await addFeedItem(page, 'Broiler starter', 'kg')
  await addPurchase(page, 'Broiler starter', '300', '15000')

  await page.goto('/batches/new')
  await expect(page.locator('label.field', { hasText: 'Growth curve' }).locator('select')).toHaveValue('cobb500') // chicken defaults to Cobb 500
  const batch = await addBatch(page, 'Lot 3', { entryDate: daysAgo(24), count: '200', totalPrice: '8000' })
  await expect(page.locator('h2', { hasText: 'On track' })).toContainText('On track? · Day 24')
  await expect(page.locator('.tiles.three .tile').first()).toContainText('Log a weight to compare')

  // Three deaths ten days ago, 150 kg feed, and two weights: day 7 on the table, day 21 at 0.85 kg.
  await page.getByRole('button', { name: 'Record deaths' }).click()
  await fill(sheet(page), 'Date', daysAgo(10))
  await fill(sheet(page), 'How many', '3')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  await logFeed(page, 'Lot 3', '150')
  await openBatch(page, 'Lot 3')
  await logWeight(page, '0.19', { date: daysAgo(17), sample: '10' })
  await logWeight(page, '0.85', { date: daysAgo(3), sample: '10' })

  const tiles = page.locator('.tiles.three .tile')
  await expect(tiles).toHaveCount(3)
  await expect(tiles.nth(0)).toContainText('Weight')
  await expect(tiles.nth(0)).toContainText(/1[01] % behind/) // 0.85 vs 0.95 kg
  await expect(tiles.nth(0)).toContainText('0.85 / 0.95 kg')
  await expect(tiles.nth(0)).toContainText('day 21')
  await expect(tiles.nth(1)).toContainText('Deaths')
  await expect(tiles.nth(1)).toContainText('1.5 / ')
  await expect(tiles.nth(2)).toContainText('FCR')
  await expect(page.locator('.card', { hasText: 'Weight' }).locator('svg')).toHaveCount(1)
  await noHorizontalOverflow(page)

  await page.goto('/')
  const row = page.locator('.list li', { hasText: 'day 24' }).first()
  await expect(row).toContainText('Lot 3')
  await expect(row).toContainText(/weight 1[01] % behind/)
  await expect(row.locator('.pill')).toContainText(/Behind|Far behind/)
  await row.click()
  await page.waitForURL(batch)
  await expect(page.locator('h1')).toHaveText('Lot 3')
})
