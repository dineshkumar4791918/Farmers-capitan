import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import './i18n'
import './styles.css'
import App from './App'
import { ToastProvider } from './hooks/useToast'

registerSW({ immediate: true })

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
