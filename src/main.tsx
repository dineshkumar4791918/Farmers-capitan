import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import './i18n'
import './styles.css'
import './styles.wide.css'
import App from './App'
import { ToastProvider } from './hooks/useToast'
import { installErrorLog } from './lib/errorLog'
import { bindUpdater, markNeedRefresh, markOfflineReady } from './lib/appUpdate'
import { captureInstallPrompt } from './lib/install'
import { installTheme } from './lib/theme'

// Light or dark, before the first paint (docs/REDESIGN.md).
installTheme()

// Last 20 errors stay on the phone for a user-sent problem report (item 10).
installErrorLog()

// Before React mounts, so Android Chrome's one-off beforeinstallprompt is not missed.
captureInstallPrompt(window)

// registerType 'prompt': a new build installs and waits; nothing reloads until the user taps Update.
// Exactly one registration: a second registerSW() call would attach a second set of workbox
// listeners to the same worker and hand back an updater nothing is bound to.
bindUpdater(registerSW({ immediate: true, onNeedRefresh: markNeedRefresh, onOfflineReady: markOfflineReady }))

// Ask the browser not to evict our data under storage pressure.
if (navigator.storage?.persist) void navigator.storage.persist()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
)
