import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { Snapshot } from '../calc/snapshot'
import {
  computeSellSignals,
  costingCounts,
  isRateStale,
  marketRateFor,
  rateAge,
  SELL_SPECIES,
  type SellSignal,
  type SellSpecies,
  type SellVerdict,
} from '../calc/sellSignal'
import { db } from '../db/db'
import { saveMarketRate } from '../db/farm'
import type { Animal } from '../db/types'
import { dateShort, fromPaise, money, num, toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useRole } from '../sync/role'
import { Field, NumberInput, Pill, Select, Sheet } from './ui'
import { CollapsingBanner } from './CollapsingBanner'

/** One result per snapshot, shared by Home, the animal list and the animal page, so moving between them does not recompute it. */
const signalsCache = new WeakMap<Snapshot, Map<string, SellSignal>>()

/** Sell signals for every active goat and sheep, recomputed when the snapshot changes. */
export function useSellSignals(s: Snapshot): Map<string, SellSignal> {
  return useMemo(() => {
    let m = signalsCache.get(s)
    if (!m) {
      m = computeSellSignals(s)
      signalsCache.set(s, m)
    }
    return m
  }, [s])
}

const TONE: Record<SellVerdict, 'ok' | 'warn' | 'bad' | 'dim'> = {
  paying: 'ok',
  breakeven: 'warn',
  costing: 'bad',
  noData: 'dim',
}

export function VerdictPill({ verdict }: { verdict: SellVerdict }) {
  const { t } = useTranslation()
  return <Pill tone={TONE[verdict]}>{t(`sell.${verdict}`)}</Pill>
}

