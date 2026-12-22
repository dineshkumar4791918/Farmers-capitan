// Backlog item 21, the wide layout (viewport >= 900px): side navigation instead of the tab bar,
// a list beside the chosen item, sheets as dialogs, Home in columns, Reports with tables. Runs in
// the desktop-chromium project (playwright.config.ts) at 1440 by 900, on the demo farm.
//
// The document never scrolls (app shell), so "no sideways scroll" is asked of the boxes that do
// scroll as well. Pages load lazily: every visit waits for something the page itself draws.

import {
  test,
  expect,
  addProduct,
  asWorker,
  chooseLanguage,
  dismissWalkthrough,
  field,
  fill,
  makeBatch,
  noHorizontalOverflow,
  saveForm,
  sellProduct,
  tile,
} from './helpers'
import type { Locator, Page } from '@playwright/test'
import { SELECTORS, wrapProbe, type Finding } from './wrap-probe'

type Lang = 'en' | 'ta'

const WIDTHS = [900, 1440]
const ROUTES = ['/', '/animals', '/log', '/feed', '/more/reports', '/animals/new']

/** The demo farm's ids (src/db/demo.ts), the same in both languages. */
const GOAT = '/animals/demo-goat-2'
const BATCH = '/batches/demo-batch-1'

// An action button stacks its icon over its label, so it is two lines tall by design: there the
// label is what must stay on one.
const DETAIL_PROBE = wrapProbe([
  ...SELECTORS.map(([kind, sel]): [string, string] => [kind, sel === '.btn' ? '.btn:not(.action-grid .btn)' : sel]),
  ['action label', '.action-grid .btn > .u-1line'],
])

const PAPER = { light: 'rgb(241, 244, 236)', dark: 'rgb(11, 26, 17)' }

const DEMO_BUTTON = { en: 'Try with a demo farm', ta: 'மாதிரி பண்ணையுடன் முயற்சி' }

async function demoFarm(page: Page, lang: Lang = 'en'): Promise<void> {
  await page.goto('/')
  await chooseLanguage(page, lang)
  await page.getByRole('button', { name: DEMO_BUTTON[lang] }).click()
  await expect(page.locator('#root h1').first()).toBeVisible()
  await dismissWalkthrough(page)
}

/** Goes to a route and waits until its lazy page has drawn. */
async function visit(page: Page, route: string): Promise<void> {
  await page.goto(route)
  await expect(page.locator('.shell-main h1').first()).toBeVisible()
  // The wide list opens its first row by itself; the page is not settled until that item is drawn.
  if (route === '/animals') {
    await page.waitForURL(/\/animals\/[^/]+$/)
    await expect(page.locator('.split-detail h1')).toBeVisible()
  }
  if (route === '/more/reports') await expect(page.getByRole('table').first()).toBeVisible()
}

/** Neither the document nor any of the boxes that scroll up and down may also scroll sideways. */
async function noSideScroll(page: Page, width: number, where: string): Promise<void> {
  await noHorizontalOverflow(page, width)
  const wider = await page.evaluate(() =>
    [...document.querySelectorAll('.shell-main, .split-list, .split-detail, .sidenav, .sheet')]
      .filter((el) => el.scrollWidth > el.clientWidth + 1)
      .map((el) => `${el.className}: ${el.scrollWidth} in ${el.clientWidth}`),
  )
  expect(wider, `sideways scroll at ${width} on ${where}`).toEqual([])
}

/** The current entry carries the accent bar; the others have none. */
async function currentIsMarked(page: Page, href: string): Promise<void> {
  const current = page.locator('.sidenav a[aria-current="page"]')
  await expect(current).toHaveCount(1)
  await expect(current).toHaveAttribute('href', href)
  await expect(current).toHaveCSS('box-shadow', /inset/)
  await expect(page.locator('.sidenav nav a:not([aria-current])').first()).toHaveCSS('box-shadow', 'none')
}

/** The sheet on screen is a dialog in the middle of the window, not a bar along its foot. */
async function isDialog(page: Page, width: number): Promise<void> {
  const sheet = page.locator('.sheet')
  await expect(sheet).toBeVisible()
  // Polled: the sheet slides in.
  await expect(async () => {
    const box = (await sheet.boundingBox())!
    expect(Math.abs(box.x + box.width / 2 - width / 2), 'centred across').toBeLessThanOrEqual(2)
    expect(Math.abs(box.y + box.height / 2 - 450), 'centred down').toBeLessThanOrEqual(2)
    expect(box.width).toBeLessThanOrEqual(560)
  }).toPass({ timeout: 5000 })
}

