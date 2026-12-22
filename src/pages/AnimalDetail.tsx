import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot, Snapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { MissingItem } from '../components/MissingItem'
import {
  ChoiceField,
  CostBar,
  Field,
  Input,
  Money,
  NumberInput,
  Pill,
  RowBody,
  Select,
  Sheet,
  Tile,
} from '../components/ui'
import { MovePenSheet, OutputSheet, WeightSheet } from '../components/sheets'
import { healthLogPath } from '../components/HealthFields'
import { BirthSheet, MatingSheet } from '../components/BreedingSheets'
import { offspringOf } from '../calc/breeding'
import { targetProgress } from '../calc/target'
import { Link } from 'react-router-dom'
import { Timeline } from '../components/Timeline'
import { LineChart } from '../components/charts'
import { DairyCard } from '../components/DairyCard'
import { WentToProducts } from '../components/ProductCards'
import { isDairy } from '../calc/dairy'
import { SellSignalCard, useSellSignals } from '../components/SellSignal'
import { HealthPlanCard } from '../components/HealthPlan'
import { db } from '../db/db'
import { exitAnimal } from '../db/animals'
import { markBreedingFailed } from '../db/breedings'
import type { Animal, ExitType } from '../db/types'
import { dateShort, num, toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { OwnerOnly } from '../components/OwnerOnly'
import { Action, DetailHero, useObjectUrl } from '../components/DetailHero'
import { speciesIcon } from '../components/SpeciesIcon'
import { useIsOwner } from '../sync/role'

/**
 * Lifetime figures (one animal's whole life on the farm, and its timeline of every log), so this screen reads the whole history rather than the
 * window every other screen runs on. See src/components/FullPage.tsx.
 */
export default function AnimalDetail(_: PageProps) {
  return <FullPage>{(s, f) => <AnimalDetailBody s={s} f={f} />}</FullPage>
}

function AnimalDetailBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const { id = '' } = useParams()
  const loc = useLocation()
  const a = s.animals.find((x) => x.id === id)
  const sum = f.targets.get(`animal:${id}`)
  const [sheet, setSheet] = useState<'weight' | 'output' | 'pen' | 'exit' | 'health' | 'mating' | 'birth' | null>(null)
  const sellSignals = useSellSignals(s, f)
  const isOwner = useIsOwner()
  const photo = useObjectUrl(a?.photo)
  if (!a || !sum) return <MissingItem />
  // Dev-only crash switch for checking the error boundary (item 10); compiled out of production builds.
  if (import.meta.env.DEV && new URLSearchParams(loc.search).get('crash') === '1')
    throw new Error(`Crash test on ${a.tagNo} at ${s.farm.name}`)
  const pen = s.pens.find((p) => p.id === a.penId)
  const close = () => setSheet(null)
  const weights = s.weightLogs
    .filter((w) => w.targetType === 'animal' && w.targetId === id)
    .sort((a, b) => a.date.localeCompare(b.date))
  const mother = a.motherId ? s.animals.find((x) => x.id === a.motherId) : undefined
  const kids = offspringOf(s, id)
  const toProducts = s.outputLogs
    .filter((o) => o.targetType === 'animal' && o.targetId === id && o.type === 'milk' && o.disposition === 'stored')
    .reduce((sum, o) => sum + o.qty, 0)
  const pregnancy = s.breedings.find((b) => b.motherId === id && b.status === 'expecting')
  // Progress towards the sale target (item 12). Nothing at all until a weight is logged.
  const target = a.status === 'active' ? targetProgress(a.targetWeightKg, sum.lastWeight, sum.adgKg) : undefined
  const markFailed = async () => {
    if (pregnancy && confirm(t('common.confirm'))) await markBreedingFailed(db, pregnancy.id)
  }

  return (
    <div className="page stack">
      <DetailHero
        icon={speciesIcon(a.species)}
        photo={photo}
        title={a.tagNo}
        sub={`${t(`species.${a.species}`)} · ${t(`sex.${a.sex}`)}${a.breed ? ` · ${a.breed}` : ''}`}
        pill={
          <Pill tone={a.status === 'active' ? 'ok' : a.status === 'dead' ? 'bad' : 'dim'}>
            {t(`animals.${a.status}`)}
          </Pill>
        }
        stats={[
          { k: t('common.pen'), v: pen?.name ?? t('common.none') },
          { k: t('animals.daysOnFarm'), v: sum.daysOnFarm },
          { k: t('animals.lastWeight'), v: sum.lastWeight ? `${num(sum.lastWeight.kg)} kg` : '–' },
        ]}
        onEdit={isOwner ? () => nav(`/animals/${id}/edit`) : undefined}
      >
        {a.status !== 'active' && (
          <div className="muted small" style={{ marginTop: 'var(--sp-2)' }}>
            {t('detail.exitedOn')} {dateShort(a.exitDate ?? '')} · {a.exitType ? t(`exit.${a.exitType}`) : ''}
          </div>
        )}
        {mother && (
          <div className="muted small" style={{ marginTop: 'var(--sp-2)' }}>
            {t('breeding.mother')}:{' '}
            <Link to={`/animals/${mother.id}`} style={{ textDecoration: 'underline', color: 'var(--on-hero)' }}>
              {mother.tagNo}
            </Link>
          </div>
        )}
        {pregnancy && (
          <div className="muted small" style={{ marginTop: 'var(--sp-2)' }}>
            <Pill tone="warn">{t('breeding.pregnant')}</Pill> {t('breeding.expectedShort')}{' '}
            {dateShort(pregnancy.expectedDate ?? '')}
          </div>
        )}
      </DetailHero>

      <div className="tiles">
        <Tile
          label={t('animals.lastWeight')}
          value={sum.lastWeight ? `${num(sum.lastWeight.kg)} kg` : '–'}
          sub={
            sum.weightGainedKg !== undefined
              ? `${t('detail.weightGained')} ${num(sum.weightGainedKg)} kg`
              : t('animals.noWeight')
          }
        />
        <Tile
          label={t('detail.adg')}
          value={sum.adgKg !== undefined ? `${num(sum.adgKg * 1000, 0)} g` : '–'}
          sub={sum.adgKg !== undefined ? `/ ${t('common.day')}` : undefined}
        />
        <Tile label={t('detail.fcr')} value={sum.fcr !== undefined ? num(sum.fcr, 2) : '–'} sub={t('detail.fcrHint')} />
        <OwnerOnly>
          <Tile
            label={t('animals.profit')}
            value={<Money v={sum.profitAfter} sign />}
            sub={
              <>
                {t('detail.profitBefore')}: <Money v={sum.profitBefore} sign />
              </>
            }
          />
        </OwnerOnly>
      </div>

      {/* A cow is judged on her milk, not her weight (Deferred: the dairy shape). */}
      {isDairy(s, a) && <DairyCard s={s} animal={a} sum={sum} f={f} />}
      {s.farm.makesProducts && <WentToProducts qty={toProducts} unit="litre" />}

      {target && (
        <div className="card">
          <div className="row between">
            <span className="muted">{t('animals.targetProgress')}</span>
            <span>
              {num(target.currentKg)} / {num(target.targetKg)} kg · {num(target.pct, 0)}%
            </span>
          </div>
          <div className="bar" style={{ marginTop: 8 }}>
            <span style={{ width: `${Math.min(100, Math.max(0, target.pct))}%`, background: 'var(--green)' }} />
          </div>
          <div className="muted small" style={{ marginTop: 8 }}>
            {target.reached
              ? t('animals.targetReached')
              : target.projectedDate
                ? `${t('animals.targetBy')} ${dateShort(target.projectedDate)} (${target.daysToTarget} ${t('common.days')})`
                : t('animals.targetNoGain')}
          </div>
        </div>
      )}

      <OwnerOnly>
        {a.status === 'active' && <SellSignalCard s={s} animal={a} signal={sellSignals.get(id)} />}

        <div className="card">
          <h2>{t('detail.costs')}</h2>
          <CostBar
            parts={[
              { label: t('detail.purchase'), value: sum.purchasePrice, color: 'var(--chart-a)' },
              { label: t('detail.feed'), value: sum.feedCost, color: 'var(--amber)' },
              { label: t('detail.health'), value: sum.healthCost, color: 'var(--red)' },
              { label: t('detail.direct'), value: sum.directExpense, color: 'var(--chart-b)' },
              { label: t('detail.shared'), value: sum.sharedExpense, color: 'var(--muted-2)' },
            ]}
          />
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="muted">{t('detail.feedKg')}</span>
            <span>{num(sum.feedQtyKg)} kg</span>
          </div>
          <div className="row between">
            <span className="muted">{t('detail.revenue')}</span>
            <span>
              {t('detail.outputs')} <Money v={sum.outputRevenue} /> · {t('detail.sale')} <Money v={sum.saleRevenue} />
            </span>
          </div>
        </div>
      </OwnerOnly>

      {a.status === 'active' && (
        <div className="stack">
          <div className="action-grid">
            <Action icon="weight" label={t('detail.logWeight')} onClick={() => setSheet('weight')} />
            <Action icon="milk" label={t('log.output')} onClick={() => setSheet('output')} />
            <Action icon="syringe" label={t('health.log')} onClick={() => nav(healthLogPath({ type: 'animal', id }))} />
            <Action icon="move" label={t('detail.movePen')} onClick={() => setSheet('pen')} />
            {isOwner && a.sex === 'female' && !pregnancy && (
              <Action icon="heart" label={t('breeding.mating')} onClick={() => setSheet('mating')} />
            )}
            {isOwner && a.sex === 'female' && (
              <Action icon="baby" label={t('breeding.birth')} onClick={() => setSheet('birth')} />
            )}
            {isOwner && a.sex === 'female' && pregnancy && (
              <Action icon="x" label={t('breeding.markFailed')} onClick={markFailed} />
            )}
          </div>
          <OwnerOnly>
            <button className="btn danger block" onClick={() => setSheet('exit')}>
              {t('detail.exit')}
            </button>
          </OwnerOnly>
        </div>
      )}

      <HealthPlanCard s={s} target={{ type: 'animal', id }} />

      {kids.length > 0 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('breeding.offspring')} ({kids.length})
          </div>
          <ul className="list">
            {kids.map((k) => {
              const ks = f.targets.get(`animal:${k.id}`)
              return (
                <li key={k.id} className="clickable">
                  <RowBody onClick={() => nav(`/animals/${k.id}`)}>
                    <div className="grow">
                      <div className="title">{k.tagNo}</div>
                      <div className="meta">
                        {t(`sex.${k.sex}`)} · {dateShort(k.dob ?? k.entryDate)}
                        {ks?.lastWeight ? ` · ${num(ks.lastWeight.kg)} kg` : ''}
                      </div>
                    </div>
                    {k.status !== 'active' && <span className="pill dim">{t(`animals.${k.status}`)}</span>}
                  </RowBody>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {weights.length > 1 && (
        <div className="card">
          <h2>{t('reports.weightCurve')}</h2>
          <LineChart
            points={weights.map((w) => ({ date: w.date, value: w.weightKg }))}
            unit="kg"
            labelOf={(p) => dateShort(p.date)}
          />
        </div>
      )}

      <div className="card">
        <h2>{t('detail.timeline')}</h2>
        <Timeline s={s} type="animal" id={id} grown={f.grownPurchases} />
      </div>

      {sheet === 'weight' && <WeightSheet s={s} target={{ type: 'animal', id }} open onClose={close} />}
      {sheet === 'output' && <OutputSheet s={s} target={{ type: 'animal', id }} open onClose={close} />}
      {sheet === 'pen' && <MovePenSheet s={s} target={{ type: 'animal', id }} current={a.penId} open onClose={close} />}
      {sheet === 'exit' && <ExitSheet s={s} a={a} lastKg={sum.lastWeight?.kg} open onClose={close} />}
      {sheet === 'mating' && <MatingSheet s={s} mother={a} onClose={close} />}
      {sheet === 'birth' && <BirthSheet s={s} mother={a} breeding={pregnancy} onClose={close} />}
    </div>
  )
}

function ExitSheet({
  s,
  a,
  lastKg,
  open,
  onClose,
}: {
  s: Snapshot
  a: Animal
  lastKg?: number
  open: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const [type, setType] = useState<ExitType>('meat')
  const [date, setDate] = useState(s.today)
  const [kg, setKg] = useState(lastKg ? String(lastKg) : '')
  const [basis, setBasis] = useState<'live' | 'carcass'>('live')
  const [rate, setRate] = useState('')
  const [price, setPrice] = useState('')
  const [notes, setNotes] = useState('')
  const isSale = type === 'live' || type === 'meat'
  const computed = parseFloat(kg) > 0 && parseFloat(rate) > 0 ? parseFloat(kg) * parseFloat(rate) : undefined
  const finalPrice = price ? parseFloat(price) : computed
  const [busy, run] = useBusy()
  const save = () =>
    run(async () => {
      await exitAnimal(db, a.id, {
        exitDate: date,
        exitType: type,
        exitWeightKg: isSale && parseFloat(kg) > 0 ? parseFloat(kg) : undefined,
        exitWeightBasis: type === 'meat' ? basis : undefined,
        exitRatePerKg: isSale && parseFloat(rate) > 0 ? toPaise(rate) : undefined,
        exitPrice: isSale && finalPrice ? toPaise(finalPrice) : undefined,
        exitNotes: notes.trim() || undefined,
      })
      toast(t('log.saved'))
      onClose()
    })
  return (
    <Sheet open={open} onClose={onClose} title={t('exit.title')}>
      <div className="field-row">
        <Field label={t('exit.type')}>
          <Select
            value={type}
            onChange={(e) => setType(e.target.value as ExitType)}
            options={(['meat', 'live', 'dead', 'transferred'] as ExitType[]).map((x) => ({
              value: x,
              label: t(`exit.${x}`),
            }))}
          />
        </Field>
        <Field label={t('common.date')}>
          <Input type="date" value={date} max={s.today} min={a.entryDate} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      {isSale && (
        <>
          <div className="field-row">
            <Field label={`${t('exit.weight')} (kg)`}>
              <NumberInput value={kg} onChange={(e) => setKg(e.target.value)} />
            </Field>
            {type === 'meat' ? (
              <ChoiceField
                label={t('exit.basis')}
                value={basis}
                onChange={setBasis}
                options={[
                  { value: 'live', label: t('exit.liveBasis') },
                  { value: 'carcass', label: t('exit.carcass') },
                ]}
              />
            ) : (
              <div />
            )}
          </div>
          <OwnerOnly>
            <div className="field-row">
              <Field label={`${t('exit.rate')} (${s.farm.currency})`}>
                <NumberInput value={rate} onChange={(e) => setRate(e.target.value)} />
              </Field>
              <Field label={`${t('exit.price')} (${s.farm.currency})`}>
                <NumberInput
                  value={price}
                  placeholder={computed !== undefined ? num(computed, 0) : ''}
                  onChange={(e) => setPrice(e.target.value)}
                />
              </Field>
            </div>
          </OwnerOnly>
        </>
      )}
      <Field label={t('common.notes')}>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn danger" disabled={busy} onClick={save}>
          {t('exit.confirm')}
        </button>
      </div>
    </Sheet>
  )
}
