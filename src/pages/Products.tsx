import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { productBook, productName, type ProductState } from '../calc/products'
import { liveProductLogs } from '../calc/productDraw'
import { computeFarm } from '../calc/summary'
import { Empty, PageHead, Pill, RowBody, Seg } from '../components/ui'
import { OwnerOnly } from '../components/OwnerOnly'
import type { ProductLog } from '../db/types'
import { useFullSnapshot } from '../hooks/useSnapshot'
import { dateDisplay, money, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { useIsOwner } from '../sync/role'

type View = 'stock' | 'made' | 'sold'

/**
 * What the farm makes (item 22): what is in stock, what was made and what was sold. A worker
 * reads quantities; what a unit cost and what a sale brought in are the owner's.
 */
export default function Products({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const isOwner = useIsOwner()
  const [view, setView] = useState<View>('stock')
  const recent = useMemo(() => productBook(s, { money: isOwner }), [s, isOwner])
  // What own milk, eggs or a harvest cost to produce is only in the whole history. It is read when
  // the owner has stock whose cost the recent weeks cannot say, and the dash stays until it loads.
  const full = useFullSnapshot(isOwner && [...recent.byId.values()].some((x) => x.qty > 0 && !x.costKnown))
  // One summary for each history: the raw costs are cached by the summary's identity.
  const history = useMemo(() => (full ? { s: full, f: computeFarm(full) } : undefined), [full])
  const book = useMemo(
    () => (history ? productBook(s, { money: isOwner, full: history }) : recent),
    [s, isOwner, history, recent],
  )

  const name = (state: ProductState) => productName(state.product, s.farm.language)
  const qty = (n: number, state: ProductState) => `${num(n, 2)} ${unitLabel(t, state.product.unit)}`
  const states = [...book.byId.values()].sort((a, b) => name(a).localeCompare(name(b)))
  const add = () => nav('/products/new')

  const stock = () => (
    <div className="card pad0">
      <ul className="list">
        {states.map((state) => (
          <li key={state.product.id} className={isOwner ? 'clickable' : undefined}>
            <RowBody onClick={isOwner ? () => nav(`/products/${state.product.id}/edit`) : undefined}>
              <div className="grow">
                <div className="title">{name(state)}</div>
                {isOwner && (
                  <div className="meta">
                    {state.costPerUnit === undefined
                      ? t('products.costUnknown')
                      : t('products.costPer', {
                          cost: money(state.costPerUnit),
                          unit: unitLabel(t, state.product.unit),
                        })}
                  </div>
                )}
              </div>
              {state.pastKeeping && <Pill tone="warn">{t('products.sellToday')}</Pill>}
              <div className="amt">{qty(state.qty, state)}</div>
            </RowBody>
          </li>
        ))}
      </ul>
    </div>
  )

  const logs = (type: ProductLog['type'], none: string) => {
    // Newest first; a log whose product is gone is left out.
    const rows = liveProductLogs(s)
      .filter((l) => l.type === type)
      .reverse()
    if (rows.length === 0) return <Empty text={none} />
    return [...new Set(rows.map((l) => l.date))].map((date) => (
      <section key={date}>
        <h2 className="section-label">{dateDisplay(date)}</h2>
        <div className="card pad0">
          <ul className="list">
            {rows
              .filter((l) => l.date === date)
              .map((l) => {
                const state = book.byId.get(l.productId)!
                return (
                  <li key={l.id}>
                    <div className="grow">
                      <div className="title">{name(state)}</div>
                      {isOwner && l.pricePerUnit !== undefined && (
                        <div className="meta">{money(l.qty * l.pricePerUnit)}</div>
                      )}
                    </div>
                    <div className="amt">{qty(l.qty, state)}</div>
                  </li>
                )
              })}
          </ul>
        </div>
      </section>
    ))
  }

  return (
    <div className="page stack">
      <PageHead
        title={t('tabs.products')}
        actions={
          isOwner && states.length > 0
            ? [{ icon: 'add', label: t('products.add'), onClick: add, primary: true }]
            : undefined
        }
      />
      <Seg
        value={view}
        onChange={setView}
        options={(['stock', 'made', 'sold'] as const).map((v) => ({ value: v, label: t(`products.${v}`) }))}
      />
      {states.length === 0 ? (
        <>
          <Empty text={t('products.empty')} />
          <OwnerOnly>
            <button type="button" className="btn primary block" onClick={add}>
              {t('products.add')}
            </button>
          </OwnerOnly>
        </>
      ) : view === 'stock' ? (
        stock()
      ) : view === 'made' ? (
        logs('made', t('products.noneMade'))
      ) : (
        logs('sold', t('products.noneSold'))
      )}
    </div>
  )
}
