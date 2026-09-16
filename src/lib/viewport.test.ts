import { describe, expect, it } from 'vitest'
import { keyboardInset, visibleBox } from './viewport'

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

  it('never reaches past the bottom of the window', () => {
    expect(visibleBox({ height: 740, offsetTop: 100 }, 740)).toEqual({ top: 100, height: 640 })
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
})
