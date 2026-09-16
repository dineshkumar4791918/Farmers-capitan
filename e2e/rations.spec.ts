// Item 9, rations for soaked and sprouted feed: 10 kg corn + 5 kg millet dry yield 27 kg wet; a 3 kg
// bucket is 1.67 kg dry, costs the proportional ingredient cost (corn 30/kg, millet 40/kg -> 55.56,
// shown as ₹56), corn stock drops by 1.11 kg and millet by 0.56 kg, and reports use the dry kg.
import {
  addFeedItem,
  addGoat,
  addPurchase,
  addRation,
  expect,
  fill,
  saveButton,
  select,
  setupFarm,
  test,
} from './helpers'

test('a ration is priced and stocked on its dry kg', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await addFeedItem(page, 'Corn', 'kg')
  await addFeedItem(page, 'Millet', 'kg')
  await addPurchase(page, 'Corn', '100', '3000')
  await addPurchase(page, 'Millet', '50', '2000')

  // The sheet computes dry per batch, dry per bucket and the cost per bucket as the farmer types.
  const computed = await addRation(page, {
    name: 'Sprouted grain',
    unitWetKg: '3',
    ingredients: [
      ['Corn', '10'],
      ['Millet', '5'],
    ],
    yieldWetKg: '27',
  })
  expect(computed).toContain('Dry per batch: 15 kg')
  expect(computed).toContain('Dry per bucket: 1.67 kg')
  expect(computed).toContain('Cost per bucket today: ₹56')

  const rationRow = page.locator('.card', { hasText: 'Sprouted grain' })
  await expect(rationRow).toContainText('Ration · 1.67 kg dry per bucket')
  await expect(rationRow).toContainText('₹56 / bucket')
  await expect(rationRow).toContainText('Per batch: Corn 10 kg + Millet 5 kg · yields 27 kg wet')

  // Log one bucket to a goat: the feed form shows the cost and the dry equivalent.
  await addGoat(page, 'G-1')
  await page.goto('/log')
  await page.locator('li.clickable', { hasText: 'G-1' }).first().click()
  await select(page, 'Feed', { label: 'Sprouted grain' })
  await expect(page.locator('label.field', { hasText: 'Quantity' }).locator('span').first()).toHaveText(
    'Quantity (bucket)',
  )
  await fill(page, 'Quantity', '1')
  await expect(page.locator('.card .muted.small', { hasText: 'Cost' })).toContainText(
    'Cost: ₹56 (₹56 / bucket · 1.67 kg dry)',
  )
  await saveButton(page).click()
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()

  // Ingredient stock went down by the dry share of the bucket.
  await page.goto('/feed')
  // The stock line is two lines since item 12 (quantity on hand, then price and days of cover).
  const corn = page.locator('.card:not(.clickable)', { hasText: 'Corn' }).locator('.feed-stock')
  await expect(corn.locator('.qty')).toHaveText('In stock: 98.9 kg')
  await expect(corn.locator('.rest')).toContainText('₹30 / kg')
  const millet = page.locator('.card:not(.clickable)', { hasText: 'Millet' }).locator('.feed-stock')
  await expect(millet.locator('.qty')).toHaveText('In stock: 49.4 kg')
  await expect(millet.locator('.rest')).toContainText('₹40 / kg')
  await expect(rationRow).toContainText('Used: 1 bucket')

  // Tapping the ration opens it for editing, pre-filled.
  await rationRow.click()
  await page.waitForURL(/\/feed\/ration\/(?!new)[^/]+$/)
  await expect(page.getByLabel('Ration name')).toHaveValue('Sprouted grain')
  await expect(page.locator('.ration-row')).toHaveCount(2)
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.waitForURL(/\/feed$/)

  // Reports: feed used lists the bucket with its dry kg and cost.
  await page.goto('/more/reports')
  const usage = page.locator('.card', { hasText: 'Feed used' })
  await expect(usage).toContainText('1 bucket')
  await expect(usage).toContainText('Sprouted grain · 1.67 kg dry')
  await expect(usage).toContainText('₹56')

  // The Today tab shows the entry in buckets.
  await page.goto('/log?mode=today')
  await expect(page.locator('.list.today')).toContainText('Sprouted grain 1 bucket')
})
