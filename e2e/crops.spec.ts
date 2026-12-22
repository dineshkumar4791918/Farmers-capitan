// Item 15's done line in a browser: a farm set to crops shows no pen, feed session or animal
// control anywhere and a farm set to animals shows nothing of this item; a crop type added with
// a Tamil name and a unit appears on the planting form; and the groundnut season of the plan —
// two acres, seed, two fertilizer applications, ploughing labour, 800 kg at Rs 60 — shows the
// right cost per kg, break-even price and profit, in English and in Tamil.

import {
  addCrop,
  addInput,
  addPlot,
  addPurchase,
  bodyText,
  daysAgo,
  expect,
  fill,
  logHarvest,
  noHorizontalOverflow,
  saveButton,
  select,
  setupFarm,
  sheet,
  test,
} from './helpers'

const PLANTED = daysAgo(105)

test('a farm of animals shows nothing of crops', async ({ page }) => {
  await setupFarm(page, 'Hill farm')
  const tabs = page.locator('.tabbar a')
  await expect(tabs).toHaveText(['Home', 'Animals', 'Log', 'Feed', 'More'])
  await page.goto('/more/pens')
  expect(await bodyText(page)).not.toMatch(/Plot|Crop/)
  await page.goto('/more/settings')
  const settings = await bodyText(page)
  expect(settings).toMatch(/What do you keep/) // the one control of this item an animal farm sees
  expect(settings).not.toMatch(/Crop types/)
  await page.goto('/feed/item/new')
  expect(await bodyText(page)).not.toMatch(/Category/)
  // The crops screen is not reachable by tab, and typing the address lands on an empty one.
  await page.goto('/crops')
  expect(await bodyText(page)).toMatch(/Plant your first crop/)
})

test('a farm of crops shows no pen, no feed session and no animal', async ({ page }) => {
  await setupFarm(page, 'Field farm', { keeps: 'crops' })
  const tabs = page.locator('.tabbar a')
  await expect(tabs).toHaveText(['Home', 'Crops', 'Log', 'Inputs', 'More'])

  // Home: no morning and evening pills, no headcount tile, and the two buttons a crop farm needs.
  const home = await bodyText(page)
  expect(home).not.toMatch(/Morning|Evening|On the farm|Batches/)
  expect(home).toMatch(/Plant your first crop/)
  await expect(page.getByRole('link', { name: 'Add crop' })).toBeVisible()
  expect(home).not.toMatch(/Add animal|Add batch/)

  // Pens are plots, and nothing on the screen says pen.
  await page.goto('/more/pens')
  const pens = await bodyText(page)
  expect(pens).toMatch(/Plots/)
  expect(pens).not.toMatch(/\bPen\b|occupants/)

  // The feed screen is the input screen, and a ration is an animal's business.
  await page.goto('/feed')
  const feed = await bodyText(page)
  expect(feed).toMatch(/Inputs/)
  expect(feed).not.toMatch(/Add ration/)
  await expect(page.getByRole('button', { name: 'Add input' })).toBeVisible()

  // Settings: crop types, and none of the animal cards.
  await page.goto('/more/settings')
  const settings = await bodyText(page)
  expect(settings).toMatch(/Crop types/)
  expect(settings).not.toMatch(/Species weights|Market rates|Health schedules|Growth curves/)
  await noHorizontalOverflow(page)
})

test('the twelve built-in crops arrive with the farm, in Tamil, and a new one joins them', async ({ page }) => {
  await setupFarm(page, 'Field farm', { keeps: 'crops' })
  await page.goto('/more/settings')
  const card = page.locator('.crop-types-card')
  await expect(card).toContainText('Crop types')
  await expect(card).toContainText('Coconut')
  await expect(card).toContainText('Groundnut')
  await expect(card).toContainText('CO-4 grass')
  await expect(card.locator('.list li .title')).toHaveCount(12)
  // A season crop reads its shape, its unit and its calendar on one line.
  await expect(card.locator('.list li', { hasText: 'Groundnut' })).toContainText('Season crop · kg')
  await expect(card.locator('.list li', { hasText: 'Groundnut' })).toContainText('Harvest first at day 105')

  // A crop of the farmer's own, with a Tamil name and a unit no list would have.
  await card.getByRole('button', { name: 'Add crop type' }).click()
  await page.waitForURL(/\/more\/settings\/crop\/new$/)
  // The URL changes before the lazy form has arrived; typing earlier loses the name.
  await expect(page.getByRole('heading', { level: 1, name: 'Add crop type' })).toBeVisible()
  await fill(page, 'Name', 'Betel')
  await fill(page, 'Name in Tamil', 'வெற்றிலை')
  await select(page, 'Harvest unit', { label: 'Other…' })
  await fill(page, 'Unit name', 'kottai')
  await page.getByRole('button', { name: 'Add calendar row' }).click()
  const row = page.locator('.crop-row').first()
  await select(row, 'What', { label: 'Harvest' })
  await fill(row, 'Name', 'Pick leaves')
  await fill(row, /First due/, '60')
  await fill(row, /Repeat every/, '15')
  await saveButton(page).click()
  await page.waitForURL(/\/more\/settings$/)
  await expect(card.locator('.list li', { hasText: 'Betel' })).toContainText('kottai')

  // It is on the planting form, named as the farmer named it.
  await page.goto('/crops/new')
  await expect(page.locator('.field', { hasText: 'Crop' }).first()).toContainText('Betel') // a picture to tap
})

