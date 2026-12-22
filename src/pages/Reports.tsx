import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { Chips, Money, PageHead, RowBody } from '../components/ui'
import { PairedBars } from '../components/charts'
import { ReportTable } from '../components/ReportTable'
import { feedUsage, lastMonths, monthlyCashFlow, outputTotals, periodFrom, productCash } from '../calc/reports'
import { gainPerRupeeByPen, rankByGroup } from '../calc/decisions'
import { useSellSignals } from '../components/SellSignal'
import { money, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { rupees, toCsv, type CsvRow } from '../lib/csv'
import { shareOrDownload } from '../lib/share'
import { useToast } from '../hooks/useToast'
import { useIsWide } from '../lib/wide'

type Period = '3' | '6' | '12' | 'all'

/**
 * Lifetime figures (a month-by-month report is the whole history by definition), so this screen reads the whole history rather than the
 * window every other screen runs on. See src/components/FullPage.tsx.
 */
export default function Reports(_: PageProps) {
  return <FullPage>{(s, f) => <ReportsBody s={s} f={f} />}</FullPage>
}

function ReportsBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  // On a wide screen the chart and the ranking have their figures in a table beside them.
  const wide = useIsWide()
  // The cash-flow axis in the language on screen: Jan…Dec, or ஜன…டிச. The chart drops whole
  // labels when the widest will not fit its slot (components/charts.tsx), never clipping one.
  const monthLabel = t('reports.monthsShort').split(' ')
  const [period, setPeriod] = useState<Period>('6')
  const monthsN = period === 'all' ? null : parseInt(period, 10)
  const months = useMemo(() => {
    if (monthsN !== null) return lastMonths(s.today, monthsN)
    const dates = [
      ...s.animals.map((a) => a.entryDate),
      ...s.batches.map((b) => b.entryDate),
      ...s.expenses.map((e) => e.periodStart),
      ...s.feedPurchases.map((p) => p.date),
      ...productCash(s).map((p) => p.date),
    ]
    const first = dates.length ? dates.reduce((a, b) => (a < b ? a : b)) : s.today
    const [fy, fm] = first.split('-').map(Number)
    const [ty, tm] = s.today.split('-').map(Number)
    return lastMonths(s.today, Math.min(36, (ty - fy) * 12 + (tm - fm) + 1))
  }, [s, monthsN])
  const from = periodFrom(s.today, monthsN)
  const flow = useMemo(() => monthlyCashFlow(s, months), [s, months])
  const totals = flow.reduce((acc, r) => ({ revenue: acc.revenue + r.revenue, cost: acc.cost + r.cost }), {
    revenue: 0,
    cost: 0,
  })
  // Feed used includes the farm's own grass at what it cost to grow (item 17).
  const signals = useSellSignals(s, f)
  // Cull or buy again, and which pen's ration pays (Deferred: decisions over the ledger).
  const bySource = useMemo(() => rankByGroup(s, f.targets, 'source'), [s, f])
  const byBreed = useMemo(() => rankByGroup(s, f.targets, 'breed'), [s, f])
  const byPen = useMemo(() => gainPerRupeeByPen(s, signals), [s, signals])
  const usage = useMemo(
    () =>
      feedUsage(s, from, s.today, f.grownPurchases.length > 0 ? [...s.feedPurchases, ...f.grownPurchases] : undefined),
    [s, f, from],
  )
  const outputs = useMemo(() => outputTotals(s, from, s.today), [s, from])
  const ranking = useMemo(() => [...f.targets.values()].sort((a, b) => b.profitAfter - a.profitAfter), [f])
  const maxAbs = Math.max(1, ...ranking.map((r) => Math.abs(r.profitAfter)))
  const batches = useMemo(() => [...f.targets.values()].filter((x) => x.type === 'batch'), [f])
  const hasFlow = flow.some((r) => r.revenue || r.cost)

  const exportCsv = async (name: string, header: string[], rows: CsvRow[]) => {
    const file = new File([toCsv(header, rows)], `${name}-${s.today}.csv`, { type: 'text/csv' })
    try {
      await shareOrDownload(file)
      toast(t('reports.exported'))
    } catch (e) {
      if ((e as Error).name !== 'AbortError') throw e
    }
  }
  const penName = (id?: string) => s.pens.find((p) => p.id === id)?.name ?? ''
  const targetName = (type: string, id: string) =>
    type === 'pen'
      ? penName(id)
      : type === 'animal'
        ? (s.animals.find((a) => a.id === id)?.tagNo ?? '')
        : (s.batches.find((b) => b.id === id)?.name ?? '')
  const exportAnimals = () =>
    exportCsv(
      'animals',
      [
        'type',
        'name',
        'species',
        'status',
        'pen',
        'entry_date',
        'days_on_farm',
        'count',
        'purchase',
        'feed_kg',
        'feed_cost',
        'health_cost',
        'direct_expense',
        'shared_expense',
        'output_revenue',
        'sale_revenue',
        'first_weight_kg',
        'last_weight_kg',
        'adg_kg',
        'fcr',
        'profit_before_shared',
        'profit_after_shared',
      ],
      ranking.map((r) => {
        const row = r.type === 'animal' ? s.animals.find((a) => a.id === r.id) : s.batches.find((b) => b.id === r.id)
        return [
          r.type,
          r.name,
          r.species,
          r.active ? 'active' : 'exited',
          penName(row?.penId),
          row?.entryDate,
          r.daysOnFarm,
          r.currentCount ?? 1,
          rupees(r.purchasePrice),
          num(r.feedQtyKg, 2),
          rupees(r.feedCost),
          rupees(r.healthCost),
          rupees(r.directExpense),
          rupees(r.sharedExpense),
          rupees(r.outputRevenue),
          rupees(r.saleRevenue),
          r.firstWeight?.kg,
          r.lastWeight?.kg,
          // A number, not a text: it is below zero for an animal that lost weight.
          r.adgKg !== undefined ? Math.round(r.adgKg * 1000) / 1000 : '',
          r.fcr !== undefined ? Math.round(r.fcr * 100) / 100 : '',
          rupees(r.profitBefore),
          rupees(r.profitAfter),
        ]
      }),
    )
  const exportFeed = () =>
    exportCsv(
      'feed-logs',
      ['date', 'session', 'target_type', 'target', 'feed', 'qty', 'unit', 'cost'],
      [...s.feedLogs]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((l) => {
          const item = s.feedItems.find((x) => x.id === l.feedItemId)
          return [
            l.date,
            l.session,
            l.targetType,
            targetName(l.targetType, l.targetId),
            item?.name,
            l.qty,
            item?.unit,
            rupees(l.costAtLog),
          ]
        }),
    )
  const exportOutputs = () =>
    exportCsv(
      'outputs',
      ['date', 'session', 'target_type', 'target', 'type', 'qty', 'unit', 'price_per_unit', 'disposition', 'revenue'],
      [...s.outputLogs]
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((o) => [
          o.date,
          o.session,
          o.targetType,
          targetName(o.targetType, o.targetId),
          o.type,
          o.qty,
          o.unit,
          rupees(o.pricePerUnit),
          o.disposition,
          o.disposition === 'sold' ? rupees(o.qty * (o.pricePerUnit ?? 0)) : 0,
        ]),
    )
  const exportMoney = () =>
    exportCsv(
      'money',
      ['date', 'kind', 'category', 'target', 'detail', 'amount', 'period_end'],
      [
        ...s.feedPurchases.map((p): CsvRow => [
          p.date,
          'feed_purchase',
          '',
          '',
          `${s.feedItems.find((x) => x.id === p.feedItemId)?.name ?? ''} ${p.qty}`,
          rupees(p.totalCost),
          '',
        ]),
        ...s.expenses.map((e): CsvRow => [
          e.periodStart,
          'expense',
          e.category,
          e.targetType === 'farm' ? 'farm' : targetName(e.targetType, e.targetId ?? ''),
          e.notes,
          rupees(e.amount),
          e.periodEnd,
        ]),
        ...s.healthLogs.map((h): CsvRow => [
          h.date,
          'health',
          h.type,
          targetName(h.targetType, h.targetId),
          h.name,
          rupees(h.cost),
          h.nextDueDate,
        ]),
        // Money in for 'sold', money out for 'bought' and 'cost'.
        ...productCash(s).map((p): CsvRow => [p.date, 'product', p.kind, p.name, p.detail, rupees(p.amount), '']),
      ].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    )

  return (
    <div className="page stack reports-page">
      <PageHead title={t('reports.title')} back />
      <Chips
        value={period}
        onChange={setPeriod}
        options={[
          { value: '3', label: t('reports.m3') },
          { value: '6', label: t('reports.m6') },
          { value: '12', label: t('reports.m12') },
          { value: 'all', label: t('reports.all') },
        ]}
      />
      {/* The profit hero (docs/REDESIGN.md): the one figure, big, with what went in and out under it. */}
      <div className="hero">
        <div className="eyebrow">
          {t('reports.profitHero', {
            period: t(
              period === 'all'
                ? 'reports.all'
                : period === '3'
                  ? 'reports.m3'
                  : period === '6'
                    ? 'reports.m6'
                    : 'reports.m12',
            ),
          })}
        </div>
        <div className="big-num">
          <Money v={totals.revenue - totals.cost} sign />
        </div>
        <div className="hero-stats">
          <div>
            <div className="k">{t('reports.revenue')}</div>
            <div className="v">{money(totals.revenue)}</div>
          </div>
          <div>
            <div className="k">{t('reports.cost')}</div>
            <div className="v">{money(totals.cost)}</div>
          </div>
        </div>
      </div>

      <div className="card report-card">
        <h2>{t('reports.cashflow')}</h2>
        {hasFlow ? (
          <div className="report-pair">
            <PairedBars
              aLabel={t('reports.revenue')}
              bLabel={t('reports.cost')}
              rows={flow.map((r) => ({
                label:
                  monthLabel[parseInt(r.month.slice(5), 10) - 1] +
                  (months.length > 12 ? `'${r.month.slice(2, 4)}` : ''),
                a: r.revenue,
                b: r.cost,
                title: r.month,
              }))}
            />
            {wide && (
              <ReportTable
                caption={t('reports.cashflow')}
                columns={[
                  { key: 'month', label: t('reports.month') },
                  { key: 'in', label: t('reports.moneyIn'), numeric: true },
                  { key: 'out', label: t('reports.moneyOut'), numeric: true },
                  { key: 'net', label: t('reports.net'), numeric: true },
                ]}
                rows={flow.map((r) => ({
                  month: `${monthLabel[parseInt(r.month.slice(5), 10) - 1]} ${r.month.slice(0, 4)}`,
                  in: money(r.revenue),
                  out: money(r.cost),
                  net: <Money v={r.profit} sign />,
                }))}
                foot={{
                  month: t('common.total'),
                  in: money(totals.revenue),
                  out: money(totals.cost),
                  net: <Money v={totals.revenue - totals.cost} sign />,
                }}
              />
            )}
          </div>
        ) : (
          <div className="empty">{t('reports.noData')}</div>
        )}
        <p className="hint">{t('reports.cashHint')}</p>
      </div>

      <div className="card pad0 report-card">
        <div style={{ padding: '12px 14px 0' }}>
          <h2>{t('reports.ranking')}</h2>
        </div>
        {ranking.length === 0 ? (
          <div className="empty">{t('common.empty')}</div>
        ) : (
          <div className="report-pair">
            <ul className="list">
              {ranking.map((r) => (
                <li key={`${r.type}:${r.id}`} className="clickable">
                  <RowBody onClick={() => nav(r.type === 'animal' ? `/animals/${r.id}` : `/batches/${r.id}`)}>
                    <div className="grow">
                      <div className="row between">
                        <span className="title">
                          {r.name}
                          {!r.active && (
                            <span className="pill dim" style={{ marginLeft: 6 }}>
                              {r.type === 'animal' ? t('animals.sold') : t('animals.closed')}
                            </span>
                          )}
                        </span>
                        <span className="amt">
                          <Money v={r.profitAfter} sign />
                        </span>
                      </div>
                      <div className="bar" style={{ height: 6, marginTop: 6 }}>
                        <span
                          style={{
                            width: `${(Math.abs(r.profitAfter) / maxAbs) * 100}%`,
                            background: r.profitAfter >= 0 ? 'var(--green)' : 'var(--red)',
                          }}
                        />
                      </div>
                    </div>
                  </RowBody>
                </li>
              ))}
            </ul>
            {wide && (
              <ReportTable
                caption={t('reports.ranking')}
                columns={[
                  { key: 'name', label: t('common.name') },
                  { key: 'revenue', label: t('reports.revenue'), numeric: true },
                  { key: 'cost', label: t('reports.cost'), numeric: true },
                  { key: 'profit', label: t('reports.profit'), numeric: true },
                ]}
                rows={ranking.map((r) => ({
                  name: r.name,
                  revenue: money(r.revenue),
                  cost: money(r.costBeforeShared + r.sharedExpense),
                  profit: <Money v={r.profitAfter} sign />,
                }))}
              />
            )}
          </div>
        )}
      </div>

      {/* A seller or a breed is judged on what its animals earned, sold and standing alike;
          one group is a list, not a comparison, so the card waits for a second. */}
      {(['source', 'breed'] as const).map((by) => {
        const rows = by === 'source' ? bySource : byBreed
        if (rows.length < 2) return null
        return (
          <div className="card" key={by}>
            <h2>{t(by === 'source' ? 'reports.bySource' : 'reports.byBreed')}</h2>
            <ul className="timeline">
              {rows.map((r) => (
                <li key={r.key || '~'}>
                  <span className="d">
                    {r.heads} {t('reports.head')}
                  </span>
                  <span>
                    {r.key || t('reports.groupUnknown')}
                    <span className="muted">
                      {r.avgAdgKg !== undefined ? ` · ${t('reports.adgShort')} ${num(r.avgAdgKg * 1000, 0)} g` : ''}
                      {r.avgFcr !== undefined ? ` · ${t('detail.fcr')} ${num(r.avgFcr, 1)}` : ''}
                    </span>
                  </span>
                  <span className="right">
                    <Money v={r.avgProfit} sign />
                  </span>
                </li>
              ))}
            </ul>
            <p className="hint">{t('reports.groupHint')}</p>
          </div>
        )
      })}
      {byPen.length > 0 && (
        <div className="card">
          <h2>{t('reports.gainPerRupee')}</h2>
          <ul className="timeline">
            {byPen.map((r) => (
              <li key={r.penId}>
                <span className="d">
                  {r.kgPer100 !== undefined ? t('reports.kgPer100', { kg: num(r.kgPer100, 2) }) : '–'}
                </span>
                <span>
                  {r.name}
                  <span className="muted">
                    {' '}
                    · {r.heads} {t('reports.head')}
                    {r.fed.length ? ` · ${r.fed.join(', ')}` : ''}
                  </span>
                </span>
                <span className="right">{money(r.feedCost)}</span>
              </li>
            ))}
          </ul>
          <p className="hint">{t('reports.gainPerRupeeHint')}</p>
        </div>
      )}
      {usage.length > 0 && (
        <div className="card">
          <h2>{t('reports.feedUsage')}</h2>
          <ul className="timeline">
            {usage.map((u) => (
              <li key={u.itemId}>
                <span className="d">
                  {num(u.qty)} {t(`units.${u.unit}`)}
                </span>
                <span>
                  {u.name}
                  {u.ration && <span className="muted"> · {t('ration.dryEq', { kg: num(u.dryKg, 2) })}</span>}
                </span>
                <span className="right">{money(u.cost)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {outputs.length > 0 && (
        <div className="card">
          <h2>{t('reports.outputs')}</h2>
          <ul className="timeline">
            {outputs.map((o) => (
              <li key={o.type + o.unit}>
                <span className="d">
                  {num(o.qty)} {unitLabel(t, o.unit)}
                </span>
                <span>{t(`log.${o.type}`)}</span>
                <span className="right">{money(o.revenue)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {batches.length > 0 && (
        <div className="card">
          <h2>{t('reports.mortality')}</h2>
          <ul className="timeline">
            {batches.map((b) => (
              <li key={b.id}>
                <span className="d">{num(b.mortalityPct ?? 0)} %</span>
                <span>{b.name}</span>
                <span className="right">
                  {b.deaths} / {(b.initialCount ?? 0) + (b.addedCount ?? 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <h2>{t('reports.export')}</h2>
        <div className="action-grid plain">
          <button className="btn" onClick={exportAnimals}>
            <span className="u-1line">{t('reports.exportAnimals')}</span>
          </button>
          <button className="btn" onClick={exportFeed}>
            <span className="u-1line">{t('reports.exportFeed')}</span>
          </button>
          <button className="btn" onClick={exportOutputs}>
            <span className="u-1line">{t('reports.exportOutputs')}</span>
          </button>
          <button className="btn" onClick={exportMoney}>
            <span className="u-1line">{t('reports.exportMoney')}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
