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
 */
export function SplitRoute({ list, isIndex }: { list: ReactElement; isIndex: boolean }) {
  const { pathname } = useLocation()
  if (!useIsWide()) return isIndex ? list : <Outlet />
  return (
    <div className="split" data-nothing-open={isIndex || undefined}>
      <div className="split-list">{list}</div>
      {/* Keyed: another item is another page, so it starts at the top with no sheet open. */}
      <div className="split-detail" key={pathname}>
        <Outlet />
      </div>
    </div>
  )
}
