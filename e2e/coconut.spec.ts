// Item 16's done line in a browser, in Tamil, because தென்னை is why the item exists: a grove of
// 60 palms with three rounds, manure, water and climbing shows nuts per palm per year, cost per
// nut and profit; tagging four palms ranks them and puts the weakest on the morning screen.

import {
  addPlot,
  bodyText,
  daysAgo,
  expect,
  fill,
  noHorizontalOverflow,
  select,
  setupFarm,
  sheet,
  test,
} from './helpers'

const PLANTED = daysAgo(8 * 365)
const BEARING = daysAgo(2 * 365)

/** The Tamil labels this spec drives, kept together so a wording change fails in one place. */
const ta = {
  save: 'சேமி',
  crops: 'பயிர்கள்',
  addGrove: 'தோப்பு சேர்',
  name: 'பெயர்',
  crop: 'பயிர்',
  trees: 'மரங்கள் எண்ணிக்கை',
  planted: 'நடவு நாள்',
  bearing: 'காய்க்கத் தொடங்கியது',
  plot: 'நிலம்',
  planting: 'நடவுச் செலவு',
  logRound: 'சுற்று பதிவு',
  harvested: 'அறுவடை',
  soldAs: 'விற்பனை வகை',
  whatHappened: 'என்ன ஆனது',
  price: 'ஒன்றின் விலை',
  tag: 'மரம் குறி',
  treeNo: 'மர எண்',
  replace: 'மாற்று',
}

async function plantGrove(page: import('@playwright/test').Page) {
  await page.goto('/crops/grove/new')
  await page.getByLabel(ta.name, { exact: true }).fill('வடக்குத் தோப்பு')
  await select(page, ta.crop, { label: 'தென்னை' })
  await fill(page, ta.trees, '60')
  await fill(page, ta.planted, PLANTED)
  await fill(page, ta.bearing, BEARING)
  await fill(page, ta.planting, '45000')
  await page.getByRole('button', { name: ta.save }).click()
  await page.waitForURL(/\/crops\/(?!grove)[^/]+$/)
  return new URL(page.url()).pathname
}

/** A harvest round on whatever page is open. */
async function logRound(
  page: import('@playwright/test').Page,
  qty: string,
  opts: { days?: number; grade?: string; price?: string } = {},
) {
  await page.getByRole('button', { name: ta.logRound }).click()
  const sh = sheet(page)
  if (opts.days !== undefined) await fill(sh, 'தேதி', daysAgo(opts.days))
  await fill(sh, new RegExp(`${ta.harvested} \\(`), qty)
  if (opts.grade) await select(sh, ta.soldAs, { label: opts.grade })
  if (opts.price) {
    await select(sh, ta.whatHappened, 'sold')
    await fill(sh, new RegExp(ta.price), opts.price)
  }
  await page.getByRole('button', { name: ta.save }).click()
  await expect(sh).toHaveCount(0)
}

test('a coconut grove reads its year in Tamil', async ({ page }) => {
  await setupFarm(page, 'தென்னந்தோப்பு', { keeps: 'crops', lang: 'ta' })
  await addPlot(page, 'தோட்டம்', '1')
  const grove = await plantGrove(page)

  // Three rounds over the year: 1800 + 1650 + 1900 = 5350 nuts at Rs 12.
  await logRound(page, '1800', { days: 200, price: '12' })
  await logRound(page, '1650', { days: 120, price: '12' })
  await logRound(page, '1900', { days: 40, price: '12' })

  let body = await bodyText(page)
  // 5350 nuts over 60 bearing palms is 89.2 a palm a year.
  expect(body).toMatch(/மரம் ஒன்றுக்கு ஆண்டுக்கு எண்[\s\S]*89\.2/)
  expect(body).toMatch(/5,350 எண்/)
  expect(body).toMatch(/60 காய்க்கிறது/)
  // Nothing has been spent on it yet, so a nut has cost nothing to grow and the planting price
  // is the whole of the loss.
  expect(body).toMatch(/லாபம் \+₹19,200/) // 64,200 in, 45,000 to establish

  // Copra is weighed, not counted: it never joins the nut yield.
  await logRound(page, '90', { days: 30, grade: 'கொப்பரை (kg)', price: '130' })
  body = await bodyText(page)
  expect(body).toMatch(/5,350 எண்/) // the yield is untouched
  expect(body).toMatch(/கொப்பரை/)
  expect(body).toMatch(/90 kg/)
  await noHorizontalOverflow(page)

  expect(grove).toMatch(/^\/crops\//)
})

test('tagging four palms ranks them and the weakest reaches the morning screen', async ({ page }) => {
  await setupFarm(page, 'தென்னந்தோப்பு', { keeps: 'crops', lang: 'ta' })
  await addPlot(page, 'தோட்டம்', '1')
  const grove = await plantGrove(page)

  const yields: [string, string][] = [
    ['P-01', '120'],
    ['P-02', '40'],
    ['P-03', '95'],
    ['P-04', '80'],
  ]
  for (const [tag, qty] of yields) {
    await page.goto(grove)
    await page.getByRole('button', { name: ta.tag }).click()
    await page.waitForURL(/\/palms\/new/)
    await fill(page, ta.treeNo, tag)
    await page.getByRole('button', { name: ta.save }).click()
    await page.waitForURL(/\/palms\/(?!new)[^/]+$/)
    await logRound(page, qty, { days: 30, price: '12' })
  }

  // The grove ranks its tagged trees, weakest first, and marks the bottom quarter.
  await page.goto(grove)
  const card = page.locator('.palms-card')
  await expect(card.locator('.list li .title')).toHaveText([/P-02/, /P-04/, /P-03/, /P-01/])
  await expect(card.locator('.list li', { hasText: 'P-02' })).toContainText(ta.replace)
  await expect(card.locator('.list li', { hasText: 'P-01' })).not.toContainText(ta.replace)

  // And the morning screen says so, because that is the point of tagging them.
  await page.goto('/')
  const weak = page.locator('.weak-palms')
  await expect(weak).toContainText('P-02')
  await expect(weak).toContainText(ta.replace)
  await noHorizontalOverflow(page)
})

test('an animal farm still sees no grove, and a palm is never livestock', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  // Nothing of item 16 is reachable from the screens an animal farm actually opens.
  await expect(page.locator('.tabbar a')).toHaveText(['Home', 'Animals', 'Log', 'Feed', 'More'])
  expect(await bodyText(page)).not.toMatch(/Trees|Grove|Poor bearers/)
  await page.goto('/animals')
  expect(await bodyText(page)).not.toMatch(/Tree|Grove/)
  // A farm with no standing crop has nothing to plant a grove from, so the form cannot save one.
  await page.goto('/crops/grove/new')
  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Required')).toBeVisible()
})
