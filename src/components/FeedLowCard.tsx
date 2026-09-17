import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { FeedStock } from '../calc/feed'
import { num } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'

/** Under this many days of cover, an item is worth a trip to town today (item 13). */
export const LOW_DAYS = 5

/**
 * Answer 3 of the morning screen: enough feed to get through.
 *
 * Days left per item has been computed since item 5 and nothing showed it outside the Feed
 * tab; running out is what ruins a morning. The stocks are passed in rather than read here,
 * because they are a lifetime figure that Home gets by streaming (src/db/loaders.ts) and this
 * card is only the four lines that show it. A ration carries `daysLeft: null` by design —
 * it is made to order and holds no stock — so it never warns here; its ingredients do.
 * Add goes to the Feed tab, where a purchase is recorded against the item.
 */
export function FeedLowCard({ stocks }: { stocks: FeedStock[] }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const low = useMemo(
    () =>
      stocks
        .filter((st) => st.daysLeft !== null && st.daysLeft < LOW_DAYS)
        .sort((a, b) => (a.daysLeft ?? 0) - (b.daysLeft ?? 0)),
    [stocks],
  )
  if (low.length === 0) return null
  return (
    <div className="card pad0">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('home.feedLow')}
      </div>
      <ul className="list">
        {low.map((st) => {
          const unit = t(`units.${st.item.unit}`)
          return (
            <li key={st.item.id}>
              <div className="grow">
                <div className="title">{st.item.name}</div>
                {/* Two lines, as everywhere else on Home: the days of cover decide whether the
                    farmer buys today, so they lead; what is left in the store follows. */}
                <div className="meta two-line">
                  <span className="lead neg">
                    {num(st.daysLeft ?? 0, 0)} {t('feed.daysLeft')}
                  </span>
                  <span className="rest">
                    {t('feed.stock')}: {num(st.stockQty)} {unit}
                  </span>
                </div>
              </div>
              {/* Only an owner records a purchase, so only an owner is offered the way there. */}
              <OwnerOnly>
                <button className="btn" style={{ minHeight: 36 }} onClick={() => nav('/feed')}>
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
