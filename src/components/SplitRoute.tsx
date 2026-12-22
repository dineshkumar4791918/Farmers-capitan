import type { ReactElement } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useIsWide } from '../lib/wide'

/**
 * The layout route of a list and its items (backlog item 21). A phone shows one or the other, the
 * list at its own address and the item at any other. A wide screen shows both, and the list stays
 * mounted while the item beside it changes, so its search, filters and scroll survive a choice.
 *
 * `data-nothing-open` is the wide list at its own address. That lasts only while the list has no
 * row to open (useOpenFirst), and the stylesheet then gives the empty card the whole width.
 *
 * Both widths draw the same elements in the same places, and only the classes and what is left out
 * differ: a window resized across the breakpoint must not remount the item, or a sheet open on it
 * would be lost with what was typed. Without a class the elements are plain blocks, which on a
 * phone lay the page out as if they were not there.
 */
export function SplitRoute({ list, isIndex }: { list: ReactElement; isIndex: boolean }) {
  const { pathname } = useLocation()
  const wide = useIsWide()
  return (
    <div className={wide ? 'split' : undefined} data-nothing-open={(wide && isIndex) || undefined}>
      {(wide || isIndex) && (
        <div className={wide ? 'split-list' : undefined} key="list">
          {list}
        </div>
      )}
      {/* Keyed: another item is another page, so it starts at the top with no sheet open. */}
      {(wide || !isIndex) && (
        <div className={wide ? 'split-detail' : undefined} key={pathname}>
          <Outlet />
        </div>
      )}
    </div>
  )
}
