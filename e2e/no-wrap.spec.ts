// Backlog item 12, the one-line rule: no button label, page title, row title or tile label may
// wrap to a second line, and nothing may be clipped without an ellipsis to say so. Ported from the
// ad-hoc wrap-check script used while item 12 was being built.
//
// Tamil is the hard case: the same label is routinely half again as long as the English one, so
// every route is walked in both languages, at the two phone widths the app is designed for.

import { test, expect, chooseLanguage, dismissWalkthrough } from './helpers'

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
]

const SIZES = [
  { width: 360, height: 640 },
  { width: 390, height: 844 },
]

interface Finding {
  kind: string
  text: string
  why: string
  got: number
  limit: number
}

/**
 * Runs in the page: measures every one-line element and reports the ones that broke the rule.
 * "wrapped" = the content box is taller than 1.6 line-heights; "clipped, no ellipsis" = the text
 * overflows its box and neither text-overflow nor overflow admits it.
 *
 * `.meta` lines are in too. They are not titles, so they slipped the guard while the Feed stock
 * line and the Health due line each carried three facts onto one 360 px line; both are now two
 * lines by design. A line that is meant to be more than one says so in CSS with `--lines: n`
 * (see `.meta.two-line` in styles.css), which is the ONLY allowance: a `.meta` that grows a
 * second line without declaring it still fails. Each of its own children is then measured as a
 * one-line element in its own right, so the parts cannot quietly wrap either.
 */
const PROBE = `(() => {
  const sels = [
    ['btn', '.btn'],
    ['page title', '.page-head h1'],
    ['row title', '.title'],
    ['tile label', '.tile .label'],
    ['tile value', '.tile .value'],
    ['meta', '.meta'],
    ['meta part', '.meta > span, .feed-stock > div'],
  ]
  const out = []
  for (const [kind, sel] of sels) {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const cs = getComputedStyle(el)
      let lh = parseFloat(cs.lineHeight)
      if (!Number.isFinite(lh)) lh = parseFloat(cs.fontSize) * 1.4
      const inner =
        r.height -
        parseFloat(cs.paddingTop) -
        parseFloat(cs.paddingBottom) -
        parseFloat(cs.borderTopWidth) -
        parseFloat(cs.borderBottomWidth)
      const text = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 40)
      if (!text) continue
      // A line that declares itself multi-line (--lines) is allowed exactly that many lines; a
      // parent of such lines is measured against the tallest stack its children can make.
      const declared = parseFloat(cs.getPropertyValue('--lines')) || 1
      let allowed = lh * declared
      if (declared > 1) {
        let stack = 0
        for (const c of el.children) stack += c.getBoundingClientRect().height
        allowed = Math.max(allowed, stack)
      }
      if (inner > allowed * 1.6) {
        out.push({ kind, text, why: 'wrapped', got: Math.round(inner), limit: Math.round(allowed * 1.6) })
        continue
      }
      // On a title or a button an ellipsis is an honest "there is more"; on a meta line it is a
      // fact the farmer came for, quietly dropped, which is the fault this guard grew to catch.
      // The one exception is \`.meta-soft\`, the species-and-pen half of an animal row that the
      // density rules say may shrink so the weight never does.
      const strict = kind.startsWith('meta') && !el.matches('.meta-soft')
      const ell = !strict && cs.textOverflow === 'ellipsis' && cs.overflow !== 'visible'
      if (el.scrollWidth > el.clientWidth + 1 && !ell) {
        out.push({
          kind,
          text,
          why: strict ? 'truncated, a fact is lost' : 'clipped, no ellipsis',
          got: el.scrollWidth,
          limit: el.clientWidth,
        })
      }
    }
  }
  return out
})()`

for (const lang of ['en', 'ta'] as const) {
  test(`nothing wraps or is clipped in ${lang === 'en' ? 'English' : 'Tamil'}`, async ({ page }) => {
    test.slow() // two viewports × 14 routes in one test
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
