import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Empty, Field, Input, NumberInput, PageHead, Pill, Select, Sheet } from '../components/ui'
import { db, newId } from '../db/db'
import type { FeedItem, FeedUnit } from '../db/types'
import { feedStocks } from '../calc/feed'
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
  const [buyFor, setBuyFor] = useState<FeedItem | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [unit, setUnit] = useState<FeedUnit>('kg')
  const [date, setDate] = useState(s.today)
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [busy, run] = useBusy()

  const saveItem = () => run(async () => {
    if (!name.trim()) return
    await db.feedItems.add({ id: newId(), farmId: s.farm.id, name: name.trim(), unit })
    setName(''); setAddItem(false); toast(t('log.saved'))
  })
  const savePurchase = () => run(async () => {
    if (!buyFor || !(parseFloat(qty) > 0)) return
    await db.feedPurchases.add({ id: newId(), farmId: s.farm.id, feedItemId: buyFor.id, date, qty: parseFloat(qty), totalCost: toPaise(cost || 0) })
    setQty(''); setCost(''); setBuyFor(null); toast(t('log.saved'))
  })

  return (
    <div className="page stack">
      <PageHead title={t('feed.title')} right={<OwnerOnly><button className="btn" onClick={() => setAddItem(true)}>{t('feed.addItem')}</button></OwnerOnly>} />
      {stocks.length === 0 && <Empty text={t('feed.noItems')} />}
      {stocks.map((st) => {
        const low = st.daysLeft !== null && st.daysLeft < 3
        const purchases = s.feedPurchases.filter((p) => p.feedItemId === st.item.id).sort((a, b) => b.date.localeCompare(a.date))
        return (
          <div className="card" key={st.item.id}>
            <div className="row between">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>{st.item.name} {low && <Pill tone="bad">{t('feed.low')}</Pill>}</div>
                {isOwner ? (
                  <div className="muted small">
                    {t('feed.stock')}: {num(st.stockQty)} {t(`units.${st.item.unit}`)} · {st.costPerUnit ? `${money(st.costPerUnit)} / ${t(`units.${st.item.unit}`)}` : t('feed.never')}
                    {' · '}{st.daysLeft !== null ? `${num(st.daysLeft, 0)} ${t('feed.daysLeft')}` : t('feed.noUsage')}
                  </div>
                ) : (
                  // Workers see quantities only: no purchases, no cost per unit.
                  <div className="muted small">{t('sync.used')}: {num(st.usedQty)} {t(`units.${st.item.unit}`)} · {num(st.dailyUsage, 1)} {t(`units.${st.item.unit}`)} / {t('common.day')}</div>
                )}
              </div>
              <OwnerOnly><button className="btn primary" style={{ minHeight: 40 }} onClick={() => setBuyFor(st.item)}>{t('common.add')}</button></OwnerOnly>
            </div>
            <OwnerOnly>
            {purchases.length > 0 && (
              <button className="btn ghost small" style={{ minHeight: 32, padding: '4px 0' }} onClick={() => setOpen(open === st.item.id ? null : st.item.id)}>{t('feed.purchases')} ({purchases.length}) {open === st.item.id ? '▴' : '▾'}</button>
            )}
            {open === st.item.id && (
              <ul className="timeline">
                {purchases.map((p) => <li key={p.id}><span className="d">{dateShort(p.date)}</span><span>{num(p.qty)} {t(`units.${st.item.unit}`)}</span><span className="right">{money(p.totalCost)}</span></li>)}
              </ul>
            )}
            </OwnerOnly>
          </div>
        )
      })}

      <Sheet open={addItem} onClose={() => setAddItem(false)} title={t('feed.addItem')}>
        <Field label={t('feed.itemName')}><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Concentrate, Green fodder, Broiler starter" /></Field>
        <Field label={t('feed.unit')}><Select value={unit} onChange={(e) => setUnit(e.target.value as FeedUnit)} options={(['kg', 'bundle', 'litre'] as FeedUnit[]).map((u) => ({ value: u, label: t(`units.${u}`) }))} /></Field>
        <div className="btn-row"><button className="btn" onClick={() => setAddItem(false)}>{t('common.cancel')}</button><button className="btn primary" disabled={busy || !name.trim()} onClick={saveItem}>{t('common.save')}</button></div>
      </Sheet>

      <Sheet open={!!buyFor} onClose={() => setBuyFor(null)} title={`${t('feed.addPurchase')} · ${buyFor?.name ?? ''}`}>
        <Field label={t('common.date')}><Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} /></Field>
        <div className="field-row">
          <Field label={`${t('feed.qty')} (${buyFor ? t(`units.${buyFor.unit}`) : ''})`}><NumberInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
          <Field label={`${t('feed.totalCost')} (${s.farm.currency})`}><NumberInput value={cost} onChange={(e) => setCost(e.target.value)} /></Field>
        </div>
        {parseFloat(qty) > 0 && parseFloat(cost) > 0 && <div className="muted small" style={{ marginBottom: 12 }}>{money(toPaise(cost) / parseFloat(qty))} / {buyFor ? t(`units.${buyFor.unit}`) : ''}</div>}
        <div className="btn-row"><button className="btn" onClick={() => setBuyFor(null)}>{t('common.cancel')}</button><button className="btn primary" disabled={busy || !(parseFloat(qty) > 0)} onClick={savePurchase}>{t('common.save')}</button></div>
      </Sheet>
    </div>
  )
}
