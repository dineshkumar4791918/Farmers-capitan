// Backlog item 14, fault 1: "update rate popup is not showing, until it is scrolled, similarly
// for all the bottom sheets". On the owner's iPhone the sheet opened with its handle and its
// title at the top of the screen and the ordinary Home page below them, bright and undimmed —
// the market-rate banner, the Best performer card, the Synced / Owner line — then the tab bar,
// then the keypad. The rate field was somewhere below, reachable only by scrolling inside the
// sheet.
//
// There is no iPhone here, so this drives Chromium with `window.visualViewport` replaced by a
// stub that reports what iOS reports, INCLUDING a non-zero `offsetTop` — iOS shifts the visible
// box down rather than scrolling the layout viewport when the page itself cannot scroll, which
// is this app's case (`body { overflow: hidden }`). The geometry is then checked numerically.
//
// What this proves: the arithmetic in src/lib/viewport.ts, the styles it is written into, and
// that the sheet rests on the bottom of the visible box with the backdrop covering all of it for
// every reading the API can produce. What it CANNOT prove: that iOS anchors a `position: fixed`
// element to the layout viewport the way the specification says (Chromium does, so the stub
// cannot disagree), and that iOS's own numbers match the ones stubbed here. Those two need the
// phone.

import { test, expect, chooseLanguage, daysAgo, dismissWalkthrough, setFarmValue } from './helpers'
import type { Page } from '@playwright/test'

/**
 * Replaces `window.visualViewport` with one this test drives, before any app code runs.
 * `window.keyboard(height, offsetTop)` then reports a visible box of that height starting that
 * far down, and fires the `resize` and `scroll` events iOS fires; `window.keyboard()` with no
 * arguments puts it back to the whole window, which is what closing the keyboard looks like.
 */
async function stubVisualViewport(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const bus = new EventTarget()
    const state = { height: 0, offsetTop: 0 }
    const full = () => {
      state.height = window.innerHeight
      state.offsetTop = 0
    }
    full()
    const fake = {
      get height() {
        return state.height
      },
      get width() {
        return window.innerWidth
      },
      get offsetTop() {
        return state.offsetTop
      },
      get offsetLeft() {
        return 0
      },
      get pageTop() {
        return state.offsetTop
      },
      get pageLeft() {
        return 0
      },
      get scale() {
        return 1
      },
      addEventListener: (...a: [string, EventListener]) => bus.addEventListener(...a),
      removeEventListener: (...a: [string, EventListener]) => bus.removeEventListener(...a),
      dispatchEvent: (e: Event) => bus.dispatchEvent(e),
    }
    Object.defineProperty(window, 'visualViewport', { value: fake, configurable: true })
    Object.defineProperty(window, 'keyboard', {
      configurable: true,
      value: (height?: number, offsetTop = 0) => {
        if (height === undefined) full()
        else {
          state.height = height
          state.offsetTop = offsetTop
        }
        bus.dispatchEvent(new Event('resize'))
        bus.dispatchEvent(new Event('scroll'))
      },
    })
  })
}

declare global {
  interface Window {
    keyboard: (height?: number, offsetTop?: number) => void
  }
}

/** Tells the page the keyboard is up (or, with no arguments, down) and lets React settle. */
async function keyboard(page: Page, height?: number, offsetTop = 0): Promise<void> {
  await page.evaluate(([h, o]) => window.keyboard(h ?? undefined, o), [height ?? null, offsetTop] as const)
  await page.waitForTimeout(50)
}

interface Geometry {
  visible: { top: number; bottom: number }
  back: { top: number; bottom: number; left: number; right: number }
  sheet: { top: number; bottom: number }
  firstField: { top: number; bottom: number } | null
  save: { top: number; bottom: number } | null
  inShellMain: boolean
  innerHeight: number
  /** The sheet's own box, and what is inside it: enough to say whether it hugs (fault 5). */
  hug: {
    height: number
    padTop: number
    padBottom: number
    /** Top of the first child and bottom of the last: the content the padding wraps. */
    contentTop: number
    contentBottom: number
    scrollHeight: number
    clientHeight: number
  }
}

