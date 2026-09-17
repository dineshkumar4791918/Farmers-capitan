import { useTranslation } from 'react-i18next'
import { Tile } from './ui'
import { HomeMoney, homeMoney } from './MoneyToggle'
import { useFullSummary } from '../hooks/useSnapshot'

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
 */
export function HomeMoneyTile({ hidden }: { hidden: boolean }) {
  const { t } = useTranslation()
  // Hidden means the dashes are the answer, and no history needs reading to write them.
  const f = useFullSummary(!hidden)
  return (
    <Tile
      label={t('home.profit')}
      value={<HomeMoney v={f?.totalProfit} hidden={hidden} />}
      sub={
        <>
          {t('home.revenue')} {homeMoney(f?.totalRevenue, hidden)} · {t('home.cost')} {homeMoney(f?.totalCost, hidden)}
        </>
      }
    />
  )
}
