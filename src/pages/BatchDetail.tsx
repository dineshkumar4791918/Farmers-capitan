import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { isLayer } from '../db/types'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { MissingItem } from '../components/MissingItem'
import { CostBar, Money, Pill, Tile } from '../components/ui'
import { MovePenSheet, OutputSheet, WeightSheet } from '../components/sheets'
import { healthLogPath } from '../components/HealthFields'
import { Timeline } from '../components/Timeline'
import { OnTrackTiles } from '../components/OnTrack'
import { LayerTiles } from '../components/LayerTiles'
import { WentToProducts } from '../components/ProductCards'
import { CostPerKiloCard } from '../components/SaleCalculator'
import { BatchEventSheet } from '../components/BatchEventSheet'
import { HealthPlanCard } from '../components/HealthPlan'
import { db } from '../db/db'
import { closeBatch, reopenBatch } from '../db/batches'
import { num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'
import { Action, DetailHero } from '../components/DetailHero'
import { speciesIcon } from '../components/SpeciesIcon'
import { useIsOwner } from '../sync/role'

/**
 * Lifetime figures (one batch's whole run, and its timeline of every log), so this screen reads the whole history rather than the
 * window every other screen runs on. See src/components/FullPage.tsx.
 */
export default function BatchDetail(_: PageProps) {
  return <FullPage>{(s, f) => <BatchDetailBody s={s} f={f} />}</FullPage>
}

function BatchDetailBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id = '' } = useParams()
  const isOwner = useIsOwner()
  const b = s.batches.find((x) => x.id === id)
  const sum = f.targets.get(`batch:${id}`)
  const [sheet, setSheet] = useState<'weight' | 'output' | 'pen' | 'died' | 'sold' | 'added' | 'health' | null>(null)
  if (!b || !sum) return <MissingItem />
  const pen = s.pens.find((p) => p.id === b.penId)
  const close = () => setSheet(null)
  const toProducts = s.outputLogs
    .filter((o) => o.targetType === 'batch' && o.targetId === id && o.type === 'eggs' && o.disposition === 'stored')
    .reduce((total, o) => total + o.qty, 0)
  const toggleClose = async () => {
    if (b.status === 'active') {
      if (!confirm(t('common.confirm'))) return
      await closeBatch(db, id, s.today)
    } else await reopenBatch(db, id)
    toast(t('log.saved'))
  }

  return (
    <div className="page stack">
      <DetailHero
        icon={speciesIcon(b.species)}
        title={b.name}
        sub={`${t(`species.${b.species}`)}${isLayer(b) ? ` · ${t('animals.forEggs')}` : ''}`}
        pill={
          <Pill tone={b.status === 'active' ? 'ok' : 'dim'}>
            {b.status === 'active' ? t('animals.active') : t('animals.closed')}
          </Pill>
        }
        stats={[
          { k: t('common.pen'), v: pen?.name ?? t('common.none') },
          { k: t('animals.daysOnFarm'), v: sum.daysOnFarm },
          { k: t('common.count'), v: `${sum.currentCount} / ${b.initialCount + (sum.addedCount ?? 0)}` },
        ]}
        onEdit={isOwner ? () => nav(`/batches/${id}/edit`) : undefined}
      />

      {isLayer(b) ? <LayerTiles s={s} batch={b} sum={sum} f={f} /> : <OnTrackTiles s={s} batch={b} sum={sum} />}
      {s.farm.makesProducts && isLayer(b) && <WentToProducts qty={toProducts} unit="count" />}

      <div className="tiles">
        <Tile
          label={t('detail.mortality')}
          value={`${num(sum.mortalityPct ?? 0)} %`}
          sub={`${sum.deaths} ${t('batchEvent.died').toLowerCase()} · ${sum.soldCount} ${t('batchEvent.sold').toLowerCase()}`}
        />
        {/* A laying flock is not weighed for the table: its weight and FCR tiles would mean nothing. */}
        {!isLayer(b) && (
          <Tile
            label={t('detail.avgWeight')}
            value={sum.lastWeight ? `${num(sum.lastWeight.kg, 2)} kg` : '–'}
            sub={
              sum.liveWeightEstimateKg !== undefined
                ? `${t('detail.liveWeight')} ${num(sum.liveWeightEstimateKg)} kg`
                : t('animals.noWeight')
            }
          />
        )}
        {!isLayer(b) && (
          <Tile
            label={t('detail.fcr')}
            value={sum.fcr !== undefined ? num(sum.fcr, 2) : '–'}
            sub={sum.adgKg !== undefined ? `${t('detail.adg')} ${num(sum.adgKg * 1000, 0)} g` : t('detail.fcrHint')}
          />
        )}
        <OwnerOnly>
          <Tile
            label={t('animals.profit')}
            value={<Money v={sum.profitAfter} sign />}
            sub={
              sum.costPerHead !== undefined ? (
                <>
                  {t('detail.costPerHead')}: <Money v={sum.costPerHead} />
                </>
              ) : undefined
            }
          />
        </OwnerOnly>
      </div>

      <OwnerOnly>
        {!isLayer(b) && <CostPerKiloCard s={s} batch={b} sum={sum} />}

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

      {b.status === 'active' && (
        <div className="action-grid three">
          <Action icon="minus" label={t('detail.recordDeaths')} onClick={() => setSheet('died')} />
          <Action icon="receipt" label={t('detail.sellSome')} onClick={() => setSheet('sold')} />
          <Action icon="plus" label={t('detail.addBirds')} onClick={() => setSheet('added')} />
          <Action icon="weight" label={t('detail.logWeight')} onClick={() => setSheet('weight')} />
          <Action icon="milk" label={t('log.output')} onClick={() => setSheet('output')} />
          <Action icon="move" label={t('detail.movePen')} onClick={() => setSheet('pen')} />
          <Action
            icon="syringe"
            label={t('health.log')}
            onClick={() => nav(healthLogPath({ type: 'batch', id }))}
            block
          />
        </div>
      )}
      <OwnerOnly>
        <button className={'btn block ' + (b.status === 'active' ? 'danger' : '')} onClick={toggleClose}>
          {b.status === 'active' ? t('detail.closeBatch') : t('detail.reopen')}
        </button>
      </OwnerOnly>

      <HealthPlanCard s={s} target={{ type: 'batch', id }} />

      <div className="card">
        <h2>{t('detail.timeline')}</h2>
        <Timeline s={s} type="batch" id={id} grown={f.grownPurchases} />
      </div>

      {sheet === 'weight' && <WeightSheet s={s} target={{ type: 'batch', id }} open onClose={close} />}
      {sheet === 'output' && <OutputSheet s={s} target={{ type: 'batch', id }} open onClose={close} />}
      {sheet === 'pen' && <MovePenSheet s={s} target={{ type: 'batch', id }} current={b.penId} open onClose={close} />}
      {(sheet === 'died' || sheet === 'sold' || sheet === 'added') && (
        <BatchEventSheet
          s={s}
          batchId={id}
          type={sheet}
          max={sum.currentCount ?? 0}
          lastWeightKg={sum.lastWeight?.kg}
          onClose={close}
        />
      )}
    </div>
  )
}
