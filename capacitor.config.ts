import type { CapacitorConfig } from '@capacitor/cli'

// Play Store wrapper. The web build in dist/ is copied into android/ by `npm run cap:sync`; see docs/PLAY_STORE.md.
const config: CapacitorConfig = {
  appId: 'com.farmerscaptain.app',
  appName: 'Farmers Captain',
  webDir: 'dist',
  server: {
    // Serve the bundled files from https://localhost so IndexedDB, the service worker and
    // localStorage behave exactly as they do in the browser, and the origin is secure.
    androidScheme: 'https',
  },
}

export default config
