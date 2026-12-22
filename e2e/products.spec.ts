// Backlog item 22, products made on the farm: the done line in a browser, a batch whose cost cannot
// be worked out, a product made from another, and the one-line rule on the product screens. Every
// test runs in English and in Tamil.

import {
  addFeedItem,
  addPen,
  addProduct,
  addPurchase,
  bodyText,
  expect,
  field,
  fill,
  logFeed,
  makeBatch,
  noHorizontalOverflow,
  openProduct,
  saveButton,
  saveForm,
  select,
  sellProduct,
  setLanguage,
  setupFarm,
  sheet,
  test,
  tile,
} from './helpers'
import type { Page } from '@playwright/test'
import { PROBE, type Finding } from './wrap-probe'

const LANGS = ['en', 'ta'] as const
type Lang = (typeof LANGS)[number]

const TEXT = {
  en: {
    costPer: 'Cost per kg',
    sellsAt: 'Sells at',
    againstRaw: 'Against selling raw',
    inStock: 'In stock',
    incomplete: 'Cost incomplete',
    noFeed: 'No feed is logged for the days before this batch.',
    revenue: 'Revenue',
  },
  ta: {
    costPer: 'ஒரு கிலோ செலவு',
    sellsAt: 'விற்பனை விலை',
    againstRaw: 'மூலப்பொருளாக விற்பதைவிட',
    inStock: 'இருப்பில் உள்ளது',
    incomplete: 'செலவுக் கணக்கு முழுமையில்லை',
    noFeed: 'இந்தத் தொகுதிக்கு முந்தைய நாட்களில் தீவனம் பதிவு செய்யப்படவில்லை.',
    revenue: 'வருமானம்',
  },
} satisfies Record<Lang, Record<string, string>>

/** The unit as the app writes it, so a label with "kg" in it is found in both languages. */
const perUnit = (lang: Lang) => (lang === 'en' ? TEXT.en.costPer : /ஒரு .+ செலவு/)

async function addCow(page: Page, tag: string): Promise<void> {
  await page.goto('/animals/new')
  await fill(page, 'Tag no.', tag)
  await select(page, 'Species', 'cow')
  await select(page, 'Pen', { label: 'Cow shed' })
  await saveButton(page).click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
}

/** Today's milk of one cow, kept to make a product from. */
async function keepMilk(page: Page, tag: string, litres: string): Promise<void> {
  await page.goto('/log?mode=output')
  await page.locator('.list li', { hasText: tag }).getByRole('button').click()
  const sh = sheet(page)
  await fill(sh, /Quantity/, litres)
  await select(sh, 'What happened to it', 'stored')
  await saveButton(sh).click()
  await expect(sh).toHaveCount(0)
}

async function reportRevenue(page: Page, lang: Lang, rupees: string): Promise<void> {
  await page.goto('/more/reports')
  const stat = page.locator('.hero-stats > div', { hasText: TEXT[lang].revenue })
  await expect(stat.locator('.v')).toHaveText(rupees)
}

