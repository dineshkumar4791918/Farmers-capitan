// The one breakpoint of the adaptive layout (backlog item 21). Below it the app is the phone app;
// from it upwards the rules in styles.wide.css apply, and `useIsWide` is how a component asks.
import { useSyncExternalStore } from 'react'

/** The narrowest viewport, in CSS pixels, that counts as wide. */
export const WIDE_MIN = 900

export const WIDE_QUERY = `(min-width: ${WIDE_MIN}px)`

export function isWide(width: number): boolean {
  return width >= WIDE_MIN
}

/**
 * Where a sheet is a centred dialog: wide, with a mouse. A tablet on its side is as wide but types
 * on the screen, so its sheet stays the phone's, at the foot and clear of the keyboard. The same
 * condition stands around the dialog rules in styles.wide.css.
 */
export const DIALOG_QUERY = `${WIDE_QUERY} and (hover: hover) and (pointer: fine)`

/** The two halves `useSyncExternalStore` needs to follow one media query. */
function follow(query: string): [(onChange: () => void) => () => void, () => boolean] {
  return [
    (onChange) => {
      const list = globalThis.matchMedia?.(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    () => globalThis.matchMedia?.(query).matches ?? false,
  ]
}

const wide = follow(WIDE_QUERY)
const dialog = follow(DIALOG_QUERY)

/** Whether the viewport is wide right now; re-renders when it crosses the breakpoint. */
export function useIsWide(): boolean {
  return useSyncExternalStore(...wide)
}

/** Whether a sheet is a centred dialog right now, rather than the phone's bottom sheet. */
export function useSheetIsDialog(): boolean {
  return useSyncExternalStore(...dialog)
}
