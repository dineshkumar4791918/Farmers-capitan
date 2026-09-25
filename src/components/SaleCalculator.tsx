import { useMemo, useState, type ReactNode } from 'react'
import type { Translate } from '../i18n'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import type { TargetSummary } from '../calc/summary'
import {
  costPerKilo,
  hasCostPerKilo,
  projectTo,
  saleFigures,
  type CostPerKilo,
  type Projection,
} from '../calc/costPerKilo'
import type { Batch } from '../db/types'
import { fromPaise, money, num, toPaise } from '../lib/format'
import { Field, NumberInput, Sheet } from './ui'

const RATE_KEY = 'fc:saleRate:'

/** Last rate per kg live weight (paise) typed into the sale calculator on this phone, per farm. */
export function loadSaleRate(farmId: string): number | undefined {
  try {
    const v = parseInt(localStorage.getItem(RATE_KEY + farmId) ?? '', 10)
    return v > 0 ? v : undefined
  } catch {
    return undefined
  }
}

export function saveSaleRate(farmId: string, paise: number): void {
  try {
    if (paise > 0) localStorage.setItem(RATE_KEY + farmId, String(paise))
    else localStorage.removeItem(RATE_KEY + farmId)
  } catch {
    /* ignore */
  }
}

/** "₹68.38/kg" */
function perKg(t: Translate, paise: number | undefined): string {
  return paise === undefined ? '–' : `${money(paise, { decimals: 2 })}${t('breakeven.perKgUnit')}`
}

function Kv({ label, value, sub }: { label: ReactNode; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="kv">
      <span className="k">{label}</span>
      <span className="v">
        {value}
        {sub && <span className="small">{sub}</span>}
      </span>
    </div>
  )
}

/** Big figure block: value, then the before-shared figure in smaller text. */
function Figure({
  label,
  after,
  before,
  dim,
}: {
  label: string
  after: number | undefined
  before: number | undefined
  dim?: string
}) {
  const { t } = useTranslation()
  return (
    <div className="tile">
      <div className="label">{label}</div>
      <div className={'value perkg ' + (after === undefined ? 'dim' : '')}>
        {after === undefined ? (dim ?? '–') : perKg(t, after)}
      </div>
      {after !== undefined && before !== undefined && Math.round(before) !== Math.round(after) && (
        <div className="sub">
          {perKg(t, before)} {t('breakeven.beforeShared')}
        </div>
      )}
    </div>
  )
}

/** Batch page card: cost per live kilo today and projected to a chosen sale day, with the sale calculator. */
export function CostPerKiloCard({ s, batch, sum }: { s: Snapshot; batch: Batch; sum: TargetSummary }) {
  const { t } = useTranslation()
  const c = useMemo(() => costPerKilo(s, batch, sum), [s, batch, sum])
  const [dayText, setDayText] = useState<string | undefined>(undefined)
  const [calcOpen, setCalcOpen] = useState(false)
  if (!hasCostPerKilo(batch.species)) return null

  const saleDay = dayText === undefined ? c.defaultSaleDay : parseInt(dayText, 10)
  const p = saleDay !== undefined && Number.isFinite(saleDay) ? projectTo(c, saleDay) : undefined
  const sold = c.basis === 'sold'
  const kilos = sold ? c.soldKg : c.liveKg
  const rateText = money(c.feedRate, { decimals: 2 })
  const source =
    c.feedRateSource === 'farm'
      ? t('breakeven.rateFromFarm')
      : c.feedRateSource === 'none'
        ? t('breakeven.rateUnknown')
        : ''

  return (
    <div className="card">
      <div className="row between">
        <h2>{t('breakeven.title')}</h2>
        <span className="muted small">{t('breakeven.afterShared')}</span>
      </div>
      <div className="tiles">
        <Figure
          label={sold ? t('breakeven.perKgSold') : `${t('breakeven.perKg')} · ${t('breakeven.today')}`}
          after={c.perKgAfter}
          before={c.perKgBefore}
        />
        {c.active && c.curve && (
          <Figure
            label={`${t('breakeven.projected')} · ${t('breakeven.dayN', { n: p?.saleDay ?? saleDay })}`}
            after={p?.perKgAfter}
            before={p?.perKgBefore}
          />
        )}
      </div>
      {c.perKgAfter === undefined && (
        <p className="muted" style={{ margin: '8px 0 0' }}>
          {c.lastWeightKg === undefined ? t('breakeven.noWeight') : t('breakeven.noKilos')}
        </p>
      )}
      <div style={{ marginTop: 8 }}>
        <Kv
          label={t('breakeven.costToDate')}
          value={money(c.costAfter)}
          sub={c.sharedExpense > 0 ? `${money(c.costBefore)} ${t('breakeven.beforeShared')}` : undefined}
        />
        <Kv
          label={sold ? t('breakeven.soldKg') : t('breakeven.liveKg')}
          value={kilos === undefined ? '–' : `${num(kilos)} kg`}
          sub={!sold && c.lastWeightKg !== undefined ? `${c.count} × ${num(c.lastWeightKg, 2)} kg` : undefined}
        />
      </div>

      {c.active && !c.curve && <p className="hint">{t('breakeven.noCurve')}</p>}
      {c.active && c.curve && (
        <div style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 8 }}>
          <div className="kv">
            <span className="k">{t('breakeven.saleDay')}</span>
            <input
              className="day-input"
              type="number"
              inputMode="numeric"
              step="1"
              min={c.day}
              aria-label={t('breakeven.saleDay')}
              value={dayText ?? String(c.defaultSaleDay ?? '')}
              onChange={(e) => setDayText(e.target.value)}
            />
          </div>
          {p && (
            <>
              <Kv
                label={t('breakeven.onSaleDay')}
                value={`${num(p.liveKg)} kg`}
                sub={`${p.count} ${t('breakeven.birds')} × ${num(p.weightKg, 2)} kg`}
              />
              <Kv
                label={t('breakeven.extraFeed')}
                value={money(p.extraFeedCost)}
                sub={`${num(p.extraFeedKg)} kg × ${rateText}`}
              />
              <Kv
                label={t('breakeven.projectedCost')}
                value={money(p.costAfter)}
                sub={p.costAfter !== p.costBefore ? `${money(p.costBefore)} ${t('breakeven.beforeShared')}` : undefined}
              />
            </>
          )}
          <p className="hint">{t('breakeven.assumptions', { curve: c.curve.name, rate: rateText, source })}</p>
        </div>
      )}

      <button className="btn block" style={{ marginTop: 10 }} onClick={() => setCalcOpen(true)}>
        {t('breakeven.calculator')}
      </button>
      {calcOpen && <SaleCalculatorSheet s={s} c={c} projection={p} open onClose={() => setCalcOpen(false)} />}
    </div>
  )
}

