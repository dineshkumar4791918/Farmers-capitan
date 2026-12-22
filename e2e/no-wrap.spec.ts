// Backlog item 12, the one-line rule: no button label, page title, row title or tile label may
// wrap to a second line, and nothing may be clipped without an ellipsis to say so. Ported from the
// ad-hoc wrap-check script used while item 12 was being built.
//
// Tamil is the hard case: the same label is routinely half again as long as the English one, so
// every route is walked in both languages, at the two phone widths the app is designed for.

import { test, expect, chooseLanguage, dismissWalkthrough } from './helpers'
import { PROBE, type Finding } from './wrap-probe'

const ROUTES = [
  '/',
  '/animals',
  '/animals/new',
  '/log',
  '/log?mode=today',
  '/feed',
  '/more',
  '/more/settings',
  '/more/reports',
  '/more/pens',
  '/more/expenses',
  '/more/backup',
  '/more/cloud',
  '/more/privacy',
  // Item 22: the demo farm makes paneer.
  '/products',
  '/products/new',
  '/products/demo-product-paneer',
  '/products/demo-product-paneer/edit',
  '/products/demo-product-paneer/make',
]

const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]

for (const lang of ['en', 'ta'] as const) {
  test(`nothing wraps or is clipped in ${lang === 'en' ? 'English' : 'Tamil'}`, async ({ page }) => {
    test.slow() // two viewports × 19 routes in one test
    // The language is picked on the first-run dialog, before the demo farm is seeded, so the
    // Tamil run measures the Tamil demo data (pen, feed, batch and breed names) too — seeding
    // first and switching afterwards would have left English strings in the rows.
    await page.goto('/')
    await chooseLanguage(page, lang)
    await page
      .getByRole('button', { name: lang === 'ta' ? 'மாதிரி பண்ணையுடன் முயற்சி' : 'Try with a demo farm' })
      .click()
    await expect(page.locator('#root h1').first()).toBeVisible()
    await dismissWalkthrough(page)

    const lines: string[] = []
    const seen = new Set<string>()
    for (const size of SIZES) {
      await page.setViewportSize(size)
      for (const route of ROUTES) {
        await page.goto(route)
        await expect(page.locator('#root h1, #root h2').first()).toBeVisible()
        const bad = (await page.evaluate(PROBE)) as Finding[]
        for (const f of bad) {
          const key = `${f.kind}|${f.text}|${f.why}`
          if (seen.has(key)) continue
          seen.add(key)
          lines.push(`${size.width}x${size.height} ${route} — ${f.kind} "${f.text}": ${f.why} (${f.got} vs ${f.limit})`)
        }
      }
    }
    expect(lines, `one-line rule broken in ${lang}:\n${lines.join('\n')}`).toEqual([])
  })
}