/** Reads the overlay's real geometry out of the page, in layout-viewport pixels. */
async function geometry(page: Page): Promise<Geometry> {
  return page.evaluate(() => {
    const vv = window.visualViewport!
    const back = document.querySelector('.sheet-back')!
    const sheet = document.querySelector('.sheet')!
    const field = sheet.querySelector('label.field input, label.field select, label.field textarea')
    const buttons = [...sheet.querySelectorAll('.btn-row .btn')]
    const save = buttons[buttons.length - 1] ?? null
    const box = (el: Element | null) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        top: Math.round(r.top),
        bottom: Math.round(r.bottom),
        left: Math.round(r.left),
        right: Math.round(r.right),
      }
    }
    return {
      visible: { top: Math.round(vv.offsetTop), bottom: Math.round(vv.offsetTop + vv.height) },
      back: box(back)!,
      sheet: box(sheet)!,
      firstField: box(field),
      save: box(save),
      inShellMain: !!back.closest('.shell-main'),
      innerHeight: window.innerHeight,
      hug: (() => {
        const r = sheet.getBoundingClientRect()
        const cs = getComputedStyle(sheet)
        const kids = [...sheet.children]
        const first = kids[0].getBoundingClientRect()
        const last = kids[kids.length - 1].getBoundingClientRect()
        return {
          height: Math.round(r.height),
          padTop: Math.round(parseFloat(cs.paddingTop)),
          padBottom: Math.round(parseFloat(cs.paddingBottom)),
          contentTop: Math.round(first.top),
          contentBottom: Math.round(last.bottom),
          scrollHeight: sheet.scrollHeight,
          clientHeight: sheet.clientHeight,
        }
      })(),
    }
  })
}

/** Every rule fault 1 broke, checked against one reading of the visual viewport. */
function assertSheetIsRight(g: Geometry, where: string): void {
  // The backdrop covers all of the visible box, so the page can never show through undimmed. It
  // is allowed to be larger — the surplus is off screen — but never smaller.
  expect(g.back.top, `${where}: backdrop starts below the visible box`).toBeLessThanOrEqual(g.visible.top)
  expect(g.back.bottom, `${where}: backdrop ends above the visible box`).toBeGreaterThanOrEqual(g.visible.bottom)
  // And it covers the layout viewport too, which is where the page itself is painted.
  expect(g.back.top).toBeLessThanOrEqual(0)
  expect(g.back.bottom).toBeGreaterThanOrEqual(g.innerHeight)

  // The sheet rests on the bottom of the visible box: not on the window's bottom, which is behind
  // the keyboard, and not on the backdrop's bottom, which is now deliberately lower.
  expect(g.sheet.bottom, `${where}: sheet is not anchored to the visible box's bottom`).toBe(g.visible.bottom)
  expect(g.sheet.top, `${where}: sheet starts above the visible box`).toBeGreaterThanOrEqual(g.visible.top)

  // The first field and the action row are both on screen with nothing scrolled.
  for (const [name, r] of [
    ['first field', g.firstField],
    ['Save', g.save],
  ] as const) {
    expect(r, `${where}: no ${name} found in the sheet`).not.toBeNull()
    expect(r!.top, `${where}: ${name} is above the visible box`).toBeGreaterThanOrEqual(g.visible.top)
    expect(r!.bottom, `${where}: ${name} is below the visible box`).toBeLessThanOrEqual(g.visible.bottom)
  }

  // The overlay is not inside the app's scroller: a fixed element in a scrolling box is the iOS
  // misbehaviour that put the sheet in the page instead of over it.
  expect(g.inShellMain, `${where}: the sheet is inside .shell-main again`).toBe(false)

  // Fault 5: the sheet hugs. Its last row sits on its own bottom padding and nothing else —
  // stuck there while a tall sheet scrolls, resting there when a short one does not — so there
  // is never a band of empty sheet between Cancel/Save and the sheet's bottom edge.
  expect(g.hug.contentBottom, `${where}: empty sheet under the action row`).toBe(g.sheet.bottom - g.hug.padBottom)
  // And when the content fits, the sheet's height IS its content plus its padding.
  if (g.hug.scrollHeight <= g.hug.clientHeight) {
    expect(g.hug.height, `${where}: the sheet is taller than the content it holds`).toBe(
      g.hug.padTop + (g.hug.contentBottom - g.hug.contentTop) + g.hug.padBottom,
    )
  }
}

/**
 * Stands in for an iPhone's home indicator. Chromium reports every `env(safe-area-inset-*)` as 0,
 * so the inset the sheet reads from the device is restated here as a rule of the same specificity,
 * later in the document. The app's own `--sheet-safe: 0px` is an inline style and still beats it,
 * which is the behaviour under test: the sheet keeps the indicator clear while it rests on the
 * bottom of the screen, and drops the reservation once a keyboard is under it, because its bottom
 * edge is then the keyboard's top edge and the reservation is 34px of empty sheet.
 */
