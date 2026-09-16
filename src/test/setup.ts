// Setup for the jsdom project (src/**/*.test.tsx, see vite.config.ts): jest-dom matchers, an
// in-memory IndexedDB for the db singleton the sheets import, i18n in English, and RTL cleanup
// between tests (vitest runs without globals, so RTL cannot register it by itself).
import 'fake-indexeddb/auto'
import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach, beforeAll } from 'vitest'
import i18n from '../i18n'

beforeAll(async () => {
  if (!i18n.isInitialized) await new Promise<void>((resolve) => i18n.on('initialized', () => resolve()))
  await i18n.changeLanguage('en')
})

afterEach(() => {
  cleanup()
})
