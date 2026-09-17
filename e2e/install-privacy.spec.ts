// Item 10, install hint and privacy facts: the iOS Add to Home Screen card (iPhone user agent), the
// Android Install button after beforeinstallprompt, and the Privacy page in English and Tamil.
import { IPHONE_UA, expect, noHorizontalOverflow, setLanguage, setupFarm, test } from './helpers'

test.describe('iOS install hint', () => {
  test.use({ userAgent: IPHONE_UA })

  test('Safari on iPhone sees the Add to Home Screen hint until it is hidden', async ({ page }) => {
    await setupFarm(page, 'Hill farm')
    const card = page.locator('.install-card')
    await expect(card).toContainText('Install this app')
    await expect(card).toContainText(
      'On iPhone, tap Share, then Add to Home Screen. Only an installed app keeps its data if the phone is not used for a week.',
    )
    await expect(card.getByRole('button', { name: 'Install' })).toHaveCount(0) // no beforeinstallprompt on iOS
    await noHorizontalOverflow(page)
    await card.getByRole('button', { name: 'Hide' }).click()
    await expect(card).toHaveCount(0)
    await page.reload()
    await expect(page.locator('h1')).toHaveText('Hill farm')
    await expect(card).toHaveCount(0) // remembered
    expect(await page.evaluate(() => localStorage.getItem('fc:installHintDismissed'))).toBe('1')
  })
})

test('Android Chrome gets an Install button once the browser offers to install', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await expect(page.locator('.install-card')).toHaveCount(0)
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt', { cancelable: true }) as Event & {
      prompt?: () => Promise<void>
      userChoice?: Promise<{ outcome: string }>
    }
    e.prompt = () => {
      ;(window as unknown as { __prompted: boolean }).__prompted = true
      return Promise.resolve()
    }
    e.userChoice = Promise.resolve({ outcome: 'accepted' })
    window.dispatchEvent(e)
  })
  const card = page.locator('.install-card')
  await expect(card.getByRole('button', { name: 'Install' })).toBeVisible()
  await card.getByRole('button', { name: 'Install' }).click()
  await expect(card).toHaveCount(0)
  expect(await page.evaluate(() => (window as unknown as { __prompted?: boolean }).__prompted)).toBe(true)
})

test('the Privacy page states the facts in English and Tamil', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await page.goto('/more/privacy')
  await expect(page.locator('h1')).toHaveText('Privacy & data')
  const en = page.locator('#root')
  for (const needle of [
    'On this phone',
    'Mumbai region (ap-south-1',
    'never sees a price, cost, profit, purchase or expense',
    'Problem reports',
    'only when you tap Send',
    'Delete all data on this phone',
    'Deleting everything',
    'sign in first under',
  ])
    await expect(en, needle).toContainText(needle)
  await expect(en).toContainText(/Questions about your data: write to \S+@\S+/)
  await noHorizontalOverflow(page)
  await page.locator('.prose-links a', { hasText: 'Delete all data on this phone' }).click()
  await expect
    .poll(() => page.evaluate(() => document.querySelector('.shell-main')?.scrollTop ?? 0))
    .toBeGreaterThan(100) // jump link scrolls the main area to the delete card

  await setLanguage(page, 'ta')
  await page.goto('/more/privacy')
  await expect(page.locator('h1')).toContainText('தனியுரிமை')
  for (const needle of [
    'இந்த போனில்',
    'மும்பை பகுதியில் (ap-south-1',
    'பணியாளர் என்ன பார்க்கிறார்',
    'பிரச்சனை அறிக்கைகள்',
    'அனைத்தையும் நீக்குவது',
  ]) {
    await expect(en, needle).toContainText(needle)
  }
  await expect(en).not.toContainText(/\bready\.[a-zA-Z]+\b/) // no raw i18n keys
  await noHorizontalOverflow(page)
})

// The typed confirmation before wiping the phone. Tamil asks for a Tamil word: a Latin one on a
// Tamil keyboard is a real obstacle. One constant (onboard.deleteWord) feeds both the prompt and
// the check, so what is shown is exactly what is accepted.
test('the delete confirmation asks for the word of the language on screen', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  await page.goto('/more/privacy')
  const card = page.locator('#delete-phone')
  await card.getByRole('button', { name: 'Delete all data on this phone' }).click()
  await expect(card.locator('label.field span').first()).toHaveText('Type DELETE to confirm')
  const go = card.getByRole('button', { name: 'Delete', exact: true })
  await expect(go).toBeDisabled()
  await card.locator('input').fill('நீக்கு') // the Tamil word is not the English one
  await expect(go).toBeDisabled()
  await card.locator('input').fill('  delete  ') // trimmed and case-folded
  await expect(go).toBeEnabled()
  await card.getByRole('button', { name: 'Cancel' }).click()

  await setLanguage(page, 'ta')
  await page.goto('/more/privacy')
  await card.getByRole('button', { name: 'இந்தப் போனின் தரவை நீக்கு' }).click()
  await expect(card.locator('label.field span').first()).toHaveText('உறுதிப்படுத்த நீக்கு என தட்டச்சு செய்யவும்')
  const goTa = card.getByRole('button', { name: 'நீக்கு', exact: true })
  await expect(goTa).toBeDisabled()
  await card.locator('input').fill('DELETE')
  await expect(goTa).toBeDisabled()
  await card.locator('input').fill(' நீக்கு ')
  await expect(goTa).toBeEnabled()
  await goTa.click()
  // Back to the welcome (item 13 put it in front of the setup form), in Tamil, and the first-run
  // dialog does not return: the language survives the wipe. Walking on to the second step proves
  // the Tamil reaches the form too, which is what this assertion used to check directly.
  await expect(page.locator('.welcome')).toBeVisible()
  await expect(page.locator('.lang-choice')).toHaveCount(0)
  await page.getByRole('button', { name: 'என் பண்ணையைத் தொடங்கு' }).click()
  await expect(page.getByRole('heading', { name: 'உங்கள் பண்ணையை அமைக்கவும்' })).toBeVisible()
})
