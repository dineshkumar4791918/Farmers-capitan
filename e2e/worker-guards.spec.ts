// Item 7, worker guards: a phone linked as a worker sees pens read-only and only the language in Settings.
import {
  addPen,
  asWorker,
  bodyText,
  expect,
  noHorizontalOverflow,
  readFarm,
  setupFarm,
  sheet,
  test,
  select,
} from './helpers'

test.beforeEach(async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await addPen(page, 'Shed A')
})

test('the owner can add and open pens and sees every settings field', async ({ page }) => {
  await page.goto('/more/pens')
  await expect(page.getByRole('button', { name: 'Add pen' })).toHaveCount(1)
  await expect(page.locator('.list li.clickable', { hasText: 'Shed A' })).toHaveCount(1)
  await page.goto('/more/settings')
  const body = await bodyText(page)
  expect(body).toMatch(/Farm name/)
  expect(body).toMatch(/Currency/)
  expect(body).toMatch(/Species weights/)
  expect(body).toMatch(/Market rates/)
  expect(body).toMatch(/Health schedules/)
})

test('a worker sees pens read-only', async ({ page }) => {
  await asWorker(page)
  await page.goto('/more/pens')
  await expect(page.locator('.list li', { hasText: 'Shed A' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Add pen' })).toHaveCount(0)
  await expect(page.locator('.list li.clickable')).toHaveCount(0)
  await expect(page.getByText('Only the owner can add or change pens.')).toBeVisible()
  await page.locator('.list li', { hasText: 'Shed A' }).click()
  await page.waitForTimeout(300)
  await expect(sheet(page)).toHaveCount(0)
  await noHorizontalOverflow(page)
})

test('a worker sees only the language in Settings, and Save changes nothing else', async ({ page }) => {
  await asWorker(page)
  await page.goto('/more/settings')
  await expect(page.locator('h1')).toHaveText('Settings')
  await expect(page.getByText('Only the owner can change the farm name, currency and rates.')).toBeVisible()
  // The language, and light or dark: the two things that are this phone's, not the farm's.
  await expect(page.locator('.field > span')).toHaveText(['Language', 'Appearance'])
  await expect(page.locator('input:not([type=radio])')).toHaveCount(0) // the language is two radios
  await expect(page.locator('h2')).toHaveCount(0) // no Species weights, Market rates, Growth curves or Health schedules cards
  await expect(page.locator('.sched-card, .card')).toHaveCount(0)

  await select(page, 'Language', 'ta')
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.toast')).toBeVisible()
  const farm = await readFarm(page)
  expect(farm.name).toBe('Hill farm')
  expect(farm.language).toBe('ta')

  // The Today tab still renders its day row for a worker in Tamil.
  await page.goto('/log?mode=today')
  await expect(page.locator('.day-row .chip')).toHaveCount(2)
  await expect(page.locator('.day-row .chip').first()).toHaveText('இன்று')
  await noHorizontalOverflow(page)
})