/** Sale calculator: buyer's rate in, revenue / profit / margin / break-even out, for today and the sale day. */
export function SaleCalculatorSheet({
  s,
  c,
  projection,
  open,
  onClose,
}: {
  s: Snapshot
  c: CostPerKilo
  projection?: Projection
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [rate, setRate] = useState(() => fromPaise(loadSaleRate(s.farm.id)))
  const paise = toPaise(rate)
  const change = (v: string) => {
    setRate(v)
    saveSaleRate(s.farm.id, toPaise(v))
  }
  const kilosNow = c.basis === 'sold' ? c.soldKg : c.liveKg
  const now = kilosNow !== undefined ? { f: saleFigures(kilosNow, c.costAfter, paise), cost: c.costAfter } : undefined
  const later = projection
    ? { f: saleFigures(projection.liveKg, projection.costAfter, paise), cost: projection.costAfter }
    : undefined
  const cols = [now, later]
  const tone = (v: number) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '')
  return (
    <Sheet open={open} onClose={onClose} title={t('breakeven.calculator')}>
      <Field label={`${t('breakeven.rate')} (${s.farm.currency})`}>
        <NumberInput value={rate} onChange={(e) => change(e.target.value)} autoFocus />
      </Field>
      <table className="calc-table">
        <thead>
          <tr>
            <th />
            <th>
              {t('breakeven.today')} · {t('breakeven.dayN', { n: c.day })}
            </th>
            <th>{projection ? t('breakeven.dayN', { n: projection.saleDay }) : ''}</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{c.basis === 'sold' ? t('breakeven.soldKg') : t('breakeven.liveKg')}</td>
            {cols.map((x, i) => (
              <td key={i}>{x ? `${num(x.f.liveKg)} kg` : '–'}</td>
            ))}
          </tr>
          <tr>
            <td>{t('breakeven.breakEven')}</td>
            {cols.map((x, i) => (
              <td key={i}>
                <strong>{x ? perKg(t, x.f.breakEvenPerKg) : '–'}</strong>
              </td>
            ))}
          </tr>
          {paise > 0 ? (
            <>
              <tr>
                <td>{t('breakeven.revenue')}</td>
                {cols.map((x, i) => (
                  <td key={i}>{x ? money(x.f.revenue) : '–'}</td>
                ))}
              </tr>
              <tr>
                <td>{t('breakeven.cost')}</td>
                {cols.map((x, i) => (
                  <td key={i}>{x ? money(x.cost) : '–'}</td>
                ))}
              </tr>
              <tr>
                <td>{t('breakeven.profit')}</td>
                {cols.map((x, i) => (
                  <td key={i}>
                    {x ? <strong className={tone(x.f.profit)}>{money(x.f.profit, { sign: true })}</strong> : '–'}
                  </td>
                ))}
              </tr>
              <tr>
                <td>{t('breakeven.margin')}</td>
                {cols.map((x, i) => (
                  <td key={i}>
                    {x && x.f.marginPct !== undefined ? (
                      <span className={tone(x.f.marginPct)}>{num(x.f.marginPct)} %</span>
                    ) : (
                      '–'
                    )}
                  </td>
                ))}
              </tr>
            </>
          ) : (
            <tr>
              <td colSpan={3} style={{ textAlign: 'center', paddingTop: 12 }}>
                {t('breakeven.enterRate')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
      {later && paise > 0 && later.f.breakEvenPerKg !== undefined && projection && (
        <p className="muted small" style={{ margin: '8px 0 0' }}>
          {t('breakeven.sellWindow', {
            be: money(later.f.breakEvenPerKg, { decimals: 2 }),
            rate: money(paise),
            margin: money((paise - later.f.breakEvenPerKg) * 2, { sign: true }),
            day: projection.saleDay,
          })}
        </p>
      )}
      <p className="hint">{t('breakeven.calcHint')}</p>
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.close')}
        </button>
      </div>
    </Sheet>
  )
}
