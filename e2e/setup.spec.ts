// Farm setup (item 5 flow, rewritten for item 13's two-step welcome): the welcome screen asks for
// nothing and offers two ways in; "start my farm" opens the second step, which creates the farm;
// the walkthrough is dismissed and Home renders in English and, after the language switch, in Tamil.
import { expect, noHorizontalOverflow, setLanguage, setupFarm, startMyFarm, test } from './helpers'

/** "Set up your farm" in Tamil — the heading of the second step. */
const SETUP_TA = 'உங்கள் பண்ணையை அமைக்கவும்'
/** "Start my farm" in Tamil — the first button on the welcome. */
const START_MINE_TA = 'என் பண்ணையைத் தொடங்கு'

test('sets up a farm, skips the walkthrough and renders Home', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await expect(page.locator('.walk')).toHaveCount(0)
  await expect(page.locator('h1')).toHaveText('Hill farm')
  // The first day (docs/REDESIGN.md, 6a): the header says there is nothing to feed yet, and three
  // start cards under it lead to a pen, the animals and the feed.
  await expect(page.locator('.home-hero')).toContainText('Nothing to feed yet')
  await expect(page.getByRole('link', { name: /Add animals or a batch/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Add a pen/ })).toBeVisible()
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
  await expect(page.locator('.home-hero')).toContainText('இன்னும் தீவனம் போட எதுவும் இல்லை')
  await expect(page.locator('#root')).not.toContainText(/\b(home|tabs|setup)\.[a-zA-Z]+\b/) // no raw i18n keys
  await noHorizontalOverflow(page)
})

// Item 13: the first screen asks for nothing. If a field, a currency or an account ever creeps
// back onto it, this test is what says so.
test('the welcome asks for nothing and offers exactly two ways in', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 })
  await page.goto('/')
  await page.locator('.lang-choice').getByRole('button', { name: 'English', exact: true }).click()

  const welcome = page.locator('.welcome')
  await expect(welcome).toBeVisible()
  await expect(welcome.getByRole('heading')).toHaveText('Farmers Captain')
  await expect(welcome.locator('img')).toBeVisible()
  await expect(welcome.locator('input,select,textarea')).toHaveCount(0) // asks for nothing
  await expect(welcome.getByRole('button')).toHaveCount(2)
  await expect(welcome.getByRole('button', { name: 'Start my farm' })).toBeVisible()
  await expect(welcome.getByRole('button', { name: 'Try with a demo farm' })).toBeVisible()
  // Nothing about the cloud, sync or accounts belongs here.
  await expect(welcome).not.toContainText(/cloud|sign in|account|sync|backup/i)
  // One line, and it is the reader's own words, not a raw key.
  await expect(welcome.locator('.welcome-line')).toContainText('goat')
  await expect(welcome).not.toContainText(/\bsetup\.[a-zA-Z]+\b/)
  await noHorizontalOverflow(page)

  // The whole screen fits a 360x640 phone without scrolling.
  const overflow = await page.evaluate(() => {
    const m = document.querySelector('.shell-main') as HTMLElement
    return m.scrollHeight - m.clientHeight
  })
  expect(overflow, 'the welcome must fit without scrolling at 360x640').toBeLessThanOrEqual(1)
})

test('start my farm opens the second step, which can be left again', async ({ page }) => {
  await page.goto('/')
  await page.locator('.lang-choice').getByRole('button', { name: 'English', exact: true }).click()
  await startMyFarm(page)

  // The second step is where the farm name, the language and the currency live.
  await expect(page.getByRole('heading', { name: 'Set up your farm' })).toBeVisible()
  await expect(page.getByLabel('Farm name')).toBeVisible()
  await expect(page.getByLabel('Currency')).toBeVisible()
  await expect(page.getByLabel('Language')).toBeVisible()

  // Back returns to the welcome with nothing written.
  await page.getByRole('button', { name: 'Back', exact: true }).click()
  await expect(page.locator('.welcome')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Set up your farm' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Try with a demo farm' })).toBeVisible()

  // And forward again: the form is still empty, so Start is still disabled.
  await startMyFarm(page)
  await expect(page.getByLabel('Farm name')).toHaveValue('')
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeDisabled()
})

test('the demo button on the welcome goes straight to a working farm', async ({ page }) => {
  await page.goto('/')
  await page.locator('.lang-choice').getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('button', { name: 'Try with a demo farm' }).click() // two taps from a cold link
  await expect(page.locator('#root h1').first()).toBeVisible()
  await expect(page.locator('.walk')).toBeVisible() // the guide follows the demo, as before
})

test('a brand-new phone is asked for a language before anything else, and only once', async ({ page }) => {
  await page.goto('/')
  const dialog = page.locator('.lang-choice')
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('Farmers Captain')
  await expect(page.locator('.welcome')).toHaveCount(0) // nothing behind it
  await expect(page.getByRole('heading', { name: 'Set up your farm' })).toHaveCount(0)
  await expect(page.locator('nav.tabbar')).toHaveCount(0)
  await expect(dialog.getByRole('button')).toHaveCount(2) // English and தமிழ், no third way out
  await noHorizontalOverflow(page)

  await dialog.getByRole('button', { name: 'தமிழ்', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  // The welcome is already in Tamil when it appears: the dialog ran before it.
  await expect(page.locator('.welcome').getByRole('button', { name: START_MINE_TA })).toBeVisible()
  expect(await page.evaluate(() => [localStorage.getItem('fc:lang'), localStorage.getItem('fc:langChosen')])).toEqual([
    'ta',
    '1',
  ])

  // The second step's own language field agrees with the choice, so a wrong tap on the dialog
  // has a way back that is on the path the farmer is already walking.
  await page.getByRole('button', { name: START_MINE_TA }).click()
  await expect(page.getByRole('heading', { name: SETUP_TA })).toBeVisible()
  await expect(page.locator('.field', { hasText: 'மொழி' }).locator('input[type=radio][value=ta]')).toBeChecked()

  await page.reload()
  await expect(page.locator('.welcome').getByRole('button', { name: START_MINE_TA })).toBeVisible()
  await expect(dialog).toHaveCount(0) // never asked again
})

test('a phone that already has a language stored is never asked', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('fc:lang', 'ta')) // an existing user, no fc:langChosen
  await page.goto('/')
  await expect(page.locator('.welcome').getByRole('button', { name: START_MINE_TA })).toBeVisible()
  await expect(page.locator('.lang-choice')).toHaveCount(0)
  await page.getByRole('button', { name: START_MINE_TA }).click()
  await expect(page.getByRole('heading', { name: SETUP_TA })).toBeVisible()
})

test('a worker arriving on the cloud screen is not stopped by the language dialog or the welcome', async ({ page }) => {
  await page.goto('/more/cloud')
  await expect(page.locator('.lang-choice')).toHaveCount(0)
  await expect(page.locator('.welcome')).toHaveCount(0)
  await expect(page.locator('#root h1').first()).toBeVisible()
})
