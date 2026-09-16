// Item 10, report a problem from the More screen against the production build: the row, the empty
// sheet, the mailto subject, Copy; and the dev-only crash switch is inert in this build.
import fs from 'node:fs'
import { addGoat, bodyText, expect, noHorizontalOverflow, setupFarm, sheet, test } from './helpers'

const VERSION = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version as string

test('More has the row; the sheet shows what would be sent, mails it, or copies it', async ({
  page,
  context,
  baseURL,
}) => {
  await setupFarm(page, 'Hill farm')
  const goat = await addGoat(page, 'G-1', { entryDate: '2026-08-01', purchasePrice: '6000' })

  await page.goto('/more')
  const body = await bodyText(page)
  expect(body).toMatch(/Send feedback.*Report a problem/) // below Send feedback
  expect(body).toContain(`v${VERSION}`)
  await page.getByRole('button', { name: 'Report a problem' }).click()
  const sh = sheet(page)
  await expect(sh.locator('h2')).toHaveText('Report a problem')
  await expect(sh).toContainText('No errors recorded on this phone.')
  await expect(sh).toContainText('Nothing is sent until you tap Send.')
  const pre = sh.getByTestId('report-body')
  await expect(pre).toContainText('Farmers Captain problem report')
  await expect(pre).toContainText('Errors recorded: 0')
  await expect(pre).toContainText(`Version: ${VERSION}`)
  await expect(pre).not.toContainText(/G-1|Hill farm/)
  const mailto = await sh.locator('a.btn.primary', { hasText: 'Send by email' }).getAttribute('href')
  expect(mailto).toMatch(
    new RegExp(
      '^mailto:[^?]+@[^?]+\\?subject=' +
        encodeURIComponent(`Farmers Captain problem report v${VERSION}`).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') +
        '&body=',
    ),
  )
  await expect(sh.getByRole('button', { name: 'Copy' })).toHaveCount(1)
  await expect(sh.getByRole('button', { name: 'Cancel' })).toHaveCount(1)
  await noHorizontalOverflow(page)

  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: baseURL })
  await sh.getByRole('button', { name: 'Copy' }).click()
  await expect(page.locator('.toast')).toHaveText('Copied.')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`Version: ${VERSION}`)
  await sh.getByRole('button', { name: 'Cancel' }).click()
  await expect(sh).toHaveCount(0)

  // The production build has no crash switch: the animal page renders as usual.
  await page.goto(goat + '?crash=1')
  await expect(page.locator('h1')).toHaveText('G-1')
  await expect(page.locator('.crash-card')).toHaveCount(0)
})
