// Item 8, health schedules per species: the built-in schedule puts items on Home for a goat born 118
// days ago and a broiler batch at day 7; Done prefills the health sheet; animal and batch pages carry a
// Health plan; the Settings card edits a row (which moves the dates) and resets to the defaults.
import { addBatch, addGoat, daysAgo, expect, openBatch, saveButton, setupFarm, test } from './helpers'

const GOAT_AGE = 118 // PPR at 120 -> in 2 days; enterotoxaemia at 90 -> 28 days late; deworming at 30

test.beforeEach(async ({ page }) => {
  await setupFarm(page, 'Test farm')
})

test('Home lists the default schedule items and Done clears one', async ({ page }) => {
  await addGoat(page, 'G-1', { dob: daysAgo(GOAT_AGE), entryType: 'born', entryDate: daysAgo(GOAT_AGE) })
  await addBatch(page, 'Lot 3', { entryDate: daysAgo(7), count: '200' })

  await page.goto('/')
  const due = page.locator('.card', { hasText: 'Health due' })
  await expect(due).toContainText('Health due (5)') // PPR, enterotoxaemia, deworming, ND Lasota, IBD
  // Item 13: the card is the two most urgent items and a count, not the whole list — seventeen
  // rows on the demo farm pushed everything else off the morning screen. The two most overdue
  // (deworming at day 30, enterotoxaemia at day 90) are what a 118-day-old goat leads with.
  await expect(due.locator('li')).toHaveCount(2)
  await expect(due).toContainText(/G-1 · Deworming[\s\S]*88 days late/)
  await expect(due).toContainText(/G-1 · Enterotoxaemia[\s\S]*28 days late[\s\S]*Vaccine/)
  await expect(due).not.toContainText('PPR')

  // The count opens the rest in place; the meta line is two lines since item 12: how late it is
  // leads, then the kind and the date.
  await due.getByRole('button', { name: 'Show all (5)' }).click()
  await expect(due.locator('li')).toHaveCount(5)
  await expect(due).toContainText(/G-1 · PPR[\s\S]*in 2 days[\s\S]*Vaccine/)
  await expect(due).toContainText(/G-1 · Enterotoxaemia[\s\S]*days late/)
  await expect(due).toContainText(/Lot 3 · ND Lasota[\s\S]*Today[\s\S]*Vaccine/)

  // Done on PPR opens the full-screen health page (item 12), prefilled with the item, its type
  // and its repeat, carried through the router state.
  await due.locator('li', { hasText: 'PPR' }).getByRole('button', { name: 'Done' }).click()
  await page.waitForURL(/\/health\/animal\/[^/]+$/)
  const form = page.locator('.form-page')
  await expect(form.getByLabel('Medicine / vaccine')).toHaveValue('PPR')
  await expect(form.getByRole('radio', { name: 'Vaccine' })).toBeChecked() // the kind, as segments
  await expect(form.getByLabel(/^Repeat in/)).toHaveValue('365')
  await saveButton(form).click()
  await page.waitForURL(/\/$/)
  await expect(due).toContainText('Health due (4)')
  await due.getByRole('button', { name: 'Show all (4)' }).click() // the whole list, not just the two shown
  await expect(due).not.toContainText('PPR')
})

test('animal and batch pages show the Health plan for the next 60 days', async ({ page }) => {
  const goat = await addGoat(page, 'G-1', { dob: daysAgo(GOAT_AGE), entryType: 'born', entryDate: daysAgo(GOAT_AGE) })
  await addBatch(page, 'Lot 3', { entryDate: daysAgo(7), count: '200' })

  await page.goto(goat)
  const plan = page.locator('.plan-card')
  await expect(plan).toContainText('Health plan')
  await expect(plan).toContainText('Next 60 days')
  await expect(plan).toContainText('Enterotoxaemia')
  await expect(plan).toContainText('Deworming')
  await expect(plan).toContainText('PPR') // due in 2 days, inside the window
  await expect(plan.locator('li', { hasText: 'Enterotoxaemia' })).toContainText('28 days late')
  await expect(plan.locator('li').first().getByRole('button', { name: 'Log' })).toBeVisible()

  await openBatch(page, 'Lot 3')
  const bplan = page.locator('.plan-card')
  await expect(bplan).toContainText(/ND Lasota[\s\S]*Today/)
  await expect(bplan).toContainText('IBD')
  await expect(bplan).toContainText('ND booster')
})

test('the Settings card edits a row, the plan follows, and Reset restores the defaults', async ({ page }) => {
  const goat = await addGoat(page, 'G-1', { dob: daysAgo(GOAT_AGE), entryType: 'born', entryDate: daysAgo(GOAT_AGE) })

  await page.goto('/more/settings')
  const card = page.locator('.sched-card')
  await expect(card).toContainText('Health schedules')
  await expect(card).toContainText("Starting points, edit to match your vet's advice.")
  await expect(card).toContainText('Goat')
  await expect(card).toContainText('Chicken')
  await expect(card.getByRole('button', { name: 'Reset to defaults' })).toHaveCount(0)

  await card.locator('.sched-row', { hasText: 'Enterotoxaemia' }).first().getByRole('button', { name: 'Edit' }).click()
  await page.waitForURL(/\/more\/settings\/schedule\/[^/]+$/)
  await page.getByLabel('First due (days)').fill('110')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.waitForURL(/\/more\/settings$/)
  await expect(card.locator('.sched-row', { hasText: 'Enterotoxaemia' }).first()).toContainText(
    'Vaccine · first at day 110 from birth · every 180 days',
  )
  await expect(card.getByRole('button', { name: 'Reset to defaults' })).toBeVisible()

  // The goat's plan moved from 28 days late (day 90) to 8 days late (day 110).
  await page.goto(goat)
  await expect(page.locator('.plan-card li', { hasText: 'Enterotoxaemia' })).toContainText('8 days late')

  await page.goto('/more/settings')
  await card.getByRole('button', { name: 'Reset to defaults' }).click() // confirm() accepted by the fixture
  await expect(card.locator('.sched-row', { hasText: 'Enterotoxaemia' }).first()).toContainText(
    'first at day 90 from birth',
  )
  await expect(card.getByRole('button', { name: 'Reset to defaults' })).toHaveCount(0)
})
