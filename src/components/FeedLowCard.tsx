import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { FeedStock } from '../calc/feed'
import { num } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'

/** Under this many days of cover, an item is worth a trip to town today (item 13). */
export const LOW_DAYS = 5
/** The bar is full at this many days of cover: a fortnight is as far ahead as a farmer buys. */
export const FULL_DAYS = 14
/** Rows on Home before the Feed tab takes over. */
const ROWS = 4

/**
 * Answer 3 of the morning screen: enough feed to get through.
 *
 * Days left per item has been computed since item 5 and nothing showed it outside the Feed
 * tab; running out is what ruins a morning. The stocks are passed in rather than read here,
 * because they are a lifetime figure that Home gets by streaming (src/db/loaders.ts) and this
 * card is only the lines that show it. A ration carries `daysLeft: null` by design — it is
 * made to order and holds no stock — so it never appears here; its ingredients do.
 *
 * The redesign (docs/REDESIGN.md) draws every item with a cover bar, shortest first: red under
 * three days, amber under seven. The card is titled "Feed running out" while anything is
 * under five days, and "Feed stock" otherwise. Add goes to the Feed tab, where a purchase is
 * recorded against the item.
 */
export function FeedLowCard({ stocks }: { stocks: FeedStock[] }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const rows = useMemo(
    () =>
      stocks
        .filter((st) => st.daysLeft !== null)
        .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0))
        .slice(0, ROWS),
    [stocks],
  )
  if (rows.length === 0) return null
  const anyLow = rows.some((st) => (st.daysLeft ?? 0) < LOW_DAYS)
  return (
    <div className="card pad0">
      <div className="section-label">{anyLow ? t('home.feedLow') : t('home.feedStock')}</div>
      <ul className="list">
        {rows.map((st) => {
          const unit = t(`units.${st.item.unit}`)
          const days = st.daysLeft ?? 0
          const tone = days < 3 ? ' bad' : days < 7 ? ' warn' : ''
          return (
            <li key={st.item.id}>
              <div className="grow">
                <div className="title">{st.item.name}</div>
                <div className={'cover' + tone}>
                  <div className="bar">
                    <span style={{ width: `${Math.min(100, (days / FULL_DAYS) * 100)}%` }} />
                  </div>
                  <span className="days">
                    {num(days, 0)} {t('feed.daysLeft')}
                  </span>
                </div>
                <div className="meta">
                  {t('feed.stock')}: {num(st.stockQty)} {unit}
                </div>
              </div>
              {/* Only an owner records a purchase, so only an owner is offered the way there. */}
              <OwnerOnly>
                <button className="btn" style={{ minHeight: 40 }} onClick={() => nav('/feed')}>
                  {t('common.add')}
                </button>
              </OwnerOnly>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
