// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { DIALOG_QUERY, isWide, useIsWide, useSheetIsDialog, WIDE_MIN, WIDE_QUERY } from './wide'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A MediaQueryList the test can flip, answering only one query. */
function stubMatchMedia(answers = WIDE_QUERY) {
  const list = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', (query: string) => (query === answers ? list : { matches: false }))
  return {
    set(matches: boolean) {
      list.matches = matches
      list.dispatchEvent(new Event('change'))
    },
  }
}

test('wide starts at 900', () => {
  expect(isWide(899)).toBe(false)
  expect(isWide(900)).toBe(true)
  expect(WIDE_QUERY).toBe(`(min-width: ${WIDE_MIN}px)`)
})

test('useIsWide follows the media query', () => {
  const media = stubMatchMedia()
  const { result, unmount } = renderHook(useIsWide)
  expect(result.current).toBe(false)
  act(() => media.set(true))
  expect(result.current).toBe(true)
  act(() => media.set(false))
  expect(result.current).toBe(false)
  unmount()
})

test('a sheet is a dialog on a wide screen with a mouse, and follows the media query', () => {
  expect(DIALOG_QUERY).toBe(`${WIDE_QUERY} and (hover: hover) and (pointer: fine)`)
  const media = stubMatchMedia(DIALOG_QUERY)
  const { result, unmount } = renderHook(useSheetIsDialog)
  expect(result.current).toBe(false)
  act(() => media.set(true))
  expect(result.current).toBe(true)
  act(() => media.set(false))
  expect(result.current).toBe(false)
  unmount()
})

test('useIsWide is false where matchMedia is missing', () => {
  vi.stubGlobal('matchMedia', undefined)
  const { result, unmount } = renderHook(useIsWide)
  expect(result.current).toBe(false)
  unmount()
})
