import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { cropTypeName } from '../calc/crop'
import { rawOnHand } from '../calc/productDraw'
import { productName, type BatchCost, type ProductBook } from '../calc/products'
import type { Snapshot } from '../calc/snapshot'
import type { Language, Product } from '../db/types'
import { money, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { OwnerOnly } from './OwnerOnly'
import { Money, Pill, RowBody, Tile } from './ui'

/**
 * What a batch came to (item 22), for the owner: what a unit cost, what it sells at, and what
 * making it earned over selling the raw. A cost that cannot be worked out says what is missing
 * and shows no figure. Against raw needs no feed logs, so it can stand beside that.
 */
export function ResultCard({ batch, product }: { batch: BatchCost; product: Product }) {
  const { t } = useTranslation()
  const known = batch.costPerUnit !== undefined
  return (
    <OwnerOnly>
      {!known && (
        <div className="card">
          <h2>{t('products.costIncomplete')}</h2>
          {batch.missing.map((m) => (
            <p key={m} className="muted">
              {t(`products.missing_${m}`)}
            </p>
          ))}
        </div>
      )}
      <div className="tiles result-tiles">
        {known && (
          <Tile
            label={t('products.costPerTile', { unit: unitLabel(t, product.unit) })}
            value={money(batch.costPerUnit!)}
          />
        )}
        {known && !!product.salePrice && <Tile label={t('products.sellsAt')} value={money(product.salePrice)} />}
        {batch.againstRaw !== undefined && (
          <Tile label={t('products.againstRaw')} value={<Money v={batch.againstRaw} sign />} />
        )}
      </div>
    </OwnerOnly>
  )
}

/** What is in stock to sell, on Home. Quantities only, so a worker sees it too. */
export function ProductStockCard({ book, language }: { book: ProductBook; language: Language }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const name = (p: Product) => productName(p, language)
  const rows = [...book.byId.values()]
    .filter((x) => x.qty > 0)
    .sort((a, b) => name(a.product).localeCompare(name(b.product)))
  if (rows.length === 0) return null
  return (
    <div className="card pad0">
      <h2 className="section-label">{t('products.inStock')}</h2>
      <ul className="list">
        {rows.map(({ product, qty, pastKeeping }) => (
          <li key={product.id} className="clickable">
            <RowBody onClick={() => nav(`/products/${product.id}`)}>
              <div className="grow">
                <div className="title">{name(product)}</div>
              </div>
              {pastKeeping && <Pill tone="warn">{t('products.sellToday')}</Pill>}
              <div className="amt">
                {num(qty)} {unitLabel(t, product.unit)}
              </div>
            </RowBody>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** One to-do row for each raw material kept for products and not yet used. */
export function RawKeptCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const byRaw = new Map<string, Product[]>()
  for (const p of s.products) {
    // Only what the farm logs as an output can be kept.
    if (p.rawType === 'other' || p.rawType === 'product') continue
    const key = `${p.rawType}|${p.rawCropTypeId ?? ''}`
    byRaw.set(key, [...(byRaw.get(key) ?? []), p])
  }
  const rows = [...byRaw].flatMap(([key, products]) => {
    const { left, unit } = rawOnHand(s, products[0])
    return left > 0 ? [{ key, products, left, unit }] : []
  })
  if (rows.length === 0) return null
  const rawName = ({ rawType, rawCropTypeId }: Product) =>
    rawType === 'harvest'
      ? cropTypeName(
          s.cropTypes.find((c) => c.id === rawCropTypeId),
          s.farm.language,
        )
      : t(`products.from_${rawType}`).toLowerCase()
  return (
    <div className="card pad0">
      <ul className="list">
        {rows.map(({ key, products, left, unit }) => (
          <li key={key}>
            <div className="grow">
              {/* The title is cut short on a narrow phone: the quantity and what it is are all of it. */}
              <div className="title">
                {num(left)} {unitLabel(t, unit)} {rawName(products[0])}
              </div>
              <div className="meta">{t('products.keptUnused')}</div>
            </div>
            <button
              type="button"
              className="btn"
              style={{ minHeight: 36 }}
              onClick={() => nav(products.length === 1 ? `/products/${products[0].id}/make` : '/products')}
            >
              {t('products.makeNow')}
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** How much of an animal's, a flock's or a lot's produce went to products. Nothing when none did. */
export function WentToProducts({ qty, unit }: { qty: number; unit: string }) {
  const { t } = useTranslation()
  if (!(qty > 0)) return null
  return <p className="muted">{t('products.wentTo', { qty: `${num(qty)} ${unitLabel(t, unit)}` })}</p>
}