const HOME_INDICATOR = 34
/** `.sheet { padding-bottom: calc(16px + var(--sheet-safe)) }` — the 16 is the sheet's own. */
const SHEET_PAD = 16

async function simulateHomeIndicator(page: Page): Promise<void> {
  await page.addStyleTag({ content: `.sheet { --sheet-safe: ${HOME_INDICATOR}px; }` })
}

async function demoFarm(page: Page): Promise<void> {
  await page.goto('/')
  await chooseLanguage(page, 'en')
  await page.getByRole('button', { name: 'Try with a demo farm' }).click()
  await expect(page.locator('#root h1').first()).toBeVisible()
  await dismissWalkthrough(page)
}

test.beforeEach(async ({ page }) => {
  await stubVisualViewport(page)
})

test('the Update rate sheet sits on the keyboard, however iOS reports the viewport', async ({ page }) => {
  await demoFarm(page)
  await setFarmValue(page, ['marketRates', 'goat', 'enteredOn'], daysAgo(40))
  await page.goto('/')
  await page.getByRole('button', { name: /^(Update rate|Set market rate)$/ }).click()
  await expect(page.locator('.sheet')).toBeVisible()

  const h = (await geometry(page)).innerHeight

  // 1. The sheet opens first, then the field is tapped and the keyboard comes up under it. iOS
  //    leaves the visible box at the top of the window and shortens it.
  await keyboard(page, h - 320, 0)
  assertSheetIsRight(await geometry(page), 'keyboard after the sheet')

  // 2. The same keyboard, but iOS has shifted the visible box down instead of scrolling the page,
  //    which is what it does when the document cannot scroll. This is the reading the old code
  //    clamped away, and the one that produced the owner's screenshot.
  await keyboard(page, h - 320, 180)
  assertSheetIsRight(await geometry(page), 'keyboard with a shifted visible box')

  // 3. A taller keyboard (a keypad with a prediction bar) and a bigger shift.
  await keyboard(page, 360, 250)
  assertSheetIsRight(await geometry(page), 'a short visible box, shifted far down')

  // 4. The keyboard closes with the sheet still open: back to the whole window, and the backdrop
  //    goes back to the stylesheet's inset: 0 rather than keeping a stale height.
  await keyboard(page)
  const g = await geometry(page)
  expect(g.back.top).toBe(0)
  expect(g.back.bottom).toBe(g.innerHeight)
  expect(g.sheet.bottom).toBe(g.innerHeight)
  assertSheetIsRight(g, 'keyboard closed, sheet still open')
})

test('a sheet opened with the keyboard already up is sized to what is left', async ({ page }) => {
  await demoFarm(page)
  await page.goto('/more/pens')
  // The keyboard is up before the sheet exists: the first sync, on mount, has to read it.
  await keyboard(page, 380, 120)
  await page.getByRole('button', { name: 'Add pen' }).click()
  await expect(page.locator('.sheet')).toBeVisible()
  await page.waitForTimeout(50)

  const g = await geometry(page)
  assertSheetIsRight(g, 'sheet opened under a keyboard')
  // 92% of the visible box, never of the window.
  expect(g.sheet.bottom - g.sheet.top).toBeLessThanOrEqual(Math.round(380 * 0.92) + 1)
})

test('a sheet too tall for the keyboard still shows its first field and its Save', async ({ page }) => {
  await demoFarm(page)
  await page.goto('/animals')
  await page.locator('.list li').first().click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
  // Exit animal is the tallest sheet in the app: type, date, weight, basis, rate, price, note.
  await page.getByRole('button', { name: 'Exit animal' }).click()
  await expect(page.locator('.sheet')).toBeVisible()

  await keyboard(page, 330, 200)
  const g = await geometry(page)
  assertSheetIsRight(g, 'a tall sheet under a keyboard')
  // It really is taller than the room it has, so the sticky action row is what is being proved.
  const scroll = await page.locator('.sheet').evaluate((el) => ({ h: el.scrollHeight, c: el.clientHeight }))
  expect(scroll.h, 'this sheet is meant to overflow; pick a taller one if it stops').toBeGreaterThan(scroll.c)
})

