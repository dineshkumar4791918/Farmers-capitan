import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import type { FarmSummary, TargetSummary } from '../calc/summary'
import { layerYear, LAYING_WINDOW_DAYS } from '../calc/layers'
import type { Batch } from '../db/types'
import { money, num } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'
import { Tile } from './ui'
import { VerdictPill } from './SellSignal'

/**
 * Batch page block for a laying flock (Deferred: the layers shape): the laying rate over four
 * weeks, the eggs and eggs per hen, and for the owner what a dozen cost in feed and whether
 * the eggs are paying for it, the goat sell signal's verdict with eggs for weight.
 */
export function LayerTiles({
  s,
  batch,
  sum,
  f,
}: {
  s: Snapshot
  batch: Batch
  sum: TargetSummary
  f: Pick<FarmSummary, 'grownPurchases'>
}) {
  const { t } = useTranslation()
  const y = useMemo(
    () => layerYear(s, batch, sum, f.grownPurchases.length ? [...s.feedPurchases, ...f.grownPurchases] : undefined),
    [s, batch, sum, f],
  )
  return (
    <>
      <div className="row between">
        <h2>
          {t('layers.title')} · {t('onTrack.dayN', { n: y.day })}
        </h2>
        <OwnerOnly>
          <VerdictPill verdict={y.verdict} />
        </OwnerOnly>
      </div>
      <div className="tiles">
        <Tile
          label={t('layers.layRate')}
          value={y.layRate !== undefined ? `${num(y.layRate * 100, 0)} %` : '–'}
          sub={t('layers.layRateHint', { days: LAYING_WINDOW_DAYS })}
        />
        <Tile
          label={t('layers.eggs')}
          value={num(y.eggs)}
          sub={
            y.eggsPerHen !== undefined
              ? t('layers.perHenLife', { n: num(y.eggsPerHen, 1), total: num(y.eggsTotal) })
              : t('layers.noEggs')
          }
        />
        <OwnerOnly>
          <Tile
            label={t('layers.feedPerDozen')}
            value={y.feedPerDozen !== undefined ? money(y.feedPerDozen, { decimals: 2 }) : '–'}
            sub={
              y.eggPrice !== undefined
                ? t('layers.eggPrice', { price: money(y.eggPrice, { decimals: 2 }) })
                : t('layers.noPrice')
            }
          />
          <Tile
            label={t('layers.verdictTile')}
            value={
              y.verdict === 'noData'
                ? '–'
                : t(
                    y.verdict === 'paying'
                      ? 'layers.paying'
                      : y.verdict === 'costing'
                        ? 'layers.costing'
                        : 'layers.breakeven',
                  )
            }
            sub={
              y.eggValue !== undefined
                ? `${t('layers.eggsWorth')} ${money(y.eggValue)} · ${t('detail.feed')} ${money(y.feedCost)}`
                : y.noDataReason === 'noEggs'
                  ? t('layers.noEggs')
                  : t('layers.noPrice')
            }
          />
        </OwnerOnly>
      </div>
    </>
  )
}
