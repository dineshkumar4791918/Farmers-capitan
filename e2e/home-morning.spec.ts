// Item 13, the morning screen. On the demo farm at 360x640 Home answers, in order, the four
// things a goat and broiler farmer does between waking and finishing the first round, and the
// first three of them start above the fold. Money on Home hides and unhides, default hidden,
// remembered on this phone, and only on Home.
import { asWorker, chooseLanguage, dismissWalkthrough, expect, fill, saveButton, sheet, test } from './helpers'

/** The fold on a 360x640 phone: the viewport less the 60 px tab bar. */
const FOLD = 640 - 60

async function demoFarm(page: Parameters<typeof dismissWalkthrough>[0]): Promise<void> {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')
  await chooseLanguage(page, 'en')
  await page.getByRole('button', { name: 'Try with a demo farm' }).click()
  await expect(page.locator('#root h1').first()).toBeVisible()
  await dismissWalkthrough(page)
}

test('the four answers come in order and the first three are above the fold', async ({ page }) => {
  await demoFarm(page)

  const card = (text: string) => page.locator('.card', { hasText: text }).first()
  const top = async (text: string) => {
    const box = await card(text).boundingBox()
    if (!box) throw new Error(`no card for ${text}`)
    return box.y
  }

  // 1. Feed, 2. what is due, 3. enough feed to get through, 4. what to decide.
  const feed = await top("Today's work")
  const due = await top('Health due')
  const stock = await top('Feed running out')
  const decide = await top('Worth a look')
  expect(feed).toBeLessThan(due)
  expect(due).toBeLessThan(stock)
  expect(stock).toBeLessThan(decide)
  expect(stock, 'the first three answers start above the fold').toBeLessThan(FOLD)

  // 2. Health due is two rows and a count, whatever the farm owes: seventeen rows used to fill
  // the screen. The count opens the rest in place.
  const health = card('Health due')
  await expect(health.locator('li')).toHaveCount(2)
  await expect(health).toContainText(/Health due \(\d\d\)/)
  await health.getByRole('button', { name: /^Show all/ }).click()
  expect(await health.locator('li').count()).toBeGreaterThan(2)
  await health.getByRole('button', { name: 'Show less' }).click()
  await expect(health.locator('li')).toHaveCount(2)

  // 3. The broiler starter is down to about four days at the rate the birds are eating it, which
  // feedStocks has always known and nothing outside the Feed tab ever said.
  const low = card('Feed running out')
  await expect(low).toContainText('Broiler starter')
  await expect(low).toContainText(/\d days left/)
  await expect(low).toContainText('In stock:')
  await low.getByRole('button', { name: 'Add' }).click()
  await page.waitForURL(/\/feed$/) // where a purchase is recorded

  // 4. One card, not four: the batch behind its curve and the goat costing more than it gains,
  // each tapping through to where that decision is made.
  await page.goto('/')
  const worth = card('Worth a look')
  await expect(worth).toContainText('Broiler lot 1')
  await expect(worth).toContainText(/day 24/)
  await worth.getByRole('link', { name: /costing more than it gains/ }).click()
  await page.waitForURL(/sort=verdict/)
})

test('deaths logged on an open batch since yesterday surface on Home', async ({ page }) => {
  await demoFarm(page)
  await expect(page.locator('.card', { hasText: 'Deaths' })).toHaveCount(0) // the demo farm's last death was five days ago

  await page.goto('/animals')
  await page.getByRole('tab', { name: 'Batches' }).click()
  await page.locator('.list li', { hasText: 'Broiler lot 1' }).click()
  await page.getByRole('button', { name: 'Record deaths' }).click()
  await fill(sheet(page), 'How many', '2')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)

  await page.goto('/')
  const deaths = page.locator('.card', { hasText: 'Deaths' }).first()
  await expect(deaths).toContainText('Broiler lot 1')
  await expect(deaths).toContainText('2 deaths since yesterday')
  await deaths.locator('li').first().click()
  await page.waitForURL(/\/batches\/[^/]+$/)
})

test('money on Home hides by default, remembers the choice, and leaves the rest of the app alone', async ({ page }) => {
  await demoFarm(page)
  const root = page.locator('#root')
  const tiles = page.locator('.tiles.home-tiles')

  // Default hidden: not one figure on Home, and the tiles are their full size all the same.
  await expect(root).not.toContainText('₹')
  await expect(page.locator('.tile', { hasText: 'Profit to date' })).toContainText('—')
  const hiddenBox = await tiles.boundingBox()

  // Reports and the animal page are not affected: this is one screen's display preference, not
  // the worker rule, which the server enforces.
  await page.goto('/more/reports')
  await expect(root).toContainText('₹')
  await page.goto('/')

  await page.getByRole('button', { name: 'Show money' }).click()
  await expect(root).toContainText('₹')
  const shownBox = await tiles.boundingBox()
  expect(shownBox?.height, 'the tiles keep their shape, so nothing jumps').toBe(hiddenBox?.height)
  expect(shownBox?.y).toBe(hiddenBox?.y)

  // Remembered on this phone, across a reload.
  await page.reload()
  await expect(root).toContainText('₹')
  expect(await page.evaluate(() => localStorage.getItem('fc:home:money'))).toBe('show')
  await page.getByRole('button', { name: 'Hide money' }).click()
  await page.reload()
  await expect(root).not.toContainText('₹')
  expect(await page.evaluate(() => localStorage.getItem('fc:home:money'))).toBe('hide')
})

test('a worker sees no money on Home and no control to unhide it', async ({ page }) => {
  await demoFarm(page)
  await asWorker(page) // writes the syncState row the engine writes after "Open on this phone"
  await page.goto('/')
  await expect(page.locator('#root h1')).toHaveText('Demo farm')
  await expect(page.getByRole('button', { name: /money/i })).toHaveCount(0)
  await expect(page.locator('#root')).not.toContainText('₹')

  // The preference is a display choice and cannot weaken the rule: even with "show" stored, a
  // worker's phone has no prices to show.
  await page.evaluate(() => localStorage.setItem('fc:home:money', 'show'))
  await page.reload()
  await expect(page.locator('#root h1')).toHaveText('Demo farm')
  await expect(page.locator('#root')).not.toContainText('₹')
  await expect(page.getByRole('button', { name: /money/i })).toHaveCount(0)
})
