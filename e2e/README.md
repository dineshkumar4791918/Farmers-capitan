# Browser tests

Playwright tests for the done lines of backlog items 3, 6, 7, 8, 9 and 10 (docs/PRODUCT_PLAN.md),
run at 360 × 740 with a touch, mobile Chromium profile; `desktop.spec.ts` (item 21) runs at
1440 × 900 with a mouse, in the `desktop-chromium` project. Every test opens a fresh browser context,
so it starts from the setup screen with an empty IndexedDB; nothing is shared between tests.

## Running

```sh
npm run build          # the suite runs against the production build in dist/
npm run test:e2e       # every spec: dist/ through `vite preview` on :4173, crash.spec.ts through `vite dev` on :4174
npm run test:e2e:crash # only the crash spec (dev server)
npm run test:e2e:ui    # Playwright's UI mode
npx playwright test --project desktop-chromium   # only the wide layout
```

`playwright.config.ts` starts both servers itself (`webServer`), and reuses a server already
listening on the port when not on CI. If `dist/` is stale, the preview serves stale code: build first.
CI must run `npm run build` and then `npm run test:e2e`; the crash project is part of that run
(`test:e2e:crash` exists for a quick local loop, CI does not need it separately).

Browsers: `npx playwright install chromium` on a fresh machine. If the machine has a preinstalled
Chromium of a different build than `@playwright/test` expects, point `PW_CHROMIUM_PATH` at its binary.
`@playwright/test` is pinned to the same version as the `playwright` package.

## What is covered

| Spec                       | Item   | Checks                                                                                                                                                                      |
| -------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setup.spec.ts`            | 5      | farm setup, walkthrough dismissed, Home in English and Tamil                                                                                                                |
| `feed-log.spec.ts`         | 6      | feed log, duplicate prompt Replace / Add anyway, correct and delete from Today, timeline edit                                                                               |
| `today-by-day.spec.ts`     | 7      | Today / Yesterday chips, date input, tab label with count, editing a back-dated entry                                                                                       |
| `worker-guards.spec.ts`    | 7, 22  | pens read-only and Settings language-only on a worker phone; products and batches with no price, cost or result card                                                        |
| `health-schedules.spec.ts` | 8      | default due list on Home, Done prefill, animal and batch Health plan, Settings edit and reset                                                                               |
| `rations.spec.ts`          | 9      | ration sheet numbers, feed row, one bucket logged, ingredient stock, reports                                                                                                |
| `sell-signal.spec.ts`      | 3      | paying / costing / no verdict, Home count and link, stale rate                                                                                                              |
| `on-track.spec.ts`         | 1      | batch verdict tiles against the Cobb 500 curve, Home line                                                                                                                   |
| `report-problem.spec.ts`   | 10     | More row, empty report sheet, mailto subject, Copy, crash switch inert in production                                                                                        |
| `install-privacy.spec.ts`  | 10     | iOS Add to Home Screen hint, Android Install button, Privacy facts in en and ta                                                                                             |
| `desktop.spec.ts`          | 21, 22 | wide layout in en and ta, light and dark; 900 px detail pages, hover, Enter, resize, worker; Products in the side navigation, product form, batch, sale, batches as a table |
| `products.spec.ts`         | 22     | the done line, a batch with no cost, a product from a product, one line at 360, in en and ta                                                                                |
| `crash.spec.ts` (dev)      | 10     | boundary, tab bar, redacted report, Go Home with data intact, Tamil                                                                                                         |

Every test also fails on any console error or uncaught page error (the crash spec allows the
deliberate one) through the `noConsoleErrors` fixture in `helpers.ts`.

## Not covered here

- **Update banner** (item 10): needs two different builds served in turn to the same browser
  context while its service worker stays registered. Manual check: deploy, open the installed app,
  start typing a feed quantity, wait for "New version ready · Update"; the page must not reload by
  itself and the typed value must survive; tap Update and the new build loads. A cold start after
  closing every tab also picks up the new build without the tap.
- Cloud sync against a live Supabase project (covered by the fake-server unit tests and the live checks noted in the plan).

## Writing a test

Import `test` and `expect` from `./helpers`, not from `@playwright/test`, so the console guard
applies. `npx tsc -p e2e` typechecks the specs and the config (they are outside the app's `tsc -b`). The helpers (`setupFarm`, `addGoat`, `addFeedItem`, `addPurchase`, `addRation`, `logFeed`,
`logWeight`, `asWorker`, `today`, `daysAgo`) follow the app's own labels; a renamed label is meant to
break the test that relies on it. Keep each test independent and under the 30 s timeout: one farm,
the few rows the check needs, and `expect` on what the plan's done line says.
