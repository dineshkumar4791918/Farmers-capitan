import { defineConfig } from '@playwright/test'

// Browser tests for backlog item 11 (docs/PRODUCT_PLAN.md). Two servers, three projects:
//   mobile-chromium  every spec except crash.spec.ts and desktop.spec.ts, against the production build
//                    served by `vite preview` (run `npm run build` first; CI does)
//   desktop-chromium desktop.spec.ts only, the wide layout at 1440 x 900 with a mouse (item 21)
//   dev-crash        crash.spec.ts only, against `vite dev`: the error boundary can be forced only in dev
//                    through the `?crash=1` switch on the animal page (src/pages/AnimalDetail.tsx)
// One context per test, so every test starts with an empty IndexedDB and localStorage.
//
// PW_CHROMIUM_PATH: optional path to a Chromium binary, for a machine whose preinstalled browser
// does not match the version @playwright/test expects. CI installs its own browser and leaves it unset.

const PREVIEW_PORT = 4173
const DEV_PORT = 4174
const CI = !!process.env.CI

const phone = {
  browserName: 'chromium' as const,
  viewport: { width: 360, height: 740 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  ...(process.env.PW_CHROMIUM_PATH ? { launchOptions: { executablePath: process.env.PW_CHROMIUM_PATH } } : {}),
}

export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  reporter: CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  use: {
    baseURL: `http://localhost:${PREVIEW_PORT}`,
    trace: 'retain-on-failure',
    locale: 'en-IN',
  },
  projects: [
    { name: 'mobile-chromium', testIgnore: [/crash\.spec\.ts/, /desktop\.spec\.ts/], use: phone },
    {
      name: 'desktop-chromium',
      testMatch: /desktop\.spec\.ts/,
      use: { ...phone, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false },
    },
    { name: 'dev-crash', testMatch: /crash\.spec\.ts/, use: { ...phone, baseURL: `http://localhost:${DEV_PORT}` } },
  ],
  webServer: [
    {
      command: `npm run preview -- --port ${PREVIEW_PORT} --strictPort`,
      url: `http://localhost:${PREVIEW_PORT}`,
      reuseExistingServer: !CI,
      timeout: 30_000,
    },
    {
      command: `npm run dev -- --port ${DEV_PORT} --strictPort`,
      url: `http://localhost:${DEV_PORT}`,
      reuseExistingServer: !CI,
      timeout: 60_000,
    },
  ],
})
