import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

import pkg from './package.json' with { type: 'json' }

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    react(),
    VitePWA({
      // 'prompt': a new worker waits; the page reloads only from the Update tap (src/lib/appUpdate.ts) or on the next cold start.
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Farmers Captain',
        short_name: 'Farmers Captain',
        description: 'Offline livestock ledger: feed, weight, outputs and profit per animal.',
        theme_color: '#2f6b3a',
        background_color: '#f6f4ee',
        display: 'standalone',
        orientation: 'portrait',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: '/index.html',
      },
    }),
  ],
  build: {
    // Vendor chunks change rarely, so an app update re-downloads the small app chunk only.
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        advancedChunks: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|react-router|scheduler|use-sync-external-store)\// },
            { name: 'i18n', test: /node_modules\/(i18next|react-i18next)\// },
            { name: 'dexie', test: /node_modules\/dexie/ },
          ],
        },
      },
    },
  },
  test: {
    // Two projects in one run: unit tests (PGlite, fake-indexeddb) stay in node; component
    // tests (*.test.tsx, React Testing Library) get jsdom and the jest-dom matchers.
    projects: [
      { extends: true, test: { name: 'unit', environment: 'node', include: ['src/**/*.test.ts'] } },
      {
        extends: true,
        test: {
          name: 'dom',
          environment: 'jsdom',
          include: ['src/**/*.test.tsx'],
          setupFiles: ['./src/test/setup.ts'],
        },
      },
    ],
  },
})
