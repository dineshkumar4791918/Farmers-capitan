import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { addDays } from '../calc/dates'
import { RAW_WINDOW_DAYS } from '../calc/keeping'
import { productBook, productName, type BatchCost, type ProductState } from '../calc/products'
import { computeFarm } from '../calc/summary'
import { MissingItem } from '../components/MissingItem'
import { OwnerOnly } from '../components/OwnerOnly'
import { ProductTakeSheet } from '../components/ProductTakeSheet'
import { ReportTable } from '../components/ReportTable'
import { Empty, Money, PageHead, Pill, RowBody, Tile } from '../components/ui'
import { canEditLog } from '../db/logs'
import type { Product, ProductLog } from '../db/types'
import { useFullSnapshot } from '../hooks/useSnapshot'
import { dateDisplay, money, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { useIsWide } from '../lib/wide'
import { useIsOwner, useRole } from '../sync/role'
import { useSyncState } from '../sync/useSync'

/**
 * One product (item 22): what is in stock, the batches made and what went out. A worker reads
 * quantities and records them; what a unit cost and what a sale brought in are the owner's.
 */
export default function ProductDetail({ s }: PageProps) {
  const { id } = useParams()
  const product = s.products.find((p) => p.id === id)
  if (!product) return <MissingItem />
  return <Body key={product.id} s={s} product={product} />
}

function Body({ s, product }: PageProps & { product: Product }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const isOwner = useIsOwner()
  const role = useRole()
  const userId = useSyncState()?.userId
  const wide = useIsWide()
  // The sheet that is open: a new record, or the id of the one being corrected.
  const [sheet, setSheet] = useState<string>()

  const recent = useMemo(() => productBook(s, { money: isOwner }), [s, isOwner])
  // What own milk, eggs or a harvest cost to produce is only in the whole history. A product made
  // from another one may be waiting on it too.
  const needs =
    isOwner &&
    !!recent.byId.get(product.id)?.batches.some((b) => b.missing.includes('history') || b.missing.includes('product'))
  const full = useFullSnapshot(needs)
  // One summary for each history: the raw costs are cached by the summary's identity.
  const history = useMemo(() => (full ? { s: full, f: computeFarm(full) } : undefined), [full])
  const book = useMemo(
    () => (history ? productBook(s, { money: isOwner, full: history }) : recent),
    [s, isOwner, history, recent],
  )
  const state = book.byId.get(product.id)!
  const working = needs && !history

  const unit = unitLabel(t, product.unit)
  const qty = (n: number) => `${num(n, 2)} ${unit}`
  const costText = (b: BatchCost) =>
    b.costPerUnit !== undefined
      ? t('products.costPer', { cost: money(b.costPerUnit), unit })
      : t(working ? 'products.workingOut' : 'products.costIncomplete')

  // Newest first, both.
  const batches = [...state.batches].reverse()
  const movements = [...state.movements].reverse()
  const editable = (l: ProductLog) => canEditLog(l, role, userId)
  const editBatch = (l: ProductLog) => (editable(l) ? () => nav(`/products/${product.id}/make/${l.id}`) : undefined)
  const correcting = state.movements.find((l) => l.id === sheet)

  return (
    <div className="page stack">
      <PageHead
        title={productName(product, s.farm.language)}
        back
        actions={
          isOwner
            ? [{ icon: 'edit', label: t('products.edit'), onClick: () => nav(`/products/${product.id}/edit`) }]
            : undefined
        }
      />
      {state.pastKeeping && (
        <div>
          <Pill tone="warn">{t('products.sellToday')}</Pill>
        </div>
      )}

      <div className="tiles">
        <Tile
          label={t('products.inStock')}
          value={qty(state.qty)}
          sub={state.qty < 0 ? t('products.overdrawn') : undefined}
        />
        <OwnerOnly>
          <Figures product={product} state={state} working={working} today={s.today} />
        </OwnerOnly>
      </div>
      <OwnerOnly>{!working && <Missing batches={state.batches} />}</OwnerOnly>

      <div className="btn-row">
        <button type="button" className="btn primary" onClick={() => nav(`/products/${product.id}/make`)}>
          {t('products.make')}
        </button>
        <button type="button" className="btn" onClick={() => setSheet('new')}>
          {t('products.takeOut')}
        </button>
      </div>

      <h2 className="section-label">{t('products.batches')}</h2>
      {batches.length === 0 ? (
        <Empty text={t('products.noneMade')} />
      ) : wide ? (
        <div className="card">
          <ReportTable
            caption={t('products.batches')}
            columns={[
              { key: 'date', label: t('common.date') },
              { key: 'qty', label: t('products.qty'), numeric: true },
              ...(isOwner ? [{ key: 'cost', label: t('products.costPerTile', { unit }), numeric: true }] : []),
            ]}
            rows={batches.map((b) => {
              const open = editBatch(b.log)
              return {
                date: open ? (
                  <button type="button" className="linkish" onClick={open}>
                    {dateDisplay(b.log.date)}
                  </button>
                ) : (
                  dateDisplay(b.log.date)
                ),
                qty: qty(b.log.qty),
                cost: b.costPerUnit !== undefined ? money(b.costPerUnit) : costText(b),
              }
            })}
          />
        </div>
      ) : (
        <div className="card pad0">
          <ul className="list">
            {batches.map((b) => {
              const open = editBatch(b.log)
              return (
                <li key={b.log.id} className={open ? 'clickable' : undefined}>
                  <RowBody onClick={open}>
                    <div className="grow">
                      <div className="title">{dateDisplay(b.log.date)}</div>
                      {isOwner && <div className="meta">{costText(b)}</div>}
                    </div>
                    <div className="amt">{qty(b.log.qty)}</div>
                  </RowBody>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      <h2 className="section-label">{t('products.movements')}</h2>
      {movements.length === 0 ? (
        <Empty text={t('products.noMovements')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {movements.map((l) => {
              const open = editable(l) ? () => setSheet(l.id) : undefined
              const brought =
                isOwner && l.type === 'sold'
                  ? l.pricePerUnit === undefined
                    ? t('products.priceMissing')
                    : money(l.qty * l.pricePerUnit)
                  : undefined
              return (
                <li key={l.id} className={open ? 'clickable' : undefined}>
                  <RowBody onClick={open}>
                    <div className="grow">
                      <div className="title">{t(`products.take_${l.type as 'sold' | 'home' | 'spoiled'}`)}</div>
                      <div className="meta">{[dateDisplay(l.date), brought].filter(Boolean).join(' · ')}</div>
                    </div>
                    <div className="amt">{qty(l.qty)}</div>
                  </RowBody>
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {sheet === 'new' && <ProductTakeSheet s={s} product={product} onClose={() => setSheet(undefined)} />}
      {correcting && (
        <ProductTakeSheet
          key={correcting.id}
          s={s}
          product={product}
          existing={correcting}
          onClose={() => setSheet(undefined)}
        />
      )}
    </div>
  )
}

/** The owner's tiles. A figure that cannot be worked out says why, and shows no zero. */
function Figures({
  product,
  state,
  working,
  today,
}: {
  product: Product
  state: ProductState
  working: boolean
  today: string
}) {
  const { t } = useTranslation()
  const from = addDays(today, -(RAW_WINDOW_DAYS - 1))
  const lately = state.batches.filter((b) => b.log.date >= from)
  const compared = lately.filter((b) => b.againstRaw !== undefined)
  const whyNot =
    !product.salePrice || !product.rawPrice
      ? t('products.needsPrices')
      : lately.length === 0
        ? t('products.noRecentBatch')
        : t(working ? 'products.workingOut' : 'products.costIncomplete')
  const noCost = working
    ? t('products.workingOut')
    : !state.costKnown
      ? t('products.costIncomplete')
      : t('products.nothingInStock')
  return (
    <>
      <Tile
        label={t('products.costPerTile', { unit: unitLabel(t, product.unit) })}
        value={state.costPerUnit !== undefined ? money(state.costPerUnit) : '—'}
        sub={state.costPerUnit !== undefined ? undefined : noCost}
      />
      <Tile
        label={t('products.sellsAt')}
        value={product.salePrice ? money(product.salePrice) : '—'}
        sub={product.salePrice ? undefined : t('products.noPrice')}
      />
      <Tile
        label={t('products.againstRaw')}
        value={compared.length ? <Money v={compared.reduce((sum, b) => sum + b.againstRaw!, 0)} sign /> : '—'}
        sub={
          !compared.length
            ? whyNot
            : t(compared.length < lately.length ? 'products.someLeftOut' : 'products.recentDays')
        }
      />
    </>
  )
}

/** What kept any batch listed below from being costed. */
function Missing({ batches }: { batches: BatchCost[] }) {
  const { t } = useTranslation()
  const missing = [...new Set(batches.flatMap((b) => b.missing))]
  if (missing.length === 0) return null
  return (
    <div className="card">
      <h2>{t('products.costIncomplete')}</h2>
      {missing.map((m) => (
        <p key={m} className="muted">
          {t(`products.missing_${m}`)}
        </p>
      ))}
    </div>
  )
}
