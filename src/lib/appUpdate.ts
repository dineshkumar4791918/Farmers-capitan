import { useSyncExternalStore } from 'react'

/**
 * The "new version ready" store. main.tsx feeds it from registerSW(): the service
 * worker never reloads the page on its own; the reload happens only when the user
 * taps Update (applyUpdate), or on the next cold start once every tab is closed.
 */
export interface AppUpdateState {
  /** A new service worker is installed and waiting. */
  needRefresh: boolean
  /** The first service worker finished precaching: the app works offline from now on. */
  offlineReady: boolean
  /** Update tapped; the reload is on its way. */
  applying: boolean
}

/** What registerSW() returns: posts SKIP_WAITING to the waiting worker, and reloads once it controls the page. */
export type Updater = (reloadPage?: boolean) => Promise<void>

let state: AppUpdateState = { needRefresh: false, offlineReady: false, applying: false }
let updater: Updater | null = null
const listeners = new Set<() => void>()

function set(patch: Partial<AppUpdateState>): void {
  state = { ...state, ...patch }
  listeners.forEach((l) => l())
}

export function subscribeAppUpdate(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Stable reference while nothing changed, as useSyncExternalStore requires. */
export function getAppUpdate(): AppUpdateState {
  return state
}

export function markNeedRefresh(): void {
  if (!state.needRefresh) set({ needRefresh: true })
}
export function markOfflineReady(): void {
  if (!state.offlineReady) set({ offlineReady: true })
}

/** Called once at startup with the function registerSW() returned. */
export function bindUpdater(fn: Updater): void {
  updater = fn
}

/** The Update tap. Resolves once the skip-waiting message is sent; the page reloads when the new worker takes over. */
export async function applyUpdate(): Promise<void> {
  if (!state.needRefresh || state.applying) return
  set({ applying: true })
  try {
    await updater?.(true)
  } catch {
    set({ applying: false })
  }
}

export function useAppUpdate(): AppUpdateState {
  return useSyncExternalStore(subscribeAppUpdate, getAppUpdate, getAppUpdate)
}

/** Tests only. */
export function resetAppUpdate(): void {
  state = { needRefresh: false, offlineReady: false, applying: false }
  updater = null
  listeners.clear()
}
