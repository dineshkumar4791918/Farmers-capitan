// Item 6, correctable logs: a feed entry for a goat, the duplicate prompt (Replace / Add anyway),
// correcting and deleting the entry from the Today tab, and the same edit sheet from the timeline.
import {
  addFeedItem,
  addGoat,
  expect,
  feedFormClosed,
  fill,
  logFeed,
  saveButton,
  select,
  setupFarm,
  sheet,
  test,
} from './helpers'

const todayRows = (page: Parameters<typeof setupFarm>[0]) => page.locator('.list.today li')

test.beforeEach(async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await addFeedItem(page, 'Concentrate', 'kg')
  await addGoat(page, 'G-1', { entryDate: '2026-08-01', purchasePrice: '6000' })
})

test('a repeat log for the same session shows the duplicate prompt; Replace, edit from Today, delete', async ({
  page,
}) => {
  await logFeed(page, 'G-1', '10', { session: 'morning' })

  // Second morning entry: the prompt names the existing quantity and offers both choices.
  await page.goto('/log')
  await page.locator('.list li', { hasText: 'G-1' }).first().click()
  await fill(page, 'Quantity', '1')
  await select(page, 'Session', 'morning')
  await saveButton(page).click()
  const prompt = page.getByRole('alert')
  await expect(prompt).toContainText('Already logged for this session: Concentrate 10 kg.')
  await expect(prompt.getByRole('button', { name: 'Replace' })).toBeVisible()
  await expect(prompt.getByRole('button', { name: 'Add anyway' })).toBeVisible()
  await prompt.getByRole('button', { name: 'Replace' }).click()
  await feedFormClosed(page)

  // Today: one row with the new quantity, no sync mark on an unlinked farm.
  await page.goto('/log?mode=today')
  await expect(todayRows(page)).toHaveCount(1)
  await expect(page.locator('.list.today')).toContainText('Concentrate 1 kg')
  await expect(page.locator('.list.today')).not.toContainText('10 kg')
  await expect(page.locator('.list.today')).not.toContainText(/Waiting|Synced/)
  await expect(page.locator('.seg [role=tab][aria-selected=true]')).toHaveText('Today (1)')

  // Tap to correct: the same form, pre-filled; change to 2 kg.
  await todayRows(page).first().click()
  await expect(sheet(page).locator('h2')).toHaveText('Correct entry')
  await expect(sheet(page).locator('label.field', { hasText: 'Quantity' }).locator('input')).toHaveValue('1')
  await fill(sheet(page), 'Quantity', '2')
  await saveButton(sheet(page)).click()
  await expect(page.locator('.toast')).toHaveText('Entry updated.')
  await expect(sheet(page)).toHaveCount(0)
  await expect(todayRows(page)).toHaveCount(1)
  await expect(page.locator('.list.today')).toContainText('Concentrate 2 kg')

  // Delete (the confirm dialog is accepted by the test fixture).
  await todayRows(page).first().click()
  await sheet(page).getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('.toast')).toHaveText('Entry deleted.')
  await expect(page.getByText('Nothing logged today yet.')).toBeVisible()
  await expect(page.locator('.seg [role=tab][aria-selected=true]')).toHaveText('Today')
})

test('Add anyway keeps both entries, and a timeline row opens the same edit sheet', async ({ page }) => {
  await logFeed(page, 'G-1', '3', { session: 'evening' })
  await page.goto('/log')
  await page.locator('.list li', { hasText: 'G-1' }).first().click()
  await fill(page, 'Quantity', '4')
  await select(page, 'Session', 'evening')
  await saveButton(page).click()
  await expect(page.getByRole('alert')).toContainText('Concentrate 3 kg')
  await page.getByRole('alert').getByRole('button', { name: 'Add anyway' }).click()
  await feedFormClosed(page)

  await page.goto('/log?mode=today')
  await expect(todayRows(page)).toHaveCount(2)
  await expect(page.locator('.list.today')).toContainText('Concentrate 3 kg')
  await expect(page.locator('.list.today')).toContainText('Concentrate 4 kg')
  await expect(page.locator('.seg [role=tab][aria-selected=true]')).toHaveText('Today (2)')

  // The goat's timeline: the newest row is tappable and opens "Correct entry".
  await page.goto('/animals')
  await page.locator('.list li', { hasText: 'G-1' }).click()
  await expect(page.locator('h1')).toHaveText('G-1')
  const row = page.locator('.timeline li.clickable').first()
  await expect(row).toContainText(/Concentrate [34] kg/)
  await row.click()
  await expect(sheet(page).locator('h2')).toHaveText('Correct entry')
  await sheet(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(sheet(page)).toHaveCount(0)
})
