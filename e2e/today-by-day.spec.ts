// Item 7, the Today tab by day: Today / Yesterday chips, the date input (no later than today), the
// tab label with the day's count, and editing a back-dated entry from that day.
import {
  addFeedItem,
  addGoat,
  dateShort,
  daysAgo,
  expect,
  fill,
  logFeed,
  noHorizontalOverflow,
  saveButton,
  setupFarm,
  sheet,
  test,
  today,
} from './helpers'

const selectedTab = (page: Parameters<typeof setupFarm>[0]) => page.locator('.seg [role=tab][aria-selected=true]')

test.beforeEach(async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await addFeedItem(page, 'Concentrate', 'kg')
  await addGoat(page, 'G-1', { entryDate: '2026-08-01', purchasePrice: '6000' })
  await logFeed(page, 'G-1', '7', { session: 'morning', date: daysAgo(1) }) // back-dated to yesterday
  await logFeed(page, 'G-1', '4', { session: 'evening' })
})

test('Today and Yesterday chips show that day only, with the count in the tab label', async ({ page }) => {
  await page.goto('/log?mode=today')
  const list = page.locator('.list.today')
  await expect(list).toContainText('Concentrate 4 kg')
  await expect(list).not.toContainText('7 kg')
  await expect(selectedTab(page)).toHaveText('Today (1)')
  await expect(page.locator('.day-row .chip')).toHaveCount(2)
  await expect(page.locator('.day-row .chip', { hasText: 'Today' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.day-row input[type=date]')).toHaveAttribute('max', today())
  await noHorizontalOverflow(page)

  await page.locator('.day-row .chip', { hasText: 'Yesterday' }).click()
  await expect(list).toContainText('Concentrate 7 kg')
  await expect(list).not.toContainText('4 kg')
  await expect(selectedTab(page)).toHaveText(`${dateShort(daysAgo(1))} (1)`)
  await expect(page.locator('.day-row input[type=date]')).toHaveValue(daysAgo(1))

  // Yesterday's entry opens for correction with its own date, and the change lands on that day.
  await list.locator('li').first().click()
  await expect(sheet(page).locator('h2')).toHaveText('Correct entry')
  await expect(sheet(page).locator('label.field', { hasText: 'Date' }).locator('input')).toHaveValue(daysAgo(1))
  await fill(sheet(page), 'Quantity', '8')
  await saveButton(sheet(page)).click()
  await expect(page.locator('.toast')).toHaveText('Entry updated.')
  await expect(list).toContainText('Concentrate 8 kg')
  await expect(list.locator('li')).toHaveCount(1)
  await expect(selectedTab(page)).toHaveText(`${dateShort(daysAgo(1))} (1)`)
})

test('the date input shows any past day, an empty day says so, and Today returns', async ({ page }) => {
  await page.goto('/log?mode=today')
  const twoDaysAgo = daysAgo(2)
  await page.locator('.day-row input[type=date]').fill(twoDaysAgo)
  await expect(page.getByText(`Nothing logged on ${dateShort(twoDaysAgo)}.`)).toBeVisible()
  await expect(selectedTab(page)).toHaveText(dateShort(twoDaysAgo))
  await expect(page.locator('.day-row .chip.on')).toHaveCount(0)
  await expect(page.locator('.day-row input[type=date]')).toHaveClass(/on/)

  await page.locator('.day-row .chip', { hasText: 'Today' }).click()
  await expect(page.locator('.list.today')).toContainText('Concentrate 4 kg')
  await expect(selectedTab(page)).toHaveText('Today (1)')
  await expect(page.locator('.day-row input[type=date]')).toHaveValue(today())
})
