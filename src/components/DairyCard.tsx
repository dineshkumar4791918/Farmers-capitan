import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import type { FarmSummary, TargetSummary } from '../calc/summary'
import { dairyYear, DRY_AFTER_DAYS, MILK_RECENT_DAYS, MILK_WINDOW_DAYS } from '../calc/dairy'
import type { Animal } from '../db/types'
import { dateShort, money, num } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'
import { Pill, Tile } from './ui'
import { VerdictPill } from './SellSignal'
import { LineChart } from './charts'

/**
 * Animal page block for a cow or a buffalo (Deferred: the dairy shape): litres a day this week
 * against the month, days in milk since the last calving, and for the owner the feed a litre
 * cost and whether the milk pays for it. A lactation curve when there are two weeks of it.
 */
export function DairyCard({
  s,
  animal,
  sum,
  f,
}: {
  s: Snapshot
  animal: Animal
  sum: TargetSummary
  f: Pick<FarmSummary, 'grownPurchases'>
}) {
  const { t } = useTranslation()
  const y = useMemo(
    () => dairyYear(s, animal, sum, f.grownPurchases.length ? [...s.feedPurchases, ...f.grownPurchases] : undefined),
    [s, animal, sum, f],
  )
  const points = useMemo(() => y.curve.map((w) => ({ date: `${w.week}`, value: w.litresPerDay, x: w.week })), [y.curve])
  return (
    <>
      <div className="row between">
        <h2>
          {t('dairy.title')}
          {y.daysInMilk !== undefined ? ` · ${t('dairy.dayN', { n: y.daysInMilk })}` : ''}
        </h2>
        {y.dry ? (
          <Pill tone="warn">{t('dairy.dry', { days: y.daysDry })}</Pill>
        ) : (
          <OwnerOnly>
            <VerdictPill verdict={y.verdict} />
          </OwnerOnly>
        )}
      </div>
      <div className="tiles">
        <Tile
          label={t('dairy.perDay')}
          value={y.litresPerDay7 !== undefined ? `${num(y.litresPerDay7, 1)} L` : '–'}
          sub={
            y.litresPerDay28 !== undefined
              ? t('dairy.perDayHint', { d7: MILK_RECENT_DAYS, n: num(y.litresPerDay28, 1), d28: MILK_WINDOW_DAYS })
              : t('dairy.noMilk')
          }
        />
        <Tile
          label={t('dairy.lactation')}
          value={y.lactationFrom ? `${num(y.lactationLitres)} L` : '–'}
          sub={
            y.lactationFrom
              ? t(y.fromCalving ? 'dairy.sinceCalving' : 'dairy.sinceFirst', { date: dateShort(y.lactationFrom) })
              : t('dairy.noMilk')
          }
        />
        <OwnerOnly>
          <Tile
            label={t('dairy.feedPerLitre')}
            value={y.feedPerLitre !== undefined ? money(y.feedPerLitre, { decimals: 2 }) : '–'}
            sub={
              y.milkPrice !== undefined
                ? t('dairy.milkPrice', { price: money(y.milkPrice, { decimals: 2 }) })
                : t('dairy.noPrice')
            }
          />
          <Tile
            label={t('layers.verdictTile')}
            value={
              y.verdict === 'noData'
                ? '–'
                : t(
                    y.verdict === 'paying'
                      ? 'dairy.paying'
                      : y.verdict === 'costing'
                        ? 'dairy.costing'
                        : 'dairy.breakeven',
                  )
            }
            sub={
              y.milkValue !== undefined
                ? `${t('dairy.milkWorth')} ${money(y.milkValue)} · ${t('detail.feed')} ${money(y.feedCost)}`
                : y.noDataReason === 'noMilk'
                  ? t('dairy.noMilk')
                  : t('dairy.noPrice')
            }
          />
        </OwnerOnly>
      </div>
      {y.dry && (
        <p className="hint" style={{ marginTop: 0 }}>
          {t('dairy.dryHint', { days: DRY_AFTER_DAYS })}
        </p>
      )}
      {points.length > 1 && (
        <div className="card">
          <h2>{t('dairy.curve')}</h2>
          <LineChart
            points={points}
            unit="L"
            seriesLabel={t('dairy.perDay')}
            xOf={(p) => Number(p.date)}
            xLabelOf={(x) => t('dairy.weekN', { n: Math.round(x) })}
            labelOf={(p) => t('dairy.weekN', { n: Number(p.date) })}
          />
        </div>
      )}
    </>
  )
}
