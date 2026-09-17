// Farm setup (item 5 flow): the setup screen creates a farm, the walkthrough is dismissed, Home renders
// in English and, after the language switch, in Tamil.
import { expect, noHorizontalOverflow, setLanguage, setupFarm, test } from './helpers'

/** "Set up your farm" in Tamil. */
const SETUP_TA = 'உங்கள் பண்ணையை அமைக்கவும்'

test('sets up a farm, skips the walkthrough and renders Home', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await expect(page.locator('.walk')).toHaveCount(0)
  await expect(page.locator('h1')).toHaveText('Hill farm')
  await expect(page.getByText('Add your first animal or batch to get started.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Add animal' })).toBeVisible()
  await expect(page.locator('nav.tabbar a')).toHaveCount(5)
  await expect(page.locator('nav.tabbar')).toContainText('Home')
  await noHorizontalOverflow(page)
})

test('switching to Tamil renders Home in Tamil', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await setLanguage(page, 'ta')
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Hill farm')
  await expect(page.locator('nav.tabbar')).toContainText('முகப்பு') // Home
  await expect(page.getByText('தொடங்க முதல் கால்நடை அல்லது தொகுதியைச் சேர்க்கவும்.')).toBeVisible()
  await expect(page.locator('#root')).not.toContainText(/\b(home|tabs|setup)\.[a-zA-Z]+\b/) // no raw i18n keys
  await noHorizontalOverflow(page)
})

test('a brand-new phone is asked for a language before anything else, and only once', async ({ page }) => {
  await page.goto('/')
  const dialog = page.locator('.lang-choice')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Farmers Captain')
  await expect(page.getByRole('heading', { name: 'Set up your farm' })).toHaveCount(0) // nothing behind it
  await expect(page.locator('nav.tabbar')).toHaveCount(0)
  await expect(dialog.getByRole('button')).toHaveCount(2) // English and தமிழ், no third way out
  await noHorizontalOverflow(page)

  await dialog.getByRole('button', { name: 'தமிழ்', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByRole('heading', { name: SETUP_TA })).toBeVisible()
  // The setup screen's own language field agrees with the choice.
  await expect(page.locator('label.field', { hasText: 'மொழி' }).locator('select')).toHaveValue('ta')
  expect(await page.evaluate(() => [localStorage.getItem('fc:lang'), localStorage.getItem('fc:langChosen')])).toEqual([
    'ta',
    '1',
  ])

  await page.reload()
  await expect(page.getByRole('heading', { name: SETUP_TA })).toBeVisible()
  await expect(dialog).toHaveCount(0) // never asked again
})

test('a phone that already has a language stored is never asked', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fc:lang', 'ta')) // an existing user, no fc:langChosen
  await page.goto('/')
  await expect(page.getByRole('heading', { name: SETUP_TA })).toBeVisible()
  await expect(page.locator('.lang-choice')).toHaveCount(0)
})

test('a worker arriving on the cloud screen is not stopped by the language dialog', async ({ page }) => {
  await page.goto('/more/cloud')
  await expect(page.locator('.lang-choice')).toHaveCount(0)
  await expect(page.locator('#root h1').first()).toBeVisible()
})
