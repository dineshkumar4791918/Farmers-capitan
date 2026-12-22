import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import type { FullSnapshot } from '../calc/snapshot'
import type { FarmSummary } from '../calc/summary'
import { FullPage } from '../components/FullPage'
import { MissingItem } from '../components/MissingItem'
import { CostBar, Money, Pill, Tile } from '../components/ui'
import { Timeline } from '../components/Timeline'
import { BatchEventSheet } from '../components/BatchEventSheet'
import { HarvestSheet } from '../components/HarvestSheet'
import { CropPlanCard } from '../components/CropPlan'
import { FodderCard } from '../components/FodderCard'
import { WentToProducts } from '../components/ProductCards'
import { isFodderType } from '../calc/fodder'
import { MovePenSheet } from '../components/sheets'
import { db } from '../db/db'
import { closeBatch, reopenBatch } from '../db/batches'
import { cropSeason, cropTypeName } from '../calc/crop'
import { unitLabel } from '../lib/units'
import { money, num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'
import { Action, DetailHero } from '../components/DetailHero'
import { cropIcon } from '../components/SpeciesIcon'
import { useIsOwner } from '../sync/role'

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
  const isOwner = useIsOwner()
  // The crop card on Home marks a harvest done by opening this page on the sheet.
  const [params, setParams] = useSearchParams()
  const lot = s.batches.find((x) => x.id === id && x.kind === 'crop')
  const sum = f.targets.get(`batch:${id}`)
  const [sheet, setSheet] = useState<'harvest' | 'lost' | 'added' | 'plot' | null>(
    params.get('do') === 'harvest' ? 'harvest' : null,
  )
  if (!lot || !sum) return <MissingItem />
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
      <DetailHero
        icon={cropIcon(c.type)}
        title={lot.name}
        sub={`${cropTypeName(c.type, s.farm.language)}${c.areaPlanted ? ` · ${num(c.areaPlanted)} ${unitLabel(t, lot.areaUnit ?? 'acre')}` : ''}`}
        pill={<Pill tone={c.active ? 'ok' : 'dim'}>{c.active ? t('crops.growing') : t('crops.ended')}</Pill>}
        stats={[
          { k: t('crops.plot'), v: plot?.name ?? t('common.none') },
          { k: t('crops.daysSincePlanting'), v: c.days },
          // Only a lot counted in plants has a count to read (src/db/batches.ts saveCropLot).
          ...(lot.initialCount > 1
            ? [{ k: t('crops.plantsShort'), v: t('crops.plantsCount', { n: num(sum.currentCount ?? 0) }) }]
            : []),
        ]}
        onEdit={isOwner ? () => nav(`/crops/${id}/edit`) : undefined}
      >
        {lot.initialCount > 1 && (c.lostCount > 0 || c.addedCount > 0) && (
          <div className="muted small" style={{ marginTop: 'var(--sp-2)' }}>
            {c.lostCount > 0 ? `${num(c.lostCount)} ${t('crops.lostSoFar')}` : ''}
            {c.lostCount > 0 && c.addedCount > 0 ? ' · ' : ''}
            {c.addedCount > 0 ? `${num(c.addedCount)} ${t('crops.addedSoFar')}` : ''}
          </div>
        )}
      </DetailHero>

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
              value={
                c.breakEvenPrice !== undefined
                  ? money(c.breakEvenPrice, { decimals: 2 })
                  : // Nothing is in store, and not because it was all sold (item 22).
                    t(c.toProductsQty > 0 ? 'products.noneInStore' : 'crops.allSold')
              }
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

      {s.farm.makesProducts && <WentToProducts qty={c.toProductsQty} unit={c.unit} />}

      <FodderCard s={s} lot={lot} sum={sum} />

      <OwnerOnly>
        <div className="card">
          <h2>{t('detail.costs')}</h2>
          <CostBar
            parts={[
              { label: t('crops.plantingCost'), value: sum.purchasePrice, color: 'var(--chart-a)' },
              { label: t('crops.inputsCost'), value: sum.feedCost, color: 'var(--amber)' },
              { label: t('detail.health'), value: sum.healthCost, color: 'var(--red)' },
              { label: t('detail.direct'), value: sum.directExpense, color: 'var(--chart-b)' },
              { label: t('detail.shared'), value: sum.sharedExpense, color: 'var(--muted-2)' },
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
        <div className="action-grid">
          <Action icon="harvest" label={t('crops.logHarvest')} onClick={() => setSheet('harvest')} primary />
          <Action icon="receipt" label={t('crops.logInput')} onClick={() => nav(`/log?target=batch:${id}`)} />
          {/* Only a lot that was counted in plants can lose them. One counted by area never
              had a plant count to draw down (src/db/batches.ts saveCropLot). */}
          {lot.initialCount > 1 && (
            <Action icon="minus" label={t('crops.plantsLost')} onClick={() => setSheet('lost')} />
          )}
          {lot.initialCount > 1 && (
            <Action icon="plus" label={t('crops.plantsAdded')} onClick={() => setSheet('added')} />
          )}
          <Action icon="move" label={t('crops.plot')} onClick={() => setSheet('plot')} block={lot.initialCount <= 1} />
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
