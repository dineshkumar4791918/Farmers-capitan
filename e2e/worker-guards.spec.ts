// Item 7, worker guards: a phone linked as a worker sees pens read-only and only the language in Settings.
import {
  addPen,
  addProduct,
  asWorker,
  bodyText,
  expect,
  fill,
  makeBatch,
  noHorizontalOverflow,
  openProduct,
  readFarm,
  saveForm,
  sellProduct,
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

test('a worker sees products and batches and no price, cost or result card', async ({ page }) => {
  await page.goto('/more/settings')
  await page.getByLabel('This farm makes products').check()
  await page.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.toast')).toBeVisible()
  // Priced all through, so there is something to keep from the worker.
  await addProduct(page, { name: 'Paneer', from: 'milk', salePrice: '380', rawPrice: '45' })
  await openProduct(page, 'Paneer')
  await page.getByRole('button', { name: 'Make a batch' }).click()
  await makeBatch(page, [{ kind: 'bought', qty: '10', amount: '420' }], '2')
  await saveForm(page)
  await sellProduct(page, '1')
  expect(await bodyText(page)).toContain('₹')

  await asWorker(page)
  const noMoney = async () => {
    const body = await bodyText(page)
    expect(body).not.toContain('₹')
    expect(body).not.toMatch(/Cost per|Cost incomplete|Sells at|Against selling raw|price/i)
    await noHorizontalOverflow(page)
  }

  await page.goto('/products')
  await expect(page.locator('.list li', { hasText: 'Paneer' }).locator('.amt')).toHaveText('1 kg')
  await expect(page.getByRole('button', { name: 'Add product' })).toHaveCount(0)
  await noMoney()
  for (const view of ['Made', 'Sold']) {
    await page.getByRole('tab', { name: view }).click()
    await expect(page.locator('.list li', { hasText: 'Paneer' })).toBeVisible()
    await noMoney()
  }

  await openProduct(page, 'Paneer')
  await expect(page.getByRole('button', { name: 'Edit product' })).toHaveCount(0)
  await expect(page.locator('.tile')).toHaveCount(1) // what is in stock
  await expect(page.getByRole('heading', { name: 'Batches' })).toBeVisible()
  await noMoney()
  await page.getByRole('button', { name: 'Take out' }).click()
  await expect(sheet(page).getByText('Quantity (kg)')).toBeVisible()
  await expect(sheet(page).getByText(/price/i)).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(sheet(page)).toHaveCount(0)

  await page.getByRole('button', { name: 'Make a batch' }).click()
  // Same as last time: the bought milk is there already with its quantity, which is changed here.
  const form = page.locator('.form-page')
  await fill(form, 'Quantity (litre)', '5')
  await makeBatch(page, [], '1')
  await expect(form.getByText('Amount paid')).toHaveCount(0)
  await expect(form.locator('.tile')).toHaveCount(0)
  await noMoney()
  await saveForm(page)
  await expect(page.locator('.tile .value')).toHaveText('2 kg')

  // The two prices live on the product form, which a worker is turned away from.
  await page.goto('/products/new')
  await page.waitForURL(/\/products$/)
})