for (const lang of LANGS) {
  test.describe(lang, () => {
    test('the done line in a browser', async ({ page }) => {
      test.slow() // six cows, their feed and their milk, then a product, a batch and a sale
      await setupFarm(page, 'Hill farm', { makesProducts: true })
      await addPen(page, 'Cow shed')
      const cows = ['C-1', 'C-2', 'C-3', 'C-4', 'C-5', 'C-6']
      for (const tag of cows) await addCow(page, tag)
      // Feed at ₹20 a kg, 100 kg of it eaten today: ₹2,000 of keeping.
      await addFeedItem(page, 'Green fodder')
      await addPurchase(page, 'Green fodder', '1000', '20000')
      await addFeedItem(page, 'Firewood')
      await addPurchase(page, 'Firewood', '100', '600')
      await logFeed(page, 'Cow shed', '100', { item: 'Green fodder' })
      // 40 litres kept, so a litre of the farm's own cost ₹50.
      for (const [i, tag] of cows.entries()) await keepMilk(page, tag, i < 4 ? '7' : '6')

      if (lang === 'ta') await setLanguage(page, 'ta')
      await reportRevenue(page, lang, '₹0')
      await addProduct(page, { name: 'Paneer', unit: 'kg', from: 'milk', salePrice: '380', rawPrice: '45' })

      await openProduct(page, 'Paneer')
      await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
      await makeBatch(
        page,
        [
          { kind: 'own', qty: '40' },
          { kind: 'bought', qty: '10', amount: '420' },
          { kind: 'stock', item: 'Firewood', qty: '10' },
          { kind: 'cost', label: 'Labour', amount: '190' },
        ],
        '7.5',
      )
      // 7.5 x 380 - (420 + 60 + 190) - 40 x 45 = 380; (40 x 50 + 670) / 7.5 = 356 a kg.
      const form = page.locator('.form-page')
      await expect(tile(form, TEXT[lang].againstRaw).locator('.value')).toHaveText('+₹380')
      await expect(tile(form, perUnit(lang)).locator('.value')).toHaveText('₹356')
      await expect(tile(form, TEXT[lang].sellsAt).locator('.value')).toHaveText('₹380')
      await saveForm(page)

      await expect(tile(page, perUnit(lang)).locator('.value')).toHaveText('₹356')
      await sellProduct(page, '5')
      await expect(tile(page, TEXT[lang].inStock).locator('.value')).toHaveText(/^2\.5 /)
      await reportRevenue(page, lang, '₹1,900') // 5 kg at ₹380
    })

    test('a batch with no feed logged says cost incomplete and shows no rupee figure', async ({ page }) => {
      await setupFarm(page, 'Hill farm', { makesProducts: true, lang })
      // No price at all: with both, "against raw" needs no cost and would be shown.
      await addProduct(page, { name: 'Curd', from: 'milk' })
      await openProduct(page, 'Curd')
      await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
      await makeBatch(page, [{ kind: 'own', qty: '10' }], '8')
      const form = page.locator('.form-page')
      await expect(form.getByRole('heading', { name: TEXT[lang].incomplete })).toBeVisible()
      await expect(form.getByText(TEXT[lang].noFeed)).toBeVisible()
      await expect(form.locator('.tile')).toHaveCount(0)
      expect(await bodyText(page)).not.toContain('₹')
      await saveForm(page)

      await expect(page.getByText(TEXT[lang].noFeed)).toBeVisible()
      await expect(tile(page, perUnit(lang)).locator('.value')).toHaveText('—')
      expect(await bodyText(page)).not.toContain('₹')
      await page.goto('/products')
      expect(await bodyText(page)).not.toContain('₹')
    })

    test('oil from copra: copra stock falls by what the batch drew', async ({ page }) => {
      await setupFarm(page, 'Grove', { makesProducts: true, lang })
      await addProduct(page, { name: 'Copra', from: 'other' })
      await addProduct(page, { name: 'Coconut oil', unit: 'litre', from: 'product', whichProduct: 'Copra' })
      await openProduct(page, 'Copra')
      await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
      await makeBatch(page, [{ kind: 'bought', qty: '10', amount: '600' }], '10')
      await saveForm(page)

      await openProduct(page, 'Coconut oil')
      await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
      await makeBatch(page, [{ kind: 'product', item: 'Copra', qty: '4' }], '2')
      await saveForm(page)
      // 4 kg of copra at ₹60 is ₹240, over 2 litres.
      await expect(tile(page, /Cost per|செலவு/).locator('.value')).toHaveText('₹120')

      await page.goto('/products')
      await expect(page.locator('.list li', { hasText: 'Copra' }).locator('.amt')).toHaveText(/^6 /)
    })

    test('no sideways scroll and no wrapped label on Products, the product page and Make a batch', async ({ page }) => {
      await setupFarm(page, 'Hill farm', { makesProducts: true, lang })
      await addProduct(page, { name: 'Paneer', from: 'milk', salePrice: '380', rawPrice: '45' })

      const probe = async (where: string) => {
        await noHorizontalOverflow(page)
        expect((await page.evaluate(PROBE)) as Finding[], `one-line rule broken on ${where}`).toEqual([])
      }
      await openProduct(page, 'Paneer')
      await page.getByRole('button', { name: /^(Make a batch|ஒரு தொகுதி தயாரி)$/ }).click()
      await makeBatch(
        page,
        [
          { kind: 'own', qty: '40' },
          { kind: 'bought', qty: '10', amount: '420' },
          { kind: 'cost', label: 'Labour', amount: '190' },
        ],
        '7.5',
      )
      await field(page.locator('.form-page'), /Quantity made|தயாரித்த அளவு/).blur()
      await probe('Make a batch')
      await saveForm(page)
      await sellProduct(page, '5')
      await probe('the product page')
      await page.goto('/products')
      await expect(page.locator('.list li', { hasText: 'Paneer' })).toBeVisible()
      await probe('Products')
    })
  })
}
