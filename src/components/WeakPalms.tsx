import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { rankPalms } from '../calc/standing'
import { useFullSnapshot, useFullSummary } from '../hooks/useSnapshot'
import { num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { Pill, RowBody } from './ui'

/** How many poor bearers Home shows before it stops being a prompt and starts being a list. */
const ROWS = 3

/**
 * The coconut sell signal (item 16). A doe that eats more than she gains is sold; a palm bearing
 * a third of what its neighbours bear is replaced, and the farmer only finds out by comparing
 * them. Only tagged palms can be compared, so on the great majority of farms this card is not
 * there at all.
 *
 * It needs every harvest a palm ever had, which is a lifetime figure, so it loads the full
 * snapshot the way Home's money tile does and renders nothing until it has arrived. Home stays
 * a windowed screen.
 */
export function WeakPalmsCard() {
  const { t } = useTranslation()
  const nav = useNavigate()
  const s = useFullSnapshot()
  const f = useFullSummary()
  if (!s || !f) return null
  const weak = rankPalms(s, f.targets).filter((r) => r.weak)
  if (weak.length === 0) return null
  return (
    <div className="card pad0 weak-palms">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('crops.weakest')} ({weak.length})
      </div>
      <ul className="list">
        {weak.slice(0, ROWS).map(({ year, rank }) => (
          <li key={year.target.row.id} className="clickable">
            <RowBody onClick={() => nav(`/palms/${year.target.row.id}`)}>
              <div className="grow">
                <div className="title">
                  {year.name} <Pill tone="bad">{t('crops.replace')}</Pill>
                </div>
                <div className="meta two-line">
                  <span className="lead neg">
                    {num(year.qtyYear)} {unitLabel(t, year.unit)}
                  </span>
                  <span className="rest">
                    {t('crops.ranked', { n: rank, total: weak.length })} · {t('crops.weakHint')}
                  </span>
                </div>
              </div>
              <span className="meta">›</span>
            </RowBody>
          </li>
        ))}
      </ul>
    </div>
  )
}
