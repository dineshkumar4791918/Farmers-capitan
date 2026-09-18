// Pens and plots (item 15). A plot is a pen with `kind: 'plot'` and an area: same table, same
// cost sharing, because a field and a shed are the one thing — a place whose costs belong to
// whoever is standing on it. These two say which is which for the screens that show one or the
// other, and nothing else in the app has to care.

import type { Pen } from '../db/types'
import type { Snapshot } from './snapshot'

export const isPlot = (p: Pick<Pen, 'kind'>): boolean => p.kind === 'plot'

/** The farm's plots: fields and groves, where crops are planted. */
export function plotsOf(s: Pick<Snapshot, 'pens'>): Pen[] {
  return s.pens.filter(isPlot)
}

/** The farm's pens: sheds, where animals are kept. A pen from before item 15 says nothing and is one. */
export function pensOf(s: Pick<Snapshot, 'pens'>): Pen[] {
  return s.pens.filter((p) => !isPlot(p))
}