test('every sheet in the app is anchored the same way', async ({ page }) => {
  await demoFarm(page)
  const cases: [string, () => Promise<void>][] = [
    [
      'Add pen',
      async () => {
        await page.goto('/more/pens')
        await page.getByRole('button', { name: 'Add pen' }).click()
      },
    ],
    [
      'Add purchase',
      async () => {
        await page.goto('/feed')
        await page
          .locator('.card')
          .filter({ has: page.getByRole('button', { name: 'Buy', exact: true }) })
          .first()
          .getByRole('button', { name: 'Buy', exact: true })
          .click()
      },
    ],
    [
      'Log weight',
      async () => {
        await page.goto('/animals')
        await page.locator('.list li').first().click()
        await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
        await page.getByRole('button', { name: 'Log weight' }).click()
      },
    ],
    [
      'Record deaths',
      async () => {
        await page.goto('/animals')
        await page.getByRole('tab', { name: 'Batches' }).click()
        await page.locator('.list li').first().click()
        await page.waitForURL(/\/batches\/(?!new)[^/]+$/)
        await page.getByRole('button', { name: 'Record deaths' }).click()
      },
    ],
  ]
  for (const [name, open] of cases) {
    await keyboard(page) // each case starts with no keyboard
    await open()
    await expect(page.locator('.sheet'), `${name} did not open a sheet`).toBeVisible()
    await keyboard(page, 400, 150)
    assertSheetIsRight(await geometry(page), name)
    await page.keyboard.press('Escape')
    await expect(page.locator('.sheet')).toHaveCount(0)
  }
})

// ---------------------------------------------------------------------------------------------
// Item 14, fault 5: "the sheet is far taller than its content". The owner's screenshot of Update
// rate with the keypad up showed the handle, the title, the line of help, the Species select, the
// Rate field and Cancel/Save in the upper part of the sheet, and under Cancel/Save a band of the
// same cream as the page — about a quarter of what was visible — running down to the keypad's
// accessory bar.
//
// The page's background is the sheet's background, so that band could have been either the sheet
// stretched too tall or the sheet hugging correctly with the backdrop ending too high and the
// undimmed page showing through. The tests above settle it: `assertSheetIsRight` measures the
// sheet's bottom edge onto the bottom of the visible box in every reading of the viewport, so
// there is no room under the sheet for the page to show through. The band was the sheet's own
// box. It came from `.sheet > .btn-row:last-child`, whose sticky offset was one home-indicator
// inset while the sheet reserved another as padding: 100px of empty sheet on an iPhone, 32px
// here, where Chromium reports every `env()` inset as 0 and the fault was therefore invisible.
// These tests restate the inset so it is visible.
// ---------------------------------------------------------------------------------------------

test('a short sheet hugs its content through every keyboard state', async ({ page }) => {
  await demoFarm(page)
  await setFarmValue(page, ['marketRates', 'goat', 'enteredOn'], daysAgo(40))
  await page.goto('/')
  await simulateHomeIndicator(page)
  await page.getByRole('button', { name: /^(Update rate|Set market rate)$/ }).click()
  await expect(page.locator('.sheet')).toBeVisible()

  // Case 1: no keyboard at all. The sheet rests on the bottom of the screen, so the home
  // indicator IS under its action row and the inset is reserved — the one place it is not dead.
  await keyboard(page) // the stub reads the window here, rather than at the init script's frame
  let g = await geometry(page)
  assertSheetIsRight(g, 'short sheet, no keyboard')
  expect(g.hug.padBottom, 'the home indicator is not kept clear when the sheet rests on it').toBe(
    SHEET_PAD + HOME_INDICATOR,
  )
  expect(g.sheet.bottom).toBe(g.innerHeight)
  const content = g.hug.contentBottom - g.hug.contentTop
  expect(g.hug.height).toBe(g.hug.padTop + content + SHEET_PAD + HOME_INDICATOR)

  // Case 2: the keyboard opens under a sheet that is already up. The sheet's bottom edge is now
  // the keyboard's top edge, the indicator reservation goes, and the height drops by exactly it.
  await keyboard(page, 420, 0)
  g = await geometry(page)
  assertSheetIsRight(g, 'short sheet, keyboard opened under it')
  expect(g.hug.padBottom, 'a keyboard is under the sheet; the indicator inset is empty sheet').toBe(SHEET_PAD)
  expect(g.hug.height).toBe(g.hug.padTop + content + SHEET_PAD)
  expect(g.sheet.bottom - g.hug.contentBottom, 'dead space under Cancel/Save').toBe(SHEET_PAD)

  // Case 3: the same keyboard with iOS shifting the visible box down instead of scrolling.
  await keyboard(page, 420, 180)
  g = await geometry(page)
  assertSheetIsRight(g, 'short sheet, keyboard with a shifted visible box')
  expect(g.hug.height).toBe(g.hug.padTop + content + SHEET_PAD)

  // Case 4: the keyboard closes with the sheet still open. Back to the bottom of the screen, and
  // the indicator is kept clear again.
  await keyboard(page)
  g = await geometry(page)
  assertSheetIsRight(g, 'short sheet, keyboard closed under it')
  expect(g.hug.padBottom).toBe(SHEET_PAD + HOME_INDICATOR)
  expect(g.hug.height).toBe(g.hug.padTop + content + SHEET_PAD + HOME_INDICATOR)
})

