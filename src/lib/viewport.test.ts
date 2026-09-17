import { describe, expect, it } from 'vitest'
import { keyboardInset, sheetGeometry, visibleBox } from './viewport'

describe('visibleBox', () => {
  it('is null without the VisualViewport API, so the stylesheet keeps inset: 0', () => {
    expect(visibleBox(undefined, 740)).toBeNull()
    expect(visibleBox(null, 740)).toBeNull()
  })

  it('is null when the visible viewport is the whole window', () => {
    expect(visibleBox({ height: 740, offsetTop: 0 }, 740)).toBeNull()
    expect(visibleBox({ height: 739.6, offsetTop: 0 }, 740)).toBeNull()
  })

  it('pins the box to what is visible once the keyboard is up', () => {
    expect(visibleBox({ height: 420, offsetTop: 0 }, 740)).toEqual({ top: 0, height: 420 })
  })

  it('follows the viewport when the page is scrolled inside it', () => {
    expect(visibleBox({ height: 420, offsetTop: 60 }, 740)).toEqual({ top: 60, height: 420 })
  })

  // Item 14. This used to clamp the height to `innerHeight - top`, which cut the box off at the
  // layout viewport's bottom: iOS shifts the visible box down (offsetTop > 0) when the page
  // cannot scroll, and the clamp then left the backdrop short and the sheet hanging below the
  // keyboard line.
  it('keeps the full visible height even when the box starts below the window top', () => {
    expect(visibleBox({ height: 740, offsetTop: 100 }, 740)).toEqual({ top: 100, height: 740 })
    expect(visibleBox({ height: 420, offsetTop: 250 }, 740)).toEqual({ top: 250, height: 420 })
  })

  it('ignores a zero or missing height', () => {
    expect(visibleBox({ height: 0, offsetTop: 0 }, 740)).toBeNull()
    expect(visibleBox({ height: 420, offsetTop: 0 }, 0)).toBeNull()
  })
})

describe('keyboardInset', () => {
  it('is the hidden strip at the bottom of the window', () => {
    expect(keyboardInset({ height: 420, offsetTop: 0 }, 740)).toBe(320)
  })

  it('is zero when nothing is covering the window', () => {
    expect(keyboardInset({ height: 740, offsetTop: 0 }, 740)).toBe(0)
    expect(keyboardInset(undefined, 740)).toBe(0)
  })

  it('is zero when the visible box reaches past the window bottom', () => {
    expect(keyboardInset({ height: 740, offsetTop: 100 }, 740)).toBe(0)
  })
})

describe('sheetGeometry', () => {
  it('leaves the stylesheet alone when there is nothing to correct', () => {
    expect(sheetGeometry(undefined, 740)).toBeNull()
    expect(sheetGeometry({ height: 740, offsetTop: 0 }, 740)).toBeNull()
  })

  it('covers the window and rests the sheet on the keyboard', () => {
    // 740 tall window, 320 of keyboard, visible box 0..420.
    expect(sheetGeometry({ height: 420, offsetTop: 0 }, 740)).toEqual({
      backdropHeight: 740, // never shorter than the window, so nothing shows through undimmed
      sheetBottom: 320, // pushed up off the backdrop's bottom onto the visible box's bottom
      sheetMaxHeight: 386, // 92% of 420, not of 740
      keyboardInset: 320, // a keyboard is under the sheet, so it reserves no home-indicator inset
    })
  })

  it('follows the visible box down when iOS shifts it instead of scrolling the page', () => {
    // The iPhone case: the page cannot scroll, so the visible box starts 250px down and ends at
    // 670. The backdrop still starts at 0 — covering the page above the box as well as behind it.
    expect(sheetGeometry({ height: 420, offsetTop: 250 }, 740)).toEqual({
      backdropHeight: 740,
      sheetBottom: 70,
      sheetMaxHeight: 386,
      keyboardInset: 70,
    })
  })

  it('grows the backdrop when the visible box reaches past the window bottom', () => {
    expect(sheetGeometry({ height: 700, offsetTop: 100 }, 740)).toEqual({
      backdropHeight: 800,
      sheetBottom: 0,
      sheetMaxHeight: 644,
      keyboardInset: 0, // the visible box reaches past the window bottom: nothing is covering it
    })
  })

  it('takes the share it is given', () => {
    expect(sheetGeometry({ height: 400, offsetTop: 0 }, 740, 0.5)?.sheetMaxHeight).toBe(200)
  })

  it('keeps the sheet inside the backdrop whatever the numbers', () => {
    for (const offsetTop of [0, 40, 250, 600]) {
      for (const height of [120, 420, 740, 900]) {
        const g = sheetGeometry({ height, offsetTop }, 740)
        if (!g) continue
        expect(g.sheetBottom).toBeGreaterThanOrEqual(0)
        expect(g.sheetBottom + g.sheetMaxHeight).toBeLessThanOrEqual(g.backdropHeight)
        // The sheet's bottom edge is the visible box's bottom edge, always.
        expect(g.backdropHeight - g.sheetBottom).toBe(offsetTop + height)
        // And the inset it carries is the one `keyboardInset` reports, so the sheet has one
        // reading of "is something covering the bottom of the window" and not two.
        expect(g.keyboardInset).toBe(keyboardInset({ height, offsetTop }, 740))
      }
    }
  })
})
