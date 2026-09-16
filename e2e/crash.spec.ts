// Item 10, the error boundary. Runs in the `dev-crash` project only: `?crash=1` on the animal page throws
// inside render in development builds (src/pages/AnimalDetail.tsx) and is compiled out of production.
import fs from 'node:fs'
import {
  CRASH_CONSOLE_ALLOW,
  addGoat,
  bodyText,
  expect,
  noHorizontalOverflow,
  setLanguage,
  setupFarm,
  sheet,
  test,
} from './helpers'

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string

test.use({ allowedErrors: CRASH_CONSOLE_ALLOW })

test('a render crash shows the boundary, the report is redacted, Go Home works with data intact', async ({
  page,
  context,
  baseURL,
  noConsoleErrors,
}) => {
  await setupFarm(page, 'Hill farm')
  const goat = await addGoat(page, 'G-1', { entryDate: '2026-08-01', purchasePrice: '6000' })

  await page.goto(goat + '?crash=1')
  const crash = page.locator('.crash-card')
  await expect(crash).toBeVisible()
  await expect(crash).toContainText('Something went wrong')
  await expect(crash).toContainText('Your data is safe. Nothing you logged is lost.')
  await expect(page.locator('nav.tabbar')).toBeVisible()
  await expect(page.locator('nav.tabbar a')).toHaveCount(5)
  await noHorizontalOverflow(page)
  expect(
    noConsoleErrors.some((e) => /Crash test/.test(e)),
    'the deliberate error was logged',
  ).toBe(true)

  // Report a problem from the boundary: the message and version, with the goat and farm names redacted.
  await crash.getByRole('button', { name: 'Report a problem' }).click()
  const sh = sheet(page)
  await expect(sh).toContainText(`This will send 1 error(s), app v${VERSION}`)
  const pre = sh.getByTestId('report-body')
  await expect(pre).toContainText('Message: Crash test on [name] at [name]')
  await expect(pre).toContainText(`Version: ${VERSION}`)
  await expect(pre).toContainText(/Errors recorded: [1-9]/)
  await expect(pre).toContainText(`Screen: ${goat}`)
  await expect(pre).not.toContainText('G-1')
  await expect(pre).not.toContainText('Hill farm')
  await noHorizontalOverflow(page)
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
  await sh.getByRole('button', { name: 'Copy' }).click()
  await expect(page.locator('.toast')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Crash test on [name]')
  await sh.getByRole('button', { name: 'Cancel' }).click()
  await expect(sh).toHaveCount(0)

  // Go Home resets the boundary; the goat is still there and its page renders without the switch.
  await crash.getByRole('button', { name: 'Go Home' }).click()
  await expect(page.locator('h1')).toHaveText('Hill farm')
  await expect(page.locator('.crash-card')).toHaveCount(0)
  await page.goto('/animals')
  await expect(page.locator('.list li', { hasText: 'G-1' })).toBeVisible()
  await page.goto(goat)
  await expect(page.locator('h1')).toHaveText('G-1')
  await expect(page.locator('.crash-card')).toHaveCount(0)

  // The More screen's row lists the same recorded error.
  await page.goto('/more')
  await page.getByRole('button', { name: 'Report a problem' }).click()
  await expect(sh.getByTestId('report-body')).toContainText('Crash test on [name]')
  await sh.getByRole('button', { name: 'Cancel' }).click()
  await expect(sh).toHaveCount(0)
})

test('the boundary and its report sheet render in Tamil', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  const goat = await addGoat(page, 'G-1', { entryDate: '2026-08-01', purchasePrice: '6000' })
  await setLanguage(page, 'ta')
  await page.goto(goat + '?crash=1')
  await expect(page.locator('.crash-card')).toBeVisible()
  const body = await bodyText(page)
  expect(body).toContain('ஏதோ தவறு நடந்துவிட்டது') // Something went wrong
  expect(body).toContain('உங்கள் தரவு பாதுகாப்பாக உள்ளது') // Your data is safe
  await noHorizontalOverflow(page)
  await page.getByRole('button', { name: 'பிரச்சனையைத் தெரிவி' }).click() // Report a problem
  await expect(sheet(page)).toContainText('அனுப்பு என்பதைத் தட்டும் வரை') // Nothing is sent until you tap Send
  await expect(sheet(page).locator('a.btn.primary')).toHaveText('மின்னஞ்சலில் அனுப்பு') // Send by email
  await noHorizontalOverflow(page)
  await page.keyboard.press('Escape') // the sheet closes on Escape
  await expect(sheet(page)).toHaveCount(0)
  await page.getByRole('button', { name: 'முகப்புக்குச் செல்' }).click() // Go Home
  await expect(page.locator('h1')).toHaveText('Hill farm')
})
