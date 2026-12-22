// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { isWide, useIsWide, WIDE_MIN, WIDE_QUERY } from './wide'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** A MediaQueryList the test can flip, answering only the wide query. */
function stubMatchMedia() {
  const list = Object.assign(new EventTarget(), { matches: false })
  vi.stubGlobal('matchMedia', (query: string) => (query === WIDE_QUERY ? list : { matches: false }))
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

test('useIsWide is false where matchMedia is missing', () => {
  vi.stubGlobal('matchMedia', undefined)
  const { result, unmount } = renderHook(useIsWide)
  expect(result.current).toBe(false)
  unmount()
})
