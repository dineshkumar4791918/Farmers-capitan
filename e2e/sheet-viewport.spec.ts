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
          .filter({ has: page.getByRole('button', { name: 'Add', exact: true }) })
          .first()
          .getByRole('button', { name: 'Add', exact: true })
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
