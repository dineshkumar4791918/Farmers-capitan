import { useSyncExternalStore } from 'react'

/**
 * Install hint: iOS keeps browser data only for an installed (home screen) app, so
 * a farmer on Safari is told about Add to Home Screen; Android Chrome gets the
 * browser's own install prompt once it has fired `beforeinstallprompt`.
 */
export const INSTALL_HINT_KEY = 'fc:installHintDismissed'

export interface InstallEnv {
  userAgent: string
  /** Safari only: true when opened from the home screen. */
  standalone?: boolean
  /** matchMedia('(display-mode: standalone)').matches */
  displayModeStandalone: boolean
  /** iPadOS reports a Macintosh user agent; touch points tell it apart. */
  maxTouchPoints?: number
}

export function isIOS(userAgent: string, maxTouchPoints = 0): boolean {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return true
  return /Macintosh/.test(userAgent) && maxTouchPoints > 1
}

export function isInstalled(env: InstallEnv): boolean {
  return env.standalone === true || env.displayModeStandalone
}

/** 'ios' when the Add to Home Screen hint should show; null otherwise (installed, or not iOS). */
export function installHint(env: InstallEnv): 'ios' | null {
  return isIOS(env.userAgent, env.maxTouchPoints) && !isInstalled(env) ? 'ios' : null
}

export function readInstallEnv(): InstallEnv {
  if (typeof navigator === 'undefined') return { userAgent: '', displayModeStandalone: false }
  const nav = navigator as Navigator & { standalone?: boolean }
  let displayModeStandalone = false
  try {
    displayModeStandalone = typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches
  } catch {
    /* ignore */
  }
  return {
    userAgent: nav.userAgent,
    standalone: nav.standalone,
    displayModeStandalone,
    maxTouchPoints: nav.maxTouchPoints,
  }
}

export function installHintDismissed(): boolean {
  try {
    return localStorage.getItem(INSTALL_HINT_KEY) === '1'
  } catch {
    return false
  }
}
export function dismissInstallHint(): void {
  try {
    localStorage.setItem(INSTALL_HINT_KEY, '1')
  } catch {
    /* ignore */
  }
}

// Android Chrome: the browser fires beforeinstallprompt once the app qualifies; keep it for the Install button.
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

let deferred: BeforeInstallPromptEvent | null = null
const listeners = new Set<() => void>()
const notify = () => listeners.forEach((l) => l())

/** Call once at startup, before React mounts, so the event is not missed. */
export function captureInstallPrompt(target: Pick<Window, 'addEventListener'>): void {
  target.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferred = e as BeforeInstallPromptEvent
    notify()
  })
  target.addEventListener('appinstalled', () => {
    deferred = null
    notify()
  })
}

export function getInstallPrompt(): BeforeInstallPromptEvent | null {
  return deferred
}
export function subscribeInstallPrompt(l: () => void): () => void {
  listeners.add(l)
  return () => {
    listeners.delete(l)
  }
}
export function useInstallPrompt(): BeforeInstallPromptEvent | null {
  return useSyncExternalStore(subscribeInstallPrompt, getInstallPrompt, () => null)
}

/** Shows the browser's install dialog. Returns true when the user accepted. */
export async function promptInstall(): Promise<boolean> {
  const e = deferred
  if (!e) return false
  deferred = null
  notify()
  try {
    await e.prompt()
    const { outcome } = await e.userChoice
    return outcome === 'accepted'
  } catch {
    return false
  }
}

/** Tests only. */
export function resetInstallPrompt(): void {
  deferred = null
  listeners.clear()
}