for (const lang of ['en', 'ta'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`${lang}, ${colorScheme}`, () => {
      test.use({ colorScheme })

      test('side navigation, split, columns, tables and dialog', async ({ page }) => {
        test.slow() // two widths × six routes and a dialog in one test
        await demoFarm(page, lang)
        // --bg of the theme (src/styles.tokens.css): the variants really are two themes.
        await expect(page.locator('body')).toHaveCSS('background-color', PAPER[colorScheme])

        for (const width of WIDTHS) {
          await page.setViewportSize({ width, height: 900 })
          for (const route of ROUTES) {
            await visit(page, route)
            await expect(page.locator('.sidenav')).toBeVisible()
            await expect(page.locator('.tabbar')).toHaveCount(0)
            await noSideScroll(page, width, route)
          }
        }

        await visit(page, '/')
        await currentIsMarked(page, '/')
        const home = (await page.locator('.shell-main .home-page').boundingBox())!
        expect(home.width).toBeGreaterThan(640)
        expect(await page.evaluate(wrapProbe([['side entry', '.sidenav a > span, .sidenav a.btn']]))).toEqual([])
        for (const entry of await page.locator('.sidenav nav a').all())
          expect((await entry.boundingBox())!.height, 'one line').toBeLessThanOrEqual(48)

        await visit(page, '/animals')
        await expect(page.locator('.split-list')).toBeVisible()
        await expect(page.locator('.split-detail')).toBeVisible()

        await visit(page, '/animals/new')
        await expect(page.locator('.sidenav')).toBeVisible()
        expect((await page.locator('.form-page').boundingBox())!.width).toBe(640)

        await visit(page, '/more/reports')
        await currentIsMarked(page, '/more/reports')
        expect(await page.getByRole('table').count()).toBeGreaterThanOrEqual(2)

        await visit(page, '/log?mode=output')
        await page.locator('.list li', { hasText: 'G-02' }).click()
        await isDialog(page, 1440)
        expect((await page.locator('.sheet').boundingBox())!.x).toBeGreaterThan(300)
        await noSideScroll(page, 1440, 'the output dialog')
        await page.setViewportSize({ width: 900, height: 900 })
        await isDialog(page, 900)
        await noSideScroll(page, 900, 'the output dialog')
        await page.keyboard.press('Escape')
        await expect(page.locator('.sheet')).toHaveCount(0)
      })
    })
  }

  // The narrowest wide screen, where the list and the item have the least room (theme-independent).
  test(`detail pages at 900 neither scroll sideways nor wrap a label, ${lang}`, async ({ page }) => {
    await demoFarm(page, lang)
    await page.setViewportSize({ width: 900, height: 900 })
    for (const route of [GOAT, BATCH]) {
      await visit(page, route)
      await expect(page.locator('.split-detail h1')).toBeVisible()
      await noSideScroll(page, 900, route)
      await expect(page.locator('.action-grid .btn > .u-1line').first()).toBeVisible()
      const found = (await page.evaluate(DETAIL_PROBE)) as Finding[]
      expect(found, `one-line rule broken on ${route}`).toEqual([])
    }
  })
}

const PANEER = '/products/demo-product-paneer'

for (const lang of ['en', 'ta'] as const) {
  // Item 22. The demo farm makes paneer.
  test(`Products is in the side navigation with Feed; the product form, Make a batch and a sale work; batches are a table, ${lang}`, async ({
    page,
  }) => {
    test.slow()
    await demoFarm(page, lang)
    await expect(page.locator('.sidenav a[href="/feed"]')).toHaveCount(1)
    await page.locator('.sidenav a[href="/products"]').click()
    await page.waitForURL(/\/products$/)
    await currentIsMarked(page, '/products')

    await addProduct(page, { name: 'Ghee', unit: 'litre', from: 'milk', salePrice: '700', rawPrice: '60' })
    await noSideScroll(page, 1440, 'Products')

    await visit(page, PANEER)
    const batches = page.getByRole('table')
    await expect(batches.locator('tbody tr')).toHaveCount(7)
    await noSideScroll(page, 1440, 'the product page')

    // Same as last time: the milk and the firewood are there, without what was paid.
    await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
    await expect(page.locator('.form-page .batch-row')).toHaveCount(2)
    expect((await page.locator('.form-page').boundingBox())!.width).toBe(640)
    await fill(page.locator('.batch-row').nth(1), /Amount paid|கொடுத்த தொகை/, '5')
    await makeBatch(page, [], '1')
    await noSideScroll(page, 1440, 'Make a batch')
    await saveForm(page)
    await expect(batches.locator('tbody tr')).toHaveCount(8)

    // The demo leaves half a kilo; the new batch makes it one and a half.
    await sellProduct(page, '1')
    await expect(tile(page, /In stock|இருப்பில் உள்ளது/).locator('.value')).toHaveText(/^0\.5 /)
    await noSideScroll(page, 1440, 'the product page')
  })
}

