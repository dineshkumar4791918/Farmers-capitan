// Backlog item 14, fault 3, as the owner hit it on the iPhone: exit an animal today and the pen
// still shows the same old count. Two goats in one pen; one is sold with today's date; the pen
// count must drop to one straight away — on the Log screen reached by the tab bar, with no page
// reload at all — and be the same on the Pens screen and after a reload.

import type { Page } from '@playwright/test'
import { addGoat, addPen, daysAgo, expect, fill, setupFarm, sheet, test, today } from './helpers'

const PEN = 'Shed A'

const tab = (page: Page, name: 'Home' | 'Animals' | 'Log' | 'Feed' | 'More') =>
  page.locator('nav.tabbar a', { hasText: new RegExp(`^${name}$`) })

const penRow = (page: Page) => page.locator('.list li', { hasText: PEN }).first()

const lineOf = async (page: Page): Promise<string> => (await penRow(page).innerText()).replace(/\s+/g, ' ').trim()

/** The Log screen's "Pen · N nos" line, reached through the tab bar (client-side, no reload). */
async function logPenLine(page: Page): Promise<string> {
  await tab(page, 'Log').click()
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()
  return lineOf(page)
}

/** The Pens screen's occupant line for the pen. */
async function pensLine(page: Page): Promise<string> {
  await page.goto('/more/pens')
  await expect(penRow(page)).toBeVisible()
  return lineOf(page)
}

/** Sells the goat on the given date through the exit sheet on its detail page. */
async function exitGoat(page: Page, path: string, date: string): Promise<void> {
  await page.goto(path)
  await page.getByRole('button', { name: 'Exit animal' }).click()
  const sh = sheet(page)
  await expect(sh).toBeVisible()
  await fill(sh, 'Date', date)
  await sh.getByRole('button', { name: 'Record exit' }).click()
  await expect(sh).toHaveCount(0)
}

test('an animal exited today leaves its pen at once, on every screen', async ({ page }) => {
  await setupFarm(page)
  await addPen(page, PEN)
  const g1 = await addGoat(page, 'G1', { entryDate: daysAgo(10), pen: PEN })
  await addGoat(page, 'G2', { entryDate: daysAgo(10), pen: PEN })

  expect(await logPenLine(page)).toContain('2 nos')
  expect(await pensLine(page)).toContain('2 occupants')

  // Exit G1 with today's date, then walk back to Log through the tab bar: no reload in between,
  // so this is the live query and the pen count together.
  await exitGoat(page, g1, today())
  expect(await logPenLine(page)).toContain('1 nos')
  // ...and the sold goat is no longer offered as a feed target of its own
  await expect(page.locator('.list li', { hasText: 'G1' })).toHaveCount(0)
  await expect(page.locator('.list li', { hasText: 'G2' })).toHaveCount(1)
  expect(await pensLine(page)).toContain('1 occupants')

  await page.reload()
  await expect(penRow(page)).toBeVisible()
  expect(await lineOf(page)).toContain('1 occupants')
  expect(await logPenLine(page)).toContain('1 nos')
})

test('a back-dated exit leaves the pen too, and the pen empties when the last one goes', async ({ page }) => {
  await setupFarm(page)
  await addPen(page, PEN)
  const g1 = await addGoat(page, 'G1', { entryDate: daysAgo(10), pen: PEN })
  const g2 = await addGoat(page, 'G2', { entryDate: daysAgo(10), pen: PEN })

  await exitGoat(page, g1, daysAgo(1))
  expect(await logPenLine(page)).toContain('1 nos')
  expect(await pensLine(page)).toContain('1 occupants')

  await exitGoat(page, g2, today())
  // An empty pen is not offered as a feed target at all.
  await tab(page, 'Log').click()
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()
  await expect(page.locator('.list li', { hasText: PEN })).toHaveCount(0)
  expect(await pensLine(page)).toContain('0 occupants')
})