test('the groundnut season: cost per kg, break-even and profit', async ({ page }) => {
  await setupFarm(page, 'Field farm', { keeps: 'crops' })
  await addPlot(page, 'North field', '2')
  await addInput(page, 'Urea', 'fertilizer')
  await addPurchase(page, 'Urea', '100', '5000') // Rs 50 a kg

  const crop = await addCrop(page, 'Groundnut 2026', {
    crop: 'Groundnut',
    planted: PLANTED,
    area: '2',
    cost: '3500',
    plot: 'North field',
  })

  // Two applications of 50 kg, straight onto the crop: Rs 2,500 each.
  for (const [i, when] of [daysAgo(105), daysAgo(80)].entries()) {
    await page.goto(`/log?target=batch:${crop.split('/')[2]}`)
    await select(page, 'Input', { label: 'Urea' })
    await fill(page, 'Quantity', '50')
    await fill(page, 'Date', when)
    await saveButton(page).click()
    await expect(page.getByRole('heading', { name: 'Which plot or crop?' })).toBeVisible()
    expect(i).toBeLessThan(2)
  }

  // Ploughing labour, charged to the crop.
  await page.goto('/more/expenses/new')
  await select(page, 'Category', 'labour')
  await fill(page, /^Amount/, '4000')
  await fill(page, 'From', PLANTED)
  await select(page, 'Charge to', { label: 'Crop: Groundnut 2026' })
  await saveButton(page).click()
  await page.waitForURL(/\/more\/expenses$/)

  // 800 kg into the barn: every kg has to fetch Rs 15.63 for the season to break even.
  await page.goto(crop)
  await logHarvest(page, '800', { disposition: 'stored' })
  let body = await bodyText(page)
  expect(body).toMatch(/Harvested 800 kg/)
  expect(body).toMatch(/Cost per kg ₹15\.63/)
  expect(body).toMatch(/Break-even price ₹15\.63/)
  expect(body).toMatch(/Profit -₹12,500/)

  // Sold at Rs 60: Rs 48,000 in, Rs 12,500 out, Rs 35,500 of profit and nothing left to price.
  await page.locator('.timeline li', { hasText: '800 kg' }).first().click()
  await select(sheet(page), 'What happened to it', 'sold')
  await fill(sheet(page), /Price per unit/, '60')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  body = await bodyText(page)
  expect(body).toMatch(/Cost per kg ₹15\.63/)
  expect(body).toMatch(/Break-even price All sold/)
  expect(body).toMatch(/Profit \+₹35,500/)
  await noHorizontalOverflow(page)
})

