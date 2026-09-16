// Keyboard-safe bottom sheets (backlog item 12). A phone's on-screen keyboard does not shrink
// the window: `window.innerHeight` stays what it was, so a `position: fixed; inset: 0` backdrop
// keeps covering the area the keyboard now hides, and the sheet's action row ends up behind it.
// The VisualViewport API reports what is actually visible, and these pure helpers turn its two
// numbers into the box the backdrop should occupy. Kept out of ui.tsx so they can be tested.

/** The parts of `window.visualViewport` that matter here. */
export interface VisualViewportLike {
  height: number
  offsetTop: number
}

/** A box in window coordinates: where the visible viewport starts and how tall it is. */
export interface VisibleBox {
  top: number
  height: number
}

/**
 * The visible viewport as a box, or null when there is nothing to correct — either the browser
 * has no VisualViewport API, or nothing is covering the window and the stylesheet's `inset: 0`
 * is already right. Rounded to whole pixels so a pinch-zoom fraction does not re-render forever.
 */
export function visibleBox(vv: VisualViewportLike | null | undefined, innerHeight: number): VisibleBox | null {
  if (!vv || !(vv.height > 0) || !(innerHeight > 0)) return null
  const top = Math.max(0, Math.round(vv.offsetTop))
  const height = Math.max(0, Math.min(Math.round(vv.height), innerHeight - top))
  // Within a pixel of the whole window: no keyboard, no zoom, nothing to pin.
  if (top === 0 && height >= innerHeight - 1) return null
  return { top, height }
}

/** How many pixels at the bottom of the window are hidden (the keyboard's height, in practice). */
export function keyboardInset(vv: VisualViewportLike | null | undefined, innerHeight: number): number {
  const box = visibleBox(vv, innerHeight)
  if (!box) return 0
  return Math.max(0, innerHeight - box.top - box.height)
}
