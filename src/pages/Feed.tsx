import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Empty, Field, Input, NumberInput, PageHead, Pill, Select, Sheet } from '../components/ui'
import { onActivate } from '../lib/a11y'
import { db } from '../db/db'
import { saveFeedItem } from '../db/feedItems'
import { saveFeedPurchase } from '../db/purchases'
import type { FeedItem, FeedUnit } from '../db/types'
import { feedStocks } from '../calc/feed'
import { dryPerUnit, isRation } from '../calc/ration'
import { RationSheet } from '../components/RationSheet'
import { dateShort, money, num, toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { OwnerOnly } from '../components/OwnerOnly'
import { useIsOwner } from '../sync/role'

export default function Feed({ s }: PageProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const isOwner = useIsOwner()
  const stocks = useMemo(() => feedStocks(s), [s])
  const [addItem, setAddItem] = useState(false)
  /** The ration sheet: 'new' to create one, an item to edit it, null when closed. */
  const [ration, setRation] = useState<FeedItem | 'new' | null>(null)
  const [buyFor, setBuyFor] = useState<FeedItem | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<FeedUnit>('kg')
  const [date, setDate] = useState(s.today)
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [busy, run] = useBusy()
  const [itemErr, setItemErr] = useState<string>()

  const saveItem = () =>
    run(async () => {
      if (!name.trim()) return
      const r = await saveFeedItem(db, { farmId: s.farm.id, name, unit })
      if (!r.ok) {
        if (r.reason === 'duplicate') setItemErr(t('animals.tagExists'))
        return
      }
      setName('')
      setAddItem(false)
      toast(t('log.saved'))
    })
  const savePurchase = () =>
    run(async () => {
      if (!buyFor || !(parseFloat(qty) > 0)) return
      await saveFeedPurchase(db, {
        farmId: s.farm.id,
        feedItemId: buyFor.id,
        date,
        qty: parseFloat(qty),
        totalCost: toPaise(cost || 0),
      })
      setQty('')
      setCost('')
      setBuyFor(null)
      toast(t('log.saved'))
    })

  return (
    <div className="page stack">
      <PageHead
        title={t('feed.title')}
        right={
          <OwnerOnly>
            <div className="row">
              <button className="btn" onClick={() => setRation('new')}>
                {t('ration.add')}
              </button>
              <button className="btn" onClick={() => setAddItem(true)}>
                {t('feed.addItem')}
              </button>
            </div>
          </OwnerOnly>
        }
      />
      {stocks.length === 0 && <Empty text={t('feed.noItems')} />}
      {stocks.map((st) => {
        if (isRation(st.item)) {
          // A ration is made to order: no stock or purchases, just what one trough unit is worth. Owners tap to edit.
          const u = t(`units.${st.item.unit}`)
          const parts = (st.item.recipe ?? []).map(
            (r) => `${s.feedItems.find((f) => f.id === r.feedItemId)?.name ?? '?'} ${num(r.dryKg)} kg`,
          )
          return (
            <div
              className={'card' + (isOwner ? ' clickable' : '')}
              key={st.item.id}
              role={isOwner ? 'button' : undefined}
              tabIndex={isOwner ? 0 : undefined}
              onClick={isOwner ? () => setRation(st.item) : undefined}
              onKeyDown={isOwner ? onActivate(() => setRation(st.item)) : undefined}
            >
              <div style={{ fontWeight: 700 }}>{st.item.name}</div>
              <div className="muted small">
                {t('ration.row', { dry: num(dryPerUnit(st.item), 2), unit: u })}
                {isOwner && st.costPerUnit > 0 && (
                  <>
                    {' '}
                    · {money(st.costPerUnit)} / {u}
                  </>
                )}
                {' · '}
                {t('sync.used')}: {num(st.usedQty)} {u}
              </div>
              <div className="muted small">
                {t('ration.ingredientsLine', { list: parts.join(' + '), wet: num(st.item.yieldWetKg ?? 0) })}
              </div>
            </div>
          )
        }
        const low = st.daysLeft !== null && st.daysLeft < 3
        const purchases = s.feedPurchases
          .filter((p) => p.feedItemId === st.item.id)
          .sort((a, b) => b.date.localeCompare(a.date))
        return (
          <div className="card" key={st.item.id}>
            <div className="row between">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>
                  {st.item.name} {low && <Pill tone="bad">{t('feed.low')}</Pill>}
                </div>
                {isOwner ? (
                  <div className="muted small">
                    {t('feed.stock')}: {num(st.stockQty)} {t(`units.${st.item.unit}`)} ·{' '}
                    {st.costPerUnit ? `${money(st.costPerUnit)} / ${t(`units.${st.item.unit}`)}` : t('feed.never')}
                    {' · '}
                    {st.daysLeft !== null ? `${num(st.daysLeft, 0)} ${t('feed.daysLeft')}` : t('feed.noUsage')}
                  </div>
                ) : (
                  // Workers see quantities only: no purchases, no cost per unit.
                  <div className="muted small">
                    {t('sync.used')}: {num(st.usedQty)} {t(`units.${st.item.unit}`)} · {num(st.dailyUsage, 1)}{' '}
                    {t(`units.${st.item.unit}`)} / {t('common.day')}
                  </div>
                )}
              </div>
              <OwnerOnly>
                <button className="btn primary" style={{ minHeight: 40 }} onClick={() => setBuyFor(st.item)}>
                  {t('common.add')}
                </button>
              </OwnerOnly>
            </div>
            <OwnerOnly>
              {purchases.length > 0 && (
                <button
                  className="btn ghost small"
                  style={{ minHeight: 32, padding: '4px 0' }}
                  onClick={() => setOpen(open === st.item.id ? null : st.item.id)}
                >
                  {t('feed.purchases')} ({purchases.length}) {open === st.item.id ? '▴' : '▾'}
                </button>
              )}
              {open === st.item.id && (
                <ul className="timeline">
                  {purchases.map((p) => (
                    <li key={p.id}>
                      <span className="d">{dateShort(p.date)}</span>
                      <span>
                        {num(p.qty)} {t(`units.${st.item.unit}`)}
                      </span>
                      <span className="right">{money(p.totalCost)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </OwnerOnly>
          </div>
        )
      })}

      <Sheet open={addItem} onClose={() => setAddItem(false)} title={t('feed.addItem')}>
        <Field label={t('feed.itemName')} error={itemErr}>
          <Input
            value={name}
            onChange={(e) => {
              setItemErr(undefined)
              setName(e.target.value)
            }}
            autoFocus
            placeholder="Concentrate, Green fodder, Broiler starter"
          />
        </Field>
        <Field label={t('feed.unit')}>
          <Select
            value={unit}
            onChange={(e) => setUnit(e.target.value as FeedUnit)}
            options={(['kg', 'bundle', 'litre'] as FeedUnit[]).map((u) => ({ value: u, label: t(`units.${u}`) }))}
          />
        </Field>
        <div className="btn-row">
          <button className="btn" onClick={() => setAddItem(false)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !name.trim()} onClick={saveItem}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>

      {ration !== null && (
        <RationSheet
          key={ration === 'new' ? 'new' : ration.id}
          s={s}
          existing={ration === 'new' ? undefined : ration}
          onClose={() => setRation(null)}
          onSaved={() => {
            setRation(null)
            toast(t('log.saved'))
          }}
        />
      )}

      <Sheet open={!!buyFor} onClose={() => setBuyFor(null)} title={`${t('feed.addPurchase')} · ${buyFor?.name ?? ''}`}>
        <Field label={t('common.date')}>
          <Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="field-row">
          <Field label={`${t('feed.qty')} (${buyFor ? t(`units.${buyFor.unit}`) : ''})`}>
            <NumberInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
          </Field>
          <Field label={`${t('feed.totalCost')} (${s.farm.currency})`}>
            <NumberInput value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
        </div>
        {parseFloat(qty) > 0 && parseFloat(cost) > 0 && (
          <div className="muted small" style={{ marginBottom: 12 }}>
            {money(toPaise(cost) / parseFloat(qty))} / {buyFor ? t(`units.${buyFor.unit}`) : ''}
          </div>
        )}
        <div className="btn-row">
          <button className="btn" onClick={() => setBuyFor(null)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !(parseFloat(qty) > 0)} onClick={savePurchase}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>
    </div>
  )
}
