// The one breakpoint of the adaptive layout (backlog item 21). Below it the app is the phone app;
// from it upwards the rules in styles.wide.css apply, and `useIsWide` is how a component asks.
import { useSyncExternalStore } from 'react'

/** The narrowest viewport, in CSS pixels, that counts as wide. */
export const WIDE_MIN = 900

export const WIDE_QUERY = `(min-width: ${WIDE_MIN}px)`

export function isWide(width: number): boolean {
  return width >= WIDE_MIN
}

function subscribe(onChange: () => void): () => void {
  const list = globalThis.matchMedia?.(WIDE_QUERY)
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

function snapshot(): boolean {
  return globalThis.matchMedia?.(WIDE_QUERY).matches ?? false
}

/** Whether the viewport is wide right now; re-renders when it crosses the breakpoint. */
export function useIsWide(): boolean {
  return useSyncExternalStore(subscribe, snapshot)
}