/** Quick "Update rate" sheet: one species, one number, stamped with today's date. */
export function RateSheet({
  s,
  species: initial,
  open,
  onClose,
}: {
  s: Snapshot
  species?: SellSpecies
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const role = useRole()
  const [species, setSpecies] = useState<SellSpecies>(initial ?? 'goat')
  const [rate, setRate] = useState(() => fromPaise(marketRateFor(s.farm, initial ?? 'goat')?.perKgLive))
  const pick = (sp: SellSpecies) => {
    setSpecies(sp)
    setRate(fromPaise(marketRateFor(s.farm, sp)?.perKgLive))
  }
  const valid = parseFloat(rate) > 0
  const save = async () => {
    if (!valid) return
    await saveMarketRate(db, role, s.farm, species, toPaise(rate), s.today)
    toast(t('sell.rateSaved'))
    onClose()
  }
  const current = marketRateFor(s.farm, species)
  return (
    <Sheet open={open} onClose={onClose} title={t('sell.updateRate')}>
      <p className="muted" style={{ marginTop: 0 }}>
        {t('sell.ratePrompt')}
      </p>
      <div className="field-row">
        <Field label={t('animals.species')}>
          <Select
            value={species}
            onChange={(e) => pick(e.target.value as SellSpecies)}
            options={SELL_SPECIES.map((sp) => ({ value: sp, label: t(`species.${sp}`) }))}
          />
        </Field>
        <Field
          label={`${t('sell.ratePerKg')} (${s.farm.currency})`}
          hint={current ? `${t('sell.entered')} ${dateShort(current.enteredOn)}` : t('sell.notSet')}
        >
          <NumberInput value={rate} onChange={(e) => setRate(e.target.value)} autoFocus />
        </Field>
      </div>
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" onClick={save} disabled={!valid}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  )
}

/** Market rate line with its age, greyed when stale, plus an "Update rate" button. */
function RateLine({ s, species, onUpdate }: { s: Snapshot; species: SellSpecies; onUpdate: () => void }) {
  const { t } = useTranslation()
  const rate = marketRateFor(s.farm, species)
  const stale = isRateStale(rate, s.today)
  return (
    <div style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
      <div className="small" style={{ color: 'var(--muted)', marginBottom: 8 }}>
        {rate ? (
          <>
            {t('sell.rate')}:{' '}
            <span style={{ color: stale ? 'var(--muted)' : 'var(--ink)', fontWeight: 600 }}>
              {money(rate.perKgLive)}/kg
            </span>
            {' · '}
            {t('sell.entered')} {dateShort(rate.enteredOn)} ({rateAge(rate, s.today)} {t('sell.daysOld')})
            {stale && <div className="neg">{t('sell.stale')}</div>}
          </>
        ) : (
          `${t('sell.rate')}: ${t('sell.notSet')}`
        )}
      </div>
      <button className="btn block" style={{ minHeight: 40 }} onClick={onUpdate}>
        {rate ? t('sell.updateRate') : t('sell.setRate')}
      </button>
    </div>
  )
}

function Row({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="row between" style={{ alignItems: 'baseline', gap: 12, padding: '3px 0' }}>
      <span className="muted">{label}</span>
      <span className="right">
        <span style={{ fontWeight: 600 }}>{value}</span>
        {sub && <div className="muted small">{sub}</div>}
      </span>
    </div>
  )
}

/** The "Sell signal" card on an animal page. Renders nothing for species without a signal. */
export function SellSignalCard({ s, animal, signal }: { s: Snapshot; animal: Animal; signal?: SellSignal }) {
  const { t } = useTranslation()
  const [rateOpen, setRateOpen] = useState(false)
  if (!signal) return null
  const sp = animal.species as SellSpecies
  const text =
    signal.verdict === 'noData' ? t(`sell.${signal.noDataReason ?? 'noRate'}Text`) : t(`sell.${signal.verdict}Text`)
  const dash = '–'
  return (
    <div className="card">
      <div className="row between">
        <h2>{t('sell.title')}</h2>
        <VerdictPill verdict={signal.verdict} />
      </div>
      <p
        style={{ margin: '0 0 10px', fontWeight: signal.verdict === 'noData' ? 400 : 600 }}
        className={signal.verdict === 'noData' ? 'muted' : ''}
      >
        {text}
      </p>
      <div className="muted small" style={{ marginBottom: 4 }}>
        {t('sell.window')}
      </div>
      <div>
        <Row
          label={t('sell.gain')}
          value={signal.gainKg !== undefined ? `${num(signal.gainKg, 1)} kg` : dash}
          sub={
            signal.fromWeight && signal.toWeight
              ? `${num(signal.fromWeight.kg)} → ${num(signal.toWeight.kg)} kg · ${signal.gainDays} ${t('common.days')}`
              : signal.lastWeight
                ? `${t('sell.lastWeight')} ${num(signal.lastWeight.kg)} kg · ${dateShort(signal.lastWeight.date)}`
                : t('sell.noWeight')
          }
        />
        <Row label={t('sell.feedCost')} value={money(signal.feedCost)} />
        <Row
          label={t('sell.costPerKg')}
          value={signal.feedCostPerKg !== undefined ? money(signal.feedCostPerKg) : dash}
        />
        <Row label={t('sell.gainValue')} value={signal.gainValue !== undefined ? money(signal.gainValue) : dash} />
        <Row
          label={t('sell.valueOnHand')}
          value={signal.valueOnHand !== undefined ? money(signal.valueOnHand) : dash}
          sub={
            signal.valueOnHand !== undefined && signal.rate && signal.lastWeight
              ? `${num(signal.lastWeight.kg)} kg × ${money(signal.rate.perKgLive)}`
              : undefined
          }
        />
      </div>
      <RateLine s={s} species={sp} onUpdate={() => setRateOpen(true)} />
      {rateOpen && <RateSheet s={s} species={sp} open onClose={() => setRateOpen(false)} />}
    </div>
  )
}

/** Home: goats costing more than they gain, or a prompt to set / refresh the goat rate. */
export function SellSignalHome({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const signals = useSellSignals(s)
  const [rateOpen, setRateOpen] = useState(false)
  const counts = useMemo(() => costingCounts(signals.values()), [signals])
  const hasGoats = s.animals.some((a) => a.status === 'active' && a.species === 'goat')
  const goatRate = marketRateFor(s.farm, 'goat')
  const lines = (['goat', 'sheep'] as const).filter((sp) => (counts[sp] ?? 0) > 0)
  const showNoRate = hasGoats && !goatRate
  const showStale = hasGoats && isRateStale(goatRate, s.today)
  if (lines.length === 0 && !showNoRate && !showStale) return null
  return (
    <>
      {lines.length > 0 && (
        <div className="card pad0">
          <ul className="list">
            {lines.map((sp) => (
              <li key={sp}>
                <Link to="/animals?sort=verdict" className="grow row between">
                  <span className="title neg">
                    {t(sp === 'goat' ? 'sell.costingGoats' : 'sell.costingSheep', { count: counts[sp] })}
                  </span>
                  <span className="muted">›</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* The rate prompt is a banner, so it collapses with Home's other banners (item 12) and
          leaves one line with a way back. The decision row above is not a banner: it belongs in
          the middle of the page and stays whatever the farmer hid. */}
      <CollapsingBanner id="rate" label={t('home.hiddenRate')} when={showNoRate || showStale}>
        {(hide) => (
          <div className="banner warn">
            <span className="grow">
              {showNoRate
                ? t('sell.homeNoRate')
                : t('sell.homeStale', { days: goatRate ? rateAge(goatRate, s.today) : 0 })}
            </span>
            <button className="btn" onClick={() => setRateOpen(true)}>
              {showNoRate ? t('sell.setRate') : t('sell.updateRate')}
            </button>
            <button type="button" className="btn ghost" aria-label={t('onboard.hide')} onClick={hide}>
              ✕
            </button>
          </div>
        )}
      </CollapsingBanner>
      {rateOpen && <RateSheet s={s} species="goat" open onClose={() => setRateOpen(false)} />}
    </>
  )
}
