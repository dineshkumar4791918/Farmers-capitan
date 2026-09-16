// Farm setup (item 5 flow): the setup screen creates a farm, the walkthrough is dismissed, Home renders
// in English and, after the language switch, in Tamil.
import { expect, noHorizontalOverflow, setLanguage, setupFarm, test } from './helpers'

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
