import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { moneyAlerts } from '../calc/decisions'
import { layerYears } from '../calc/layers'
import { dairyYears } from '../calc/dairy'
import type { TargetSummary } from '../calc/summary'
import { useFullSnapshot, useFullSummary } from '../hooks/useSnapshot'
import { useDeferred } from '../hooks/useDeferred'
import { useIsOwner } from '../sync/role'
import { HomeMoney } from './MoneyToggle'
import { OnTrackRow, useWatchBatches } from './OnTrack'
import { CostingRow, useCostingLines, useSellSignals } from './SellSignal'
import { targetProgress } from '../calc/target'
import { money as fmtMoney, num as numFmt } from '../lib/format'
import { RowBody } from './ui'

/**
 * Answer 4 of the morning screen: anything to decide.
 *
 * Four cards used to compete for the bottom of Home — on track, the costing goats, the best
 * performer and the one needing attention — and three of them said the same thing every day.
 * They are one card now, and a row appears only when something crossed a line:
 *
 * - a batch behind its growth curve, or a week old with no weight taken;
 * - goats whose feed costs more than their gain is worth;
 * - the target losing money, and the best one only when it is actually making any.
 *
 * Every row taps through to where the decision is made: the batch page, the animals list sorted
 * by verdict, the animal or batch itself.
 */
/**
 * Two of the three rows are lifetime figures — what a goat's feed has cost against what it has
 * gained, and which target is making or losing the most — so this card, alone on the morning
 * screen, needs the whole history. It reads it itself, and only once the phone is idle
 * (useDeferred), so the three answers above it are drawn from the window without waiting.
 * Nothing is shown until it has loaded, which is the same as when nothing crossed a line.
 */
export function WorthALook({ hidden }: { hidden: boolean }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const owner = useIsOwner()
  const full = useFullSnapshot(useDeferred())
  const f = useFullSummary(!!full)
  const batches = useWatchBatches(full ?? undefined, f)
  const costing = useCostingLines(full ?? undefined, f)
  const signals = useSellSignals(full ?? undefined, f)
  // An animal past its target weight with a rate to sell at (the board's own line, docs/REDESIGN.md).
  const ready = useMemo(() => {
    if (!full || !f || !owner) return []
    return full.animals
      .filter((a) => a.status === 'active' && a.targetWeightKg)
      .map((a) => {
        const sum = f.targets.get(`animal:${a.id}`)
        const tp = sum ? targetProgress(a.targetWeightKg, sum.lastWeight, sum.adgKg) : undefined
        const sig = signals.get(a.id)
        return tp?.reached && sig?.rate ? { a, sig } : undefined
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
  }, [full, f, owner, signals])
  // Feed bought dearer this month, deaths piling up: the money that moved (Deferred: monthly money alerts).
  const alerts = useMemo(() => (full && owner ? moneyAlerts(full) : []), [full, owner])
  // A laying flock whose eggs are worth less than its feed (Deferred: the layers shape).
  // A cow whose milk is worth less than her feed, or that has gone dry unremarked (Deferred: the dairy shape).
  const dairy = useMemo(
    () =>
      full && f && owner
        ? dairyYears(
            full,
            f.targets,
            f.grownPurchases.length ? [...full.feedPurchases, ...f.grownPurchases] : undefined,
          ).filter((y) => y.verdict === 'costing' || y.dry)
        : [],
    [full, f, owner],
  )
  const costingLayers = useMemo(
    () =>
      full && f && owner
        ? layerYears(
            full,
            f.targets,
            f.grownPurchases.length ? [...full.feedPurchases, ...f.grownPurchases] : undefined,
          ).filter((y) => y.verdict === 'costing')
        : [],
    [full, f, owner],
  )
  if (!full || !f) return null
  // Money rows are the owner's; a worker's phone never receives the prices behind them.
  const worst = owner && f.worst && f.worst.profitAfter < 0 ? f.worst : undefined
  const best = owner && f.best && f.best.profitAfter > 0 ? f.best : undefined
  const money = owner ? costing : []
  if (
    batches.length === 0 &&
    money.length === 0 &&
    !worst &&
    !best &&
    alerts.length === 0 &&
    ready.length === 0 &&
    costingLayers.length === 0 &&
    dairy.length === 0
  )
    return null
  const link = (x: TargetSummary) => (x.type === 'animal' ? `/animals/${x.id}` : `/batches/${x.id}`)
  const perfRow = (x: TargetSummary, label: string) => (
    <li className="clickable" key={label}>
      <RowBody onClick={() => nav(link(x))}>
        <div className="grow">
          <div className="meta">{label}</div>
          <div className="title">{x.name}</div>
        </div>
        <div className="amt">
          <HomeMoney v={x.profitAfter} sign hidden={hidden} />
        </div>
      </RowBody>
    </li>
  )
  return (
    <div className="card pad0">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>
        {t('home.worthLook')}
      </div>
      <ul className="list">
        {batches.map((x) => (
          <OnTrackRow key={x.b.id} {...x} />
        ))}
        {ready.map(({ a, sig }) => (
          <li key={`ready:${a.id}`}>
            <Link to={`/animals/${a.id}`} className="grow row between">
              <span className="title">
                {hidden || sig.valueOnHand === undefined
                  ? t('sell.homeSignalNoMoney', { tag: a.tagNo, kg: numFmt(a.targetWeightKg ?? 0) })
                  : t('sell.homeSignal', {
                      tag: a.tagNo,
                      kg: numFmt(a.targetWeightKg ?? 0),
                      rate: fmtMoney(sig.rate!.perKgLive),
                      value: fmtMoney(sig.valueOnHand),
                    })}
              </span>
              <span className="muted">›</span>
            </Link>
          </li>
        ))}
        {money.map((line) => (
          <CostingRow key={line.species} line={line} />
        ))}
        {dairy.map((y) => (
          <li key={`dairy:${y.animal.id}`}>
            <Link to={`/animals/${y.animal.id}`} className="grow row between">
              <span className={'title' + (y.dry ? '' : ' neg')}>
                {y.dry
                  ? t('home.dairyDry', { name: y.animal.tagNo, days: y.daysDry })
                  : t('home.dairyCosting', { name: y.animal.tagNo })}
              </span>
              <span className="muted">›</span>
            </Link>
          </li>
        ))}
        {costingLayers.map((y) => (
          <li key={`layer:${y.batch.id}`}>
            <Link to={`/batches/${y.batch.id}`} className="grow row between">
              <span className="title neg">{t('home.layersCosting', { name: y.batch.name })}</span>
              <span className="muted">›</span>
            </Link>
          </li>
        ))}
        {alerts.map((a) =>
          a.kind === 'feedPrice' ? (
            <li key={`price:${a.itemId}`}>
              <Link to="/feed" className="grow row between">
                <span className="title neg">{t('home.feedPriceUp', { name: a.name, pct: numFmt(a.pct, 0) })}</span>
                <span className="muted">›</span>
              </Link>
            </li>
          ) : (
            <li key="deaths">
              <Link to="/reports" className="grow row between">
                <span className="title neg">{t('home.deathsMonth', { count: a.count })}</span>
                <span className="amt">
                  <HomeMoney v={-a.value} sign hidden={hidden} />
                </span>
              </Link>
            </li>
          ),
        )}
        {worst && perfRow(worst, t('home.worst'))}
        {best && perfRow(best, t('home.best'))}
      </ul>
    </div>
  )
}
