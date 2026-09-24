import { loadEnv } from 'vite'
import { defineConfig, type Plugin } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

import pkg from './package.json' with { type: 'json' }

/**
 * The same policy vercel.json sends as a header, as a <meta> in the built index.html.
 * The header covers the web app; nothing sends headers inside the Capacitor Android WebView
 * (capacitor.config.ts serves the bundle from https://localhost), so without this the packaged
 * app would run with no policy at all. Build only: in `vite dev` it would block the HMR socket.
 *
 * frame-ancestors and Strict-Transport-Security are header-only directives and stay in
 * vercel.json. Everything the app talks to is same-origin except Supabase, which is read from
 * the environment so the two never drift for a different project.
 */
function cspMeta(supabaseUrl: string): Plugin {
  return {
    name: 'fc-csp-meta',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const url = supabaseUrl.trim().replace(/\/$/, '')
        const cloud = url ? ` ${url} ${url.replace(/^https:/, 'wss:')}` : ''
        const policy = [
          "default-src 'self'",
          "script-src 'self'",
          "style-src 'self' 'unsafe-inline'",
          "img-src 'self' data: blob:",
          `connect-src 'self'${cloud}`,
          "worker-src 'self'",
          "manifest-src 'self'",
          "base-uri 'self'",
          "form-action 'self' mailto:",
        ].join('; ')
        return html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
        )
      },
    },
  }
}

export default defineConfig(({ mode }) => ({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [
    cspMeta(loadEnv(mode, process.cwd(), 'VITE_').VITE_SUPABASE_URL ?? ''),
    react(),
    VitePWA({
      // 'prompt': a new worker waits; the page reloads only from the Update tap (src/lib/appUpdate.ts) or on the next cold start.
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Farmers Captain',
        short_name: 'Farmers Captain',
        description: 'Offline livestock ledger: feed, weight, outputs and profit per animal.',
        theme_color: '#0b1a11',
        background_color: '#f1f4ec',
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
}))
