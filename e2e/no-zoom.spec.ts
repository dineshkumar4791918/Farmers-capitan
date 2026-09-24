// Backlog item 14, faults 2 and 4, which are one fault: iOS Safari zooms the visual viewport to
// any focused form control whose computed font-size is under 16 px, and that zoom is what pushed
// the Animals title right, ran the search box past the right edge and cut "-₹6,0" off the row.
// Item 12 pinned `.field` controls to 17 px for exactly this reason, but the search box is styled
// as a chip at 15 px and was never a `.field` control, so it was missed.
//
// This guard is the fix that cannot be missed again: it walks every route, opens every bottom
// sheet and every form page, and fails with a list of every control — input, select, textarea or
// contenteditable — whose computed font-size is under 16 px, named by route and selector.
//
// Why 16 exactly: WebKit's `TextAutoSizing`/focus-zoom heuristic compares the computed font-size
// of the focused control against 16 px (the default `font: -apple-system-body`-ish threshold) and
// scales the visual viewport up until the text would be 16 px on screen. At 16 px or above it
// does nothing. The threshold is on the COMPUTED size, so a control that must look smaller can
// still declare 16 px and shrink visually with a transform; see styles.css for the rule.

import { test, expect, chooseLanguage, daysAgo, dismissWalkthrough, setFarmValue } from './helpers'
import type { Page } from '@playwright/test'

const MIN_PX = 16

/** Routes that need no data beyond the demo farm. */
const ROUTES = [
  '/',
  '/animals',
  '/animals/new',
  '/batches/new',
  '/log',
  '/log?mode=today',
  '/feed',
  '/feed/item/new',
  '/feed/ration/new',
  '/more',
  '/more/settings',
  '/more/settings/schedule/new',
  '/more/reports',
  '/more/pens',
  '/more/expenses',
  '/more/expenses/new',
  '/more/backup',
  '/more/cloud',
  '/more/privacy',
]

interface Offender {
  selector: string
  size: number
  text: string
}

/**
 * Runs in the page: every control that can take focus, with its computed font-size. A control
 * that cannot be reached — `display: none`, `visibility: hidden`, `type="hidden"` — cannot be
 * focused and cannot trigger the zoom, so it is left out; a visually hidden but focusable one
 * (the photo field's file input) is kept in.
 */
const PROBE = `(() => {
  const out = []
  for (const el of document.querySelectorAll('input, select, textarea, [contenteditable]')) {
    if (el.matches('[contenteditable="false"]')) continue
    if (el.tagName === 'INPUT' && el.type === 'hidden') continue
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden') continue
    const size = parseFloat(cs.fontSize)
    if (!(size > 0)) continue
    const cls = el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : ''
    const type = el.tagName === 'INPUT' ? '[type=' + el.type + ']' : ''
    const named = el.getAttribute('aria-label') || el.getAttribute('placeholder') || ''
    const label = el.closest('label.field')
    const labelText = label ? (label.querySelector('span')?.textContent || '').trim() : ''
    out.push({
      selector: el.tagName.toLowerCase() + type + cls,
      size,
      text: (named || labelText).slice(0, 30),
    })
  }
  return out
})()`

/** Measures every control now on screen and records the ones under the threshold. */
async function scan(page: Page, where: string, found: string[], seen: Set<string>): Promise<number> {
  const controls = (await page.evaluate(PROBE)) as Offender[]
  for (const c of controls) {
    if (c.size >= MIN_PX) continue
    const key = `${c.selector}|${c.text}`
    if (seen.has(key)) continue
    seen.add(key)
    found.push(`${where} — ${c.selector}${c.text ? ` ("${c.text}")` : ''}: ${c.size}px, under ${MIN_PX}px`)
  }
  return controls.length
}

/** The demo farm, in English, with the first-run dialogs out of the way. */
async function demoFarm(page: Page): Promise<void> {
  await page.goto('/')
  await chooseLanguage(page, 'en')
  await page.getByRole('button', { name: 'Try with a demo farm' }).click()
  await expect(page.locator('#root h1').first()).toBeVisible()
  await dismissWalkthrough(page)
}

/**
 * A bottom sheet worth opening: where it lives, how it opens, and the title it opens with. The
 * title is asserted, so a flow that rots fails the guard loudly instead of quietly measuring
 * nothing — the sheets are where the keypad-bound controls are, so silence here would be a lie.
 */
interface SheetCase {
  name: string
  open: (page: Page) => Promise<void>
}