test('the same season reads in Tamil', async ({ page }) => {
  await setupFarm(page, 'பயிர்ப் பண்ணை', { keeps: 'crops', lang: 'ta' })
  await expect(page.locator('.tabbar a')).toHaveText(['முகப்பு', 'பயிர்கள்', 'பதிவு', 'இடுபொருட்கள்', 'மேலும்'])

  // The built-ins arrive in Tamil, so the planting form reads நிலக்கடலை and not Groundnut.
  await page.goto('/crops/new')
  const picker = page.locator('.field', { hasText: 'பயிர்' }).first()
  await expect(picker).toContainText('நிலக்கடலை')
  // Only season crops can be planted in this item, so the coconut grove is not on the list.
  await expect(picker).not.toContainText('தென்னை')

  await page.getByLabel('பெயர்', { exact: true }).fill('நிலக்கடலை 2026')
  await select(page, 'பயிர்', { label: 'நிலக்கடலை' })
  await fill(page, 'நடவு நாள்', PLANTED)
  await fill(page, 'நடவு பரப்பு', '2')
  await fill(page, /விதை மற்றும்/, '3500')
  await page.getByRole('button', { name: 'சேமி' }).click()
  await page.waitForURL(/\/crops\/(?!new)[^/]+$/)

  await page.getByRole('button', { name: 'அறுவடை பதிவு' }).click()
  await fill(sheet(page), /அறுவடை \(/, '800')
  await select(sheet(page), 'என்ன ஆனது', 'sold')
  await fill(sheet(page), /ஒன்றின் விலை/, '60')
  await page.getByRole('button', { name: 'சேமி' }).click()
  await expect(sheet(page)).toHaveCount(0)

  const body = await bodyText(page)
  expect(body).toMatch(/அறுவடை 800 kg/)
  expect(body).toMatch(/kg ஒன்றுக்குச் செலவு ₹4\.38/) // Rs 3,500 over 800 kg
  expect(body).toMatch(/லாபம் \+₹44,500/)
  await noHorizontalOverflow(page)
})

test('a farm that keeps both gets one Farm tab and shares the rest', async ({ page }) => {
  await setupFarm(page, 'Mixed farm', { keeps: 'both' })
  // Log stays in the middle, the raised button of the redesign (docs/REDESIGN.md).
  await expect(page.locator('.tabbar a')).toHaveText(['Home', 'Farm', 'Log', 'Feed', 'More'])
  // One tab for the farm: it opens Animals, and a switch at the top goes across to Crops.
  await page.locator('.tabbar a', { hasText: 'Farm' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Animals' })).toBeVisible()
  const farmSwitch = page.locator('.farm-switch')
  await expect(farmSwitch.getByRole('tab')).toHaveText(['Animals', 'Crops'])
  await farmSwitch.getByRole('tab', { name: 'Crops' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Crops' })).toBeVisible()
  await expect(page.locator('.tabbar a.on')).toHaveText('Farm')
  // Arriving by any other link is remembered too, not only the switch.
  const farmTab = page.locator('.tabbar a', { hasText: 'Farm' })
  await page.goto('/animals')
  await expect(farmTab).toHaveAttribute('href', '/animals')
  await page.goto('/crops')
  await expect(farmTab).toHaveAttribute('href', '/crops')
  // More lists what the tab bar does not, and Feed is on the bar.
  await page.goto('/more')
  await expect(page.getByRole('link', { name: /Pens and plots/ })).toBeVisible()
  await expect(page.getByRole('link', { name: /Feed stock/ })).toHaveCount(0)
  // The one screen holds both kinds, and says which each row is.
  await addPlot(page, 'North field', '2')
  await page.goto('/more/pens')
  await page.getByRole('button', { name: 'Add pen' }).click()
  await fill(sheet(page), /Pen name|Plot name/, 'Goat shed')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  const pens = await bodyText(page)
  expect(pens).toMatch(/North field/)
  expect(pens).toMatch(/Goat shed/)
  expect(pens).toMatch(/Plot ·/)
  expect(pens).toMatch(/Pen ·/)
  await noHorizontalOverflow(page)

  // The Log screen keeps the two apart: the goat is fed, the grove gets inputs.
  await addInput(page, 'Urea', 'fertilizer')
  await page.goto('/animals/new')
  await fill(page, 'Tag no.', 'G1')
  await select(page, 'Pen', { label: 'Goat shed' })
  await saveButton(page).click()
  await page.waitForURL(/\/animals\/(?!new)[^/]+$/)
  await page.goto('/crops/grove/new')
  await page.getByLabel('Name', { exact: true }).fill('Thottam')
  await select(page, 'Crop', { label: 'Coconut' })
  await fill(page, 'Number of trees', '60')
  await select(page, 'Plot', { label: 'North field' })
  await saveButton(page).click()
  await page.waitForURL(/\/crops\/(?!grove)[^/]+$/)
  await page.goto('/log')
  await expect(page.getByRole('heading', { name: 'Who is being fed?' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Which plot or crop?' })).toBeVisible()
  const lists = page.locator('.card.pad0 .list')
  await expect(lists.nth(0)).toContainText('G1')
  await expect(lists.nth(0)).not.toContainText('Thottam')
  await expect(lists.nth(1)).toContainText('Thottam')
  await expect(lists.nth(1)).toContainText('North field')
  // The grove's form offers the inputs, labelled so, and asks no session.
  await lists.nth(1).locator('li', { hasText: 'Thottam' }).click()
  const form = await bodyText(page)
  expect(form).toMatch(/Input/)
  expect(form).not.toMatch(/Session|Morning/)
  await select(page, 'Input', { label: 'Urea' })
  await fill(page, 'Quantity', '10')
  await saveButton(page).click()
  await expect(page.getByText('Input logged.')).toBeVisible()
})

test('a season counted in plants loses some and replants the gaps', async ({ page }) => {
  await setupFarm(page, 'Field farm', { keeps: 'crops' })
  await addPlot(page, 'Home plot', '0.5')
  const crop = await addCrop(page, 'Brinjal 2026', {
    crop: 'Brinjal',
    planted: daysAgo(30),
    plants: '200',
    cost: '1000',
  })
  expect(await bodyText(page)).toMatch(/200 plants/)

  // Twenty die, and twenty go back into the gaps at Rs 300.
  await page.getByRole('button', { name: 'Plants lost' }).click()
  await fill(sheet(page), /How many/, '20')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)
  // The hero shows the count as a figure and what was lost and added on the line under it.
  expect(await bodyText(page)).toMatch(/180 plants[\s\S]{0,40}20 lost/)

  await page.getByRole('button', { name: 'Plants added' }).click()
  await expect(sheet(page)).toContainText('Plants added')
  await fill(sheet(page), /How many/, '20')
  await fill(sheet(page), /Cost of the plants/, '300')
  await saveButton(sheet(page)).click()
  await expect(sheet(page)).toHaveCount(0)

  // Back to 200, and the replacements are planting cost: Rs 1,000 + Rs 300.
  const body = await bodyText(page)
  expect(body).toMatch(/200 plants[\s\S]{0,40}20 lost · 20 added/)
  expect(body).toMatch(/Seed and planting cost ₹1,300/)
  expect(body).toMatch(/Profit -₹1,300/)
  await noHorizontalOverflow(page)
  expect(crop).toMatch(/^\/crops\//)
})
