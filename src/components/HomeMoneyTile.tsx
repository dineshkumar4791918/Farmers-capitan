import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Tile } from './ui'
import { HomeMoney, homeMoney } from './MoneyToggle'
import { useFullSnapshot } from '../hooks/useSnapshot'
import { computeFarm } from '../calc/summary'
import { againstRawSince, productBook } from '../calc/products'
import type { Snapshot } from '../calc/snapshot'
import { addDays } from '../calc/dates'

/**
 * Home's one money tile: profit for the whole farm, with revenue and cost under it.
 *
 * Those three are every log the farm ever had, so this is the only thing on the morning screen
 * that needs the whole history — and it is hidden by default (item 13: the owner asked to be
 * able to keep the figures off the screen while people are standing around). So the history is
 * loaded only once the figures are actually being shown: a phone whose owner leaves money
 * hidden, and every worker's phone, never reads a log older than the window at all.
 *
 * The tile keeps its shape while the figures load, so nothing below it moves when they arrive.
 *
 * `products` is the farm's rows, given only on a farm that makes products (item 22): one more
 * line says what the batches of the last 7 days earned over selling their raw material. The rows
 * in hand say whether there is such a batch, so the line is there, hidden or shown, before the
 * history is; the figure itself is the history's.
 */
export function HomeMoneyTile({ hidden, products }: { hidden: boolean; products?: Snapshot }) {
  const { t } = useTranslation()
  // Hidden means the dashes are the answer, and no history needs reading to write them.
  const s = useFullSnapshot(!hidden)
  const f = useMemo(() => (s ? computeFarm(s) : undefined), [s])
  // The batches of the last 7 days whose product has both prices, without which there is nothing
  // to set against the raw.
  const week = useMemo(() => {
    if (!products) return undefined
    const from = addDays(products.today, -6)
    const priced = new Set(products.products.filter((p) => p.salePrice && p.rawPrice).map((p) => p.id))
    const ids = new Set(
      products.productLogs
        .filter((l) => l.type === 'made' && l.date >= from && priced.has(l.productId))
        .map((l) => l.id),
    )
    return ids.size > 0 ? { from, ids } : undefined
  }, [products])
  const against = useMemo(() => {
    if (!week || !s || !f) return undefined
    const book = productBook(s, { full: { s, f } })
    const known = [...book.byId.values()]
      .flatMap((x) => x.batches)
      .filter((b) => week.ids.has(b.log.id) && b.againstRaw !== undefined).length
    // None worked out is no figure, not a zero.
    return { v: known ? againstRawSince(book, week.from) : undefined, leftOut: known > 0 && known < week.ids.size }
  }, [week, s, f])
  return (
    <Tile
      label={t('home.profit')}
      value={<HomeMoney v={f?.totalProfit} hidden={hidden} />}
      sub={
        <>
          {t('home.revenue')} {homeMoney(f?.totalRevenue, hidden)} · {t('home.cost')} {homeMoney(f?.totalCost, hidden)}
          {week && (
            <span style={{ display: 'block' }}>
              {t('products.againstRawWeek')}: <HomeMoney v={against?.v} hidden={hidden} sign />
              {!hidden && against?.leftOut && ` ${t('products.weekLeftOut')}`}
            </span>
          )}
        </>
      }
    />
  )
}
