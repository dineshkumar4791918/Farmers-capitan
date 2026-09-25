import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import { curveName, curvesFor, isBuiltInCurve, normalizePoints } from '../calc/growthCurve'
import type { GrowthCurve } from '../db/types'
import { num } from '../lib/format'

/** Settings card: list of growth curves on this farm; edit, reset, delete and new happen on the curve page (docs/REDESIGN.md, 7a). */
export function GrowthCurvesCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const custom = s.farm.growthCurves ?? []
  const curves = curvesFor(s.farm)
  const kind = (c: GrowthCurve) =>
    !isBuiltInCurve(c.id)
      ? t('onTrack.custom')
      : custom.some((x) => x.id === c.id)
        ? t('onTrack.edited')
        : t('onTrack.builtIn')
  const last = (c: GrowthCurve) => {
    const p = normalizePoints(c.points)
    return p[p.length - 1]
  }
  return (
    <div className="card pad0">
      <div style={{ padding: '14px 14px 0' }}>
        <h2>{t('onTrack.curves')}</h2>
        <p className="muted small" style={{ margin: '0 0 6px' }}>
          {t('onTrack.curvesHint')}
        </p>
      </div>
      <ul className="list">
        {curves.map((c) => (
          <li key={c.id}>
            <div className="grow">
              {/* Built-in names of ours read Tamil here; a renamed or own curve shows what was typed. */}
              <div className="title">{curveName(c)}</div>
              {/* Three facts; Tamil needs two lines for them at 360 px (item 12, .meta.wrap2). */}
              <div className="meta wrap2">
                {kind(c)} · {normalizePoints(c.points).length} {t('onTrack.rows')}
                {last(c) ? ` · ${t('onTrack.day')} ${last(c).day}: ${num(last(c).weightKg, 2)} kg` : ''}
              </div>
            </div>
            <button className="btn" style={{ minHeight: 36 }} onClick={() => nav(`/more/settings/curve/${c.id}`)}>
              {t('common.edit')}
            </button>
          </li>
        ))}
        <li>
          <button className="btn block" onClick={() => nav('/more/settings/curve/new')}>
            {t('onTrack.newCurve')}
          </button>
        </li>
      </ul>
    </div>
  )
}
