import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import type { TargetSummary } from '../calc/summary'
import { fodderLotCost, isFodderType } from '../calc/fodder'
import { cropTypeOf } from '../calc/crop'
import type { Batch } from '../db/types'
import { money, num } from '../lib/format'
import { useIsOwner } from '../sync/role'

/**
 * What a fodder lot has fed (item 17): the kilos cut, the kilos fed back, and, for the owner,
 * what a kilo of it cost to grow, which is the price every goat that ate it paid. Says where
 * the cuttings go, or that they go nowhere yet, because an unlinked fodder crop is the one way
 * the loop stays open.
 */
export function FodderCard({ s, lot, sum }: { s: Snapshot; lot: Batch; sum: TargetSummary }) {
  const { t } = useTranslation()
  const isOwner = useIsOwner()
  const type = cropTypeOf(s, lot)
  if (!isFodderType(type)) return null
  const c = fodderLotCost(s, lot, sum)
  const into = type?.feedItemId ? s.feedItems.find((f) => f.id === type.feedItemId) : undefined
  return (
    <div className="card">
      <h2>{t('crops.fodderCard')}</h2>
      <div className="row between">
        <span className="muted">{t('crops.kgCut')}</span>
        <span>{num(c.kgCut)} kg</span>
      </div>
      <div className="row between">
        <span className="muted">{t('crops.kgFed')}</span>
        <span>{num(c.kgFed)} kg</span>
      </div>
      {isOwner && (
        <div className="row between">
          <span className="muted">{t('crops.costPerKgFeed')}</span>
          <span>{c.perKg !== undefined ? `${money(c.perKg, { decimals: 2 })} / kg` : '–'}</span>
        </div>
      )}
      <div className="muted small" style={{ marginTop: 8 }}>
        {into ? (
          t('crops.fodderHint', { item: into.name })
        ) : isOwner && type ? (
          <Link to={`/more/settings/crop/${type.id}`}>{t('crops.noFeedLink')}</Link>
        ) : (
          t('crops.noFeedLink')
        )}
      </div>
    </div>
  )
}