test('a sheet opened with the keyboard already up hugs from its first frame', async ({ page }) => {
  await demoFarm(page)
  await page.goto('/more/pens')
  await simulateHomeIndicator(page)
  await keyboard(page, 380, 120)
  await page.getByRole('button', { name: 'Add pen' }).click()
  await expect(page.locator('.sheet')).toBeVisible()
  await page.waitForTimeout(50)

  const g = await geometry(page)
  assertSheetIsRight(g, 'sheet opened under a keyboard')
  expect(g.hug.padBottom).toBe(SHEET_PAD)
  expect(g.hug.height).toBe(g.hug.padTop + (g.hug.contentBottom - g.hug.contentTop) + SHEET_PAD)
})

test('a tall sheet is capped and scrolls, with its action row on the cap', async ({ page }) => {
  await demoFarm(page)
  await page.goto('/animals')
  await page.locator('.list li').first().click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
  await simulateHomeIndicator(page)
  await page.getByRole('button', { name: 'Exit animal' }).click()
  await expect(page.locator('.sheet')).toBeVisible()

  await keyboard(page, 330, 200)
  const g = await geometry(page)
  assertSheetIsRight(g, 'tall sheet under a keyboard')
  // Capped at 92% of the VISIBLE box, and really overflowing, so the sticky row is what carries
  // Cancel and Save — and it carries them onto the sheet's own padding, nothing more.
  expect(g.hug.scrollHeight).toBeGreaterThan(g.hug.clientHeight)
  expect(g.hug.height).toBe(Math.round(330 * 0.92))
  expect(g.sheet.bottom - g.hug.contentBottom).toBe(SHEET_PAD)

  // Scrolled to the end, the row is in the same place: stuck and resting coincide, so nothing
  // jumps when the last field is reached.
  const stuck = g.save!.top
  await page.locator('.sheet').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await page.waitForTimeout(50)
  const after = await geometry(page)
  expect(after.save!.top, 'the action row jumps at the end of the scroll').toBe(stuck)
  expect(after.sheet.bottom - after.hug.contentBottom).toBe(SHEET_PAD)
})

// A tablet on its side is as wide as a laptop but its keyboard is on the screen, so its sheet is the
// phone's: at the foot, moved up by the keyboard (backlog item 21). The dialog needs a mouse
// (DIALOG_QUERY in src/lib/wide.ts; e2e/desktop.spec.ts has that half).
test.describe('a tablet, 1024 by 768', () => {
  test.use({ viewport: { width: 1024, height: 768 } })

  test('a sheet rests at the foot of the screen and rises with the keyboard', async ({ page }) => {
    await demoFarm(page)
    await page.goto('/more/pens')
    await expect(page.locator('.sidenav')).toBeVisible() // the wide layout, all the same
    await page.getByRole('button', { name: 'Add pen' }).click()
    const sheet = page.locator('.sheet')
    await expect(sheet).toBeVisible()
    await expect(sheet.locator('.handle')).toBeVisible()
    assertSheetIsRight(await geometry(page), 'no keyboard')
    const sideways = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('.shell-main, .sidenav, .sheet-back, .sheet')]
        .filter((el) => el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className),
    )
    expect(sideways, 'sideways scroll').toEqual([])
    // Centred on the window and no wider than the phone's form column.
    const box = (await sheet.boundingBox())!
    expect(box.width).toBe(640)
    expect(box.x).toBe((1024 - 640) / 2)

    await keyboard(page, 768 - 400)
    assertSheetIsRight(await geometry(page), 'the keyboard up')
    await sheet.getByLabel('Pen name').fill('Tablet pen')
    await sheet.getByRole('button', { name: 'Save', exact: true }).tap()
    await expect(sheet).toHaveCount(0)
    await expect(page.locator('.list li', { hasText: 'Tablet pen' })).toBeVisible()
  })
})
