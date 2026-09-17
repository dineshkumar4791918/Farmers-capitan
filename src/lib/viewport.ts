// Keyboard-safe bottom sheets (backlog item 12, corrected in item 14). A phone's on-screen
// keyboard does not shrink the window: `window.innerHeight` stays what it was, so a
// `position: fixed; inset: 0` backdrop keeps covering the area the keyboard now hides, and the
// sheet's action row ends up behind it. The VisualViewport API reports what is actually visible,
// and these pure helpers turn its numbers into the geometry the overlay needs. Kept out of
// ui.tsx so they can be tested.
//
// This whole file is a fallback. `index.html` asks for `interactive-widget=resizes-content`, and
// a browser that honours it shrinks the LAYOUT viewport for the keyboard, which makes the app
// shell shorter and a `position: fixed` overlay land above the keyboard on its own; `visibleBox`
// then sees a visible box that is the whole window and returns null, and the stylesheet's
// `inset: 0` is all that runs. Chrome 108+ and Firefox 132+ honour it. Safari does not in any
// release shipped by 2026-09-17 — WebKit has an implementation, Safari has not shipped it — which
// is why this code still exists: the owner's phone is an iPhone.
//
// What item 14 changed, after the owner opened a sheet on a real iPhone and saw its title at the
// top of the screen with the undimmed Home page below it:
//
//  * The height is no longer clamped to `innerHeight - offsetTop`. On iOS the visible box can
//    start below the layout viewport's top (`offsetTop > 0`, which is what iOS does when the
//    page itself cannot scroll) and still be a full keyboard-free height tall, so that clamp cut
//    the backdrop short at the layout viewport's bottom.
//  * The backdrop is no longer sized to the visible box. It starts at y = 0 and runs to whichever
//    is lower, the layout viewport's bottom or the visible box's bottom, so it covers the page
//    under EVERY reading of where a `position: fixed` element is anchored. A backdrop that is too
//    tall only wastes pixels that are off screen; one that is too short shows the page through.
//  * The sheet is anchored to the bottom of the VISIBLE box by the gap left under it, and its cap
//    is a share of the visible box in pixels rather than `max-height: 92%` of whatever the
//    backdrop happens to be.

/** The parts of `window.visualViewport` that matter here. */
export interface VisualViewportLike {
  height: number
  offsetTop: number
}

/** A box in layout-viewport coordinates: where the visible viewport starts and how tall it is. */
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
  const height = Math.max(0, Math.round(vv.height))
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

/** The numbers `Sheet` writes as inline styles. All in CSS pixels, all from y = 0. */
export interface SheetGeometry {
  /** Height of `.sheet-back`, which is pinned at `top: 0`. */
  backdropHeight: number
  /** Gap under `.sheet` (a bottom margin) that lands its bottom edge on the visible box's bottom. */
  sheetBottom: number
  /** Cap for `.sheet`: a share of what can be SEEN, never of the window. */
  sheetMaxHeight: number
  /**
   * The hidden strip at the bottom of the window, the same number `keyboardInset` returns. Above
   * zero the sheet's bottom edge is a keyboard's top edge rather than the bottom of the screen,
   * so the home-indicator inset under its last row is empty sheet and nothing else — see
   * `--sheet-safe` in styles.css.
   */
  keyboardInset: number
}

/** The share of the visible box a sheet may fill, matching `.sheet { max-height: 92% }`. */
export const SHEET_SHARE = 0.92

/**
 * Where to put the backdrop and the sheet, or null to leave the stylesheet alone (no keyboard,
 * no VisualViewport API). The backdrop always starts at the top of the layout viewport and is
 * never shorter than it, so the page cannot show through undimmed however the browser anchors a
 * fixed element; the sheet is then pushed up off the backdrop's bottom edge until it rests on
 * the bottom of the visible box.
 */
export function sheetGeometry(
  vv: VisualViewportLike | null | undefined,
  innerHeight: number,
  share: number = SHEET_SHARE,
): SheetGeometry | null {
  const box = visibleBox(vv, innerHeight)
  if (!box) return null
  const visibleBottom = box.top + box.height
  const backdropHeight = Math.max(innerHeight, visibleBottom)
  return {
    backdropHeight,
    sheetBottom: backdropHeight - visibleBottom,
    sheetMaxHeight: Math.max(0, Math.round(box.height * share)),
    keyboardInset: Math.max(0, innerHeight - visibleBottom),
  }
}