/** The border colour of an element, with the mouse away from it and then over it. */
async function borderColours(page: Page, target: Locator): Promise<{ away: string; over: string }> {
  await expect(target).toBeVisible()
  const colour = () => target.evaluate((el) => getComputedStyle(el).borderTopColor)
  await page.mouse.move(0, 0)
  const away = await colour()
  await target.hover()
  expect(await target.evaluate((el) => el.matches(':hover'))).toBe(true)
  return { away, over: await colour() }
}

test('the mouse greys the border of a plain control, never of a chosen or coloured one', async ({ page }) => {
  await demoFarm(page)
  const keeps = async (what: string, target: Locator) => {
    const { away, over } = await borderColours(page, target)
    expect(over, `${what} keeps its border`).toBe(away)
  }
  await keeps('a ghost button', page.locator('.shell-main .btn.ghost').first())
  await visit(page, '/animals/new')
  await keeps('the chosen tile', page.locator('.choice-tiles label:has(input:checked)').first())
  await keeps('Save', page.locator('.form-bar .btn.primary'))
  const plain = await borderColours(page, page.locator('.choice-tiles label:not(:has(input:checked))').first())
  expect(plain.over).not.toBe(plain.away)
  await visit(page, '/more/reports')
  await keeps('the chosen chip', page.locator('.chip.on'))
})

test('Enter saves the feed form on the Log page', async ({ page }) => {
  await demoFarm(page)
  await visit(page, '/log')
  await page.locator('.list li', { hasText: 'G-02' }).click()
  const quantity = field(page, 'Quantity')
  await quantity.fill('2')
  await quantity.press('Enter')
  await expect(page.locator('.toast')).toBeVisible()
  await expect(quantity).toHaveCount(0)
})

test('a window resized across 900 keeps the open sheet and what was typed', async ({ page }) => {
  await demoFarm(page)
  await visit(page, GOAT)
  await page.getByRole('button', { name: 'Log weight' }).click()
  const weight = field(page.locator('.sheet'), 'Weight (kg)')
  await weight.fill('31.5')

  await page.setViewportSize({ width: 600, height: 900 })
  await expect(page.locator('.sidenav')).toHaveCount(0)
  await expect(weight).toHaveValue('31.5')

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(page.locator('.sidenav')).toBeVisible()
  await expect(weight).toHaveValue('31.5')
})

test('a worker has no money entries and no reports', async ({ page }) => {
  await demoFarm(page)
  await expect(page.locator('.sidenav a[href="/more/reports"]')).toHaveCount(1)
  await expect(page.locator('.sidenav a[href="/more/expenses"]')).toHaveCount(1)

  await asWorker(page)
  await expect(page.locator('.sidenav a[href="/more/settings"]')).toBeVisible()
  await expect(page.locator('.sidenav a[href="/more/reports"]')).toHaveCount(0)
  await expect(page.locator('.sidenav a[href="/more/expenses"]')).toHaveCount(0)

  await page.goto('/more/reports')
  await page.waitForURL((url) => url.pathname === '/')
  await expect(page.getByRole('table')).toHaveCount(0)
})

test('with no farm there is no side navigation', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.lang-choice')).toBeVisible()
  await expect(page.locator('.sidenav')).toHaveCount(0)
  await chooseLanguage(page)
  await expect(page.getByRole('heading', { name: 'Farmers Captain' })).toBeVisible()
  await expect(page.locator('.sidenav')).toHaveCount(0)
})

test('narrowed to a phone, the tab bar is back', async ({ page }) => {
  await demoFarm(page)
  await expect(page.locator('.sidenav')).toBeVisible()
  await page.setViewportSize({ width: 360, height: 740 })
  await expect(page.locator('.tabbar')).toBeVisible()
  await expect(page.locator('.sidenav')).toHaveCount(0)
})