const SHEETS: SheetCase[] = [
  {
    name: '/more/pens Add pen',
    open: async (page) => {
      await page.goto('/more/pens')
      await page.getByRole('button', { name: 'Add pen' }).click()
    },
  },
  {
    name: '/feed Add purchase',
    open: async (page) => {
      await page.goto('/feed')
      await page
        .locator('.card')
        .filter({ has: page.getByRole('button', { name: 'Buy', exact: true }) })
        .first()
        .getByRole('button', { name: 'Buy', exact: true })
        .click()
    },
  },
  {
    name: '/more Send feedback',
    open: async (page) => {
      await page.goto('/more')
      await page.getByRole('button', { name: 'Send feedback' }).click()
    },
  },
  {
    name: '/more/settings growth curve',
    open: async (page) => {
      await page.goto('/more/settings')
      await page.getByRole('button', { name: 'New curve' }).click()
    },
  },
  {
    name: 'animal Log weight',
    open: async (page) => {
      await openFirstAnimal(page)
      await page.getByRole('button', { name: 'Log weight' }).click()
    },
  },
  {
    name: 'animal Move pen',
    open: async (page) => {
      await openFirstAnimal(page)
      await page.getByRole('button', { name: 'Move pen' }).click()
    },
  },
  {
    name: 'animal Exit animal',
    open: async (page) => {
      await openFirstAnimal(page)
      await page.getByRole('button', { name: 'Exit animal' }).click()
    },
  },
  {
    name: 'batch Record deaths',
    open: async (page) => {
      await openFirstBatch(page)
      await page.getByRole('button', { name: 'Record deaths' }).click()
    },
  },
  {
    name: 'batch Log weight',
    open: async (page) => {
      await openFirstBatch(page)
      await page.getByRole('button', { name: 'Log weight' }).click()
    },
  },
  {
    // The owner's fault 1 came from this exact sheet. The demo farm's goat rate is entered
    // today, so the banner that opens it is back-dated through the database first, the way
    // sell-signal.spec.ts does it.
    name: 'Home Update rate',
    open: async (page) => {
      await page.goto('/')
      await setFarmValue(page, ['marketRates', 'goat', 'enteredOn'], daysAgo(40))
      await page.goto('/animals')
      await page.goto('/')
      await page.getByRole('button', { name: /^(Update rate|Set market rate)$/ }).click()
    },
  },
]

async function openFirstAnimal(page: Page): Promise<void> {
  await page.goto('/animals')
  await page.locator('.list li').first().click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
}

async function openFirstBatch(page: Page): Promise<void> {
  await page.goto('/animals')
  await page.getByRole('tab', { name: 'Batches' }).click()
  await page.locator('.list li').first().click()
  await page.waitForURL(/\/batches\/(?!new)[^/]+$/)
}

test('no control anywhere in the app is under 16px, so iOS never zooms on focus', async ({ page }) => {
  test.slow() // every route plus every sheet in one pass
  await demoFarm(page)

  const found: string[] = []
  const seen = new Set<string>()
  let measured = 0

  for (const route of ROUTES) {
    await page.goto(route)
    await expect(page.locator('#root h1, #root h2').first()).toBeVisible()
    measured += await scan(page, route, found, seen)
  }

  // The two pages whose path carries an id, so they cannot sit in ROUTES. The batch page is the
  // only home of `.day-input`, the sale calculator's day box, which no other route shows.
  await openFirstAnimal(page)
  measured += await scan(page, '/animals/:id', found, seen)
  await openFirstBatch(page)
  measured += await scan(page, '/batches/:id', found, seen)

  for (const c of SHEETS) {
    await c.open(page)
    await expect(page.locator('.sheet'), `${c.name} did not open a sheet`).toBeVisible()
    measured += await scan(page, c.name, found, seen)
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
  }

  expect(measured, 'the walk must actually reach some controls').toBeGreaterThan(40)
  expect(
    found,
    `controls under ${MIN_PX}px — iOS Safari zooms the page when one takes focus:\n${found.join('\n')}`,
  ).toEqual([])
})

/**
 * The same guard in Tamil. Nothing in the stylesheet sizes a control by language, so this is a
 * cheap sweep of the routes only; it exists so a future Tamil-only rule cannot reintroduce the
 * fault on half the app's users.
 */
test('no control is under 16px in Tamil either', async ({ page }) => {
  test.slow()
  await page.goto('/')
  await chooseLanguage(page, 'ta')
  await page.getByRole('button', { name: 'மாதிரி பண்ணையுடன் முயற்சி' }).click()
  await expect(page.locator('#root h1').first()).toBeVisible()
  await dismissWalkthrough(page)

  const found: string[] = []
  const seen = new Set<string>()
  for (const route of ROUTES) {
    await page.goto(route)
    await expect(page.locator('#root h1, #root h2').first()).toBeVisible()
    await scan(page, route, found, seen)
  }
  expect(found, `controls under ${MIN_PX}px in Tamil:\n${found.join('\n')}`).toEqual([])
})

/**
 * Fault 2 as the owner saw it: with a control focused, no route may scroll sideways. The zoom is
 * what caused it on the phone, and Chromium does not zoom, so this cannot reproduce the iPhone
 * symptom; what it can prove is the other half — that the layout itself is sound at 360 px with a
 * field focused, so there is nothing for a zoom to expose.
 */
test('no route scrolls sideways with a control focused', async ({ page }) => {
  test.slow()
  await demoFarm(page)
  const bad: string[] = []
  for (const route of ROUTES) {
    await page.goto(route)
    await expect(page.locator('#root h1, #root h2').first()).toBeVisible()
    const controls = page.locator('input:not([type=hidden]), select, textarea')
    const n = Math.min(await controls.count(), 6)
    for (let i = 0; i < n; i++) {
      const el = controls.nth(i)
      if (!(await el.isVisible())) continue
      await el.focus().catch(() => {})
      const over = await page.evaluate(
        () =>
          Math.max(document.documentElement.scrollWidth, document.body.scrollWidth, window.innerWidth) -
          window.innerWidth,
      )
      if (over > 0) bad.push(`${route} — control #${i} focused: ${over}px of sideways scroll`)
    }
  }
  expect(bad, `sideways scroll with a control focused:\n${bad.join('\n')}`).toEqual([])
})
