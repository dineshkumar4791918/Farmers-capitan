import type { ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { useFullSnapshot, useFullSummary } from '../hooks/useSnapshot'

/**
 * Wraps a screen whose numbers are lifetime figures — an animal's feed cost, its FCR, its
 * profit, a month-by-month report — and hands it the whole history once it has loaded.
 *
 * There is no honest way to window these. What a goat has cost is every feed log that goat ever
 * had, and a profit computed from the last four months would be a smaller, wrong number shown
 * without a word. So the whole history is read, but only while one of these four screens is
 * open, and never for the morning screen, the day's log list or a form.
 *
 * The wait is the read, not a network call: on the farms this app is for it is imperceptible,
 * and on a farm large enough to notice, the alternative was that same wait on every screen.
 */
export function FullPage({ children }: { children: (s: FullSnapshot, f: FarmSummary) => ReactElement | null }) {
  const { t } = useTranslation()
  const s = useFullSnapshot()
  const f = useFullSummary()
  if (s === null) return null // the farm went while the screen was open; App shows the welcome
  if (!s || !f)
    return (
      <div className="page stack">
        <p className="muted" role="status">
          {t('common.loading')}
        </p>
      </div>
    )
  return children(s, f)
}
