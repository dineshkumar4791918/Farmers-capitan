import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { CostBar, Money, PageHead, Pill, Tile } from '../components/ui'
import { Timeline } from '../components/Timeline'
import { BatchEventSheet } from '../components/BatchEventSheet'
import { HarvestSheet } from '../components/HarvestSheet'
import { CropPlanCard } from '../components/CropPlan'
import { FodderCard } from '../components/FodderCard'
import { isFodderType } from '../calc/fodder'
import { MovePenSheet } from '../components/sheets'
import { db } from '../db/db'
import { closeBatch, reopenBatch } from '../db/batches'
import { cropSeason, cropTypeName } from '../calc/crop'
import { unitLabel } from '../lib/units'
import { money, num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'

/**
 * One season, end to end (item 15): what it has cost, what has come off it, what a unit of that
 * cost to grow and what the rest has to fetch. Lifetime figures, so the whole history is read
 * (src/components/FullPage.tsx), exactly as the batch page does.
 */
export default function CropLotDetail(_: PageProps) {
  return <FullPage>{(s, f) => <CropLotBody s={s} f={f} />}</FullPage>
}

function CropLotBody({ s, f }: { s: FullSnapshot; f: FarmSummary }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id = '' } = useParams()
  // The crop card on Home marks a harvest done by opening this page on the sheet.
  const [params, setParams] = useSearchParams()
  const lot = s.batches.find((x) => x.id === id && x.kind === 'crop')
  const sum = f.targets.get(`batch:${id}`)
  const [sheet, setSheet] = useState<'harvest' | 'lost' | 'added' | 'plot' | null>(
    params.get('do') === 'harvest' ? 'harvest' : null,
  )
  if (!lot || !sum)
    return (
      <div className="page">
        <PageHead title="?" back />
      </div>
    )
  const c = cropSeason(s, lot, sum)
  const fodder = isFodderType(c.type)
  const unit = unitLabel(t, c.unit)
  const plot = s.pens.find((p) => p.id === lot.penId)
  const close = () => {
    setSheet(null)
    if (params.get('do')) setParams({}, { replace: true })
  }
  const toggleClose = async () => {
    if (lot.status === 'active') {
      if (!confirm(t('common.confirm'))) return
      await closeBatch(db, id, s.today)
    } else await reopenBatch(db, id)
    toast(t('log.saved'))
  }

  return (
    <div className="page stack">
      <PageHead
        title={lot.name}
        back
        right={
          <OwnerOnly>
            <button className="btn ghost" onClick={() => nav(`/crops/${id}/edit`)}>
              {t('common.edit')}
            </button>
          </OwnerOnly>
        }
      />
      <div className="card">
        <div className="row between">
          <div>
            <div>
              {cropTypeName(c.type, s.farm.language)}
              {c.areaPlanted ? ` · ${num(c.areaPlanted)} ${unitLabel(t, lot.areaUnit ?? 'acre')}` : ''}
            </div>
            <div className="muted">
              {plot?.name ?? t('common.none')} · {c.days} {t('crops.daysSincePlanting')}
            </div>
            {/* Only a lot counted in plants has a count to read (src/db/batches.ts saveCropLot). */}
            {lot.initialCount > 1 && (
              <div className="muted">
                {t('crops.plantsCount', { n: num(sum.currentCount ?? 0) })}
                {c.lostCount > 0 ? ` · ${num(c.lostCount)} ${t('crops.lostSoFar')}` : ''}
                {c.addedCount > 0 ? ` · ${num(c.addedCount)} ${t('crops.addedSoFar')}` : ''}
              </div>
            )}
          </div>
          <Pill tone={c.active ? 'ok' : 'dim'}>{c.active ? t('crops.growing') : t('crops.ended')}</Pill>
        </div>
      </div>

      <div className="tiles">
        <Tile
          label={t('crops.harvested')}
          value={c.harvestedQty > 0 ? `${num(c.harvestedQty)} ${unit}` : '–'}
          sub={
            c.harvestedQty > 0
              ? `${num(c.soldQty)} ${t('log.sold').toLowerCase()} · ${num(c.storedQty)} ${t('log.stored').toLowerCase()}`
              : t('crops.nothingHarvested')
          }
        />
        <OwnerOnly>
          <Tile
            label={t('crops.costPerUnit', { unit })}
            // A price per kilo is read to the paisa, like the broiler card's (calc/costPerKilo.ts).
            value={c.costPerUnit !== undefined ? money(c.costPerUnit, { decimals: 2 }) : '–'}
            sub={
              <>
                {t('home.cost')}: <Money v={c.cost} />
              </>
            }
          />
          {/* Grass is fed, not sold, so a fodder lot has no break-even to ask about; the fodder
              card below says what a kilo of it cost as feed instead. */}
          {!fodder && (
            <Tile
              label={t('crops.breakEven')}
              value={c.breakEvenPrice !== undefined ? money(c.breakEvenPrice, { decimals: 2 }) : t('crops.allSold')}
              sub={c.breakEvenPrice !== undefined ? t('crops.breakEvenHint', { unit }) : undefined}
            />
          )}
          <Tile
            label={t('animals.profit')}
            value={<Money v={c.profit} sign />}
            sub={
              c.avgPriceSold !== undefined ? (
                <>
                  {t('log.sold')}: {money(c.avgPriceSold, { decimals: 2 })} / {unit}
                </>
              ) : undefined
            }
          />
        </OwnerOnly>
      </div>

      <FodderCard s={s} lot={lot} sum={sum} />

      <OwnerOnly>
        <div className="card">
          <h2>{t('detail.costs')}</h2>
          <CostBar
            parts={[
              { label: t('crops.plantingCost'), value: sum.purchasePrice, color: '#2f6b3a' },
              { label: t('crops.inputsCost'), value: sum.feedCost, color: '#b7791f' },
              { label: t('detail.health'), value: sum.healthCost, color: '#b3392f' },
              { label: t('detail.direct'), value: sum.directExpense, color: '#5b6b8a' },
              { label: t('detail.shared'), value: sum.sharedExpense, color: '#9aa39a' },
            ]}
          />
          <div className="row between" style={{ marginTop: 10 }}>
            <span className="muted">{t('detail.revenue')}</span>
            <span>
              <Money v={c.revenue} />
            </span>
          </div>
        </div>
      </OwnerOnly>

      {c.active && (
        <div className="stack">
          <div className="btn-row">
            <button className="btn primary" onClick={() => setSheet('harvest')}>
              {t('crops.logHarvest')}
            </button>
            <button className="btn" onClick={() => nav(`/log?target=batch:${id}`)}>
              {t('crops.logInput')}
            </button>
          </div>
          <div className="btn-row">
            {/* Only a lot that was counted in plants can lose them. One counted by area never
                had a plant count to draw down (src/db/batches.ts saveCropLot). */}
            {lot.initialCount > 1 && (
              <button className="btn" onClick={() => setSheet('lost')}>
                {t('crops.plantsLost')}
              </button>
            )}
            {lot.initialCount > 1 && (
              <button className="btn" onClick={() => setSheet('added')}>
                {t('crops.plantsAdded')}
              </button>
            )}
            <button className="btn" onClick={() => setSheet('plot')}>
              {t('crops.plot')}
            </button>
          </div>
        </div>
      )}
      <OwnerOnly>
        <button className={'btn block ' + (c.active ? 'danger' : '')} onClick={toggleClose}>
          {c.active ? t('crops.endSeason') : t('crops.reopen')}
        </button>
      </OwnerOnly>

      <CropPlanCard s={s} lotId={id} onHarvest={() => setSheet('harvest')} />

      <div className="card">
        <h2>{t('detail.timeline')}</h2>
        <Timeline s={s} type="batch" id={id} grown={f.grownPurchases} />
      </div>

      {sheet === 'harvest' && <HarvestSheet s={s} target={{ type: 'batch', row: lot }} open onClose={close} />}
      {sheet === 'plot' && (
        <MovePenSheet s={s} target={{ type: 'batch', id }} current={lot.penId} open onClose={close} />
      )}
      {(sheet === 'lost' || sheet === 'added') && (
        <BatchEventSheet
          s={s}
          batchId={id}
          type={sheet === 'lost' ? 'died' : 'added'}
          max={sum.currentCount ?? 0}
          onClose={close}
        />
      )}
    </div>
  )
}
