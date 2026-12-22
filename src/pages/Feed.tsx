import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { DateField, Field, NumberInput, PageHead, Pill, Sheet } from '../components/ui'
import { onActivate } from '../lib/a11y'
import { db } from '../db/db'
import { saveFeedPurchase } from '../db/purchases'
import { categoryOf, keepsAnimals, keepsCrops, type FeedItem } from '../db/types'
import { feedStocksFrom, grownCosts } from '../calc/feed'
import { fodderInto, isGrownItem } from '../calc/fodder'
import { dryPerUnit, isRation } from '../calc/ration'
import { dateShort, money, num, toPaise } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useBusy } from '../hooks/useBusy'
import { OwnerOnly } from '../components/OwnerOnly'
import { useIsOwner } from '../sync/role'
import { useFeedTotals, useFullSummary } from '../hooks/useSnapshot'
import { OwnerNote } from '../components/NoteCard'
import { FULL_DAYS } from '../components/FeedLowCard'

export default function Feed({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const isOwner = useIsOwner()
  // A farm of crops buys urea, not feed: the same screen, named for what is on it (item 15).
  const crops = keepsCrops(s.farm)
  const animals = keepsAnimals(s.farm)
  // Stock is everything ever bought minus everything ever fed, which no window of recent logs
  // can answer. The totals are streamed off the feed indexes instead (src/db/loaders.ts), so
  // this screen stays right without holding a lifetime of feed logs. Empty until they arrive.
  const totals = useFeedTotals(s)
  // What the farm's own grass cost to grow is a lifetime figure off the priced farm (item 17):
  // asked for only on an owner's phone on a farm that grows fodder, and the stock shows its
  // bought price until it arrives.
  const f = useFullSummary(isOwner && fodderInto(s).size > 0)
  const grown = useMemo(() => grownCosts(f?.grownPurchases ?? []), [f])
  const stocks = useMemo(() => (totals ? feedStocksFrom(s.feedItems, totals, grown) : []), [s.feedItems, totals, grown])
  // A purchase is three fields, so it stays a keyboard-safe bottom sheet (item 12); the item
  // and ration forms moved to their own pages.
  const [buyFor, setBuyFor] = useState<FeedItem | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [date, setDate] = useState(s.today)
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [busy, run] = useBusy()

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
    <div className="page stack feed-page">
      <PageHead
        title={crops && !animals ? t('feed.inputsTitle') : t('feed.title')}
        // Icon actions, not two text buttons: at 360 px the two labels pushed the title onto a
        // second line. Each label becomes the button's aria-label, so the names are unchanged.
        // The empty state below carries the same two actions, so the header offers them only
        // once there is something in the store.
        actions={
          isOwner && stocks.length > 0
            ? [
                ...(animals
                  ? [{ icon: 'list' as const, label: t('ration.add'), onClick: () => nav('/feed/ration/new') }]
                  : []),
                {
                  icon: 'add',
                  label: crops && !animals ? t('feed.addInput') : t('feed.addItem'),
                  onClick: () => nav('/feed/item/new'),
                  primary: true,
                },
              ]
            : undefined
        }
      />
      <OwnerNote farm={s.farm} />
      {stocks.length === 0 && (
        // 6c: nothing in the store yet. One picture, one sentence, the way to add the first item.
        <div className="card empty-card">
          <div className="trio" aria-hidden="true">
            <span className="tile-icon">
              <img src={crops && !animals ? '/icons/paddy.svg' : '/icons/maize.svg'} alt="" width={32} height={32} />
            </span>
          </div>
          <h2>{crops && !animals ? t('feed.emptyInputsTitle') : t('feed.emptyTitle')}</h2>
          <p>{crops && !animals ? t('feed.emptyInputsBody') : t('feed.emptyBody')}</p>
          {isOwner && (
            <div className="btn-row">
              <button className="btn primary" onClick={() => nav('/feed/item/new')}>
                {crops && !animals ? t('feed.addInput') : t('feed.addItem')}
              </button>
              {animals && (
                <button className="btn" onClick={() => nav('/feed/ration/new')}>
                  {t('ration.add')}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {stocks.map((st) => {
        if (isRation(st.item)) {
          // A ration is made to order: no stock or purchases, just what one trough unit is worth. Owners tap to edit.
          const u = t(`units.${st.item.unit}`)
          const parts = (st.item.recipe ?? []).map(
            (r) => `${s.feedItems.find((f) => f.id === r.feedItemId)?.name ?? '?'} ${num(r.dryKg)} kg`,
          )
          const edit = () => nav(`/feed/ration/${st.item.id}`)
          return (
            <div
              className={'card' + (isOwner ? ' clickable' : '')}
              key={st.item.id}
              role={isOwner ? 'button' : undefined}
              tabIndex={isOwner ? 0 : undefined}
              onClick={isOwner ? edit : undefined}
              onKeyDown={isOwner ? onActivate(edit) : undefined}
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
        const days = st.daysLeft
        const tone = days === null ? '' : days < 3 ? ' bad' : days < 7 ? ' warn' : ''
        const grownItem = isGrownItem(s, st.item.id)
        const g = grown.get(st.item.id)
        const purchases = s.feedPurchases
          .filter((p) => p.feedItemId === st.item.id)
          .sort((a, b) => b.date.localeCompare(a.date))
        const unit = t(`units.${st.item.unit}`)
        return (
          <div className="card" key={st.item.id}>
            <div className="row between">
              <div className="grow">
                <div style={{ fontWeight: 700 }}>
                  {st.item.name} {low && <Pill tone="bad">{t('feed.low')}</Pill>}
                </div>
                {crops && <div className="muted small">{t(`crops.${categoryOf(st.item)}`)}</div>}
                {isOwner ? (
                  // The quantity on hand leads (docs/REDESIGN.md): the price, the days left and
                  // the daily use follow, and the days are drawn as a bar under them.
                  <div className="feed-stock">
                    <div className="qty">
                      {t('feed.stock')}: {num(st.stockQty)} {unit}
                    </div>
                    <div className="rest">
                      {st.costPerUnit
                        ? `${money(st.costPerUnit)} / ${unit}`
                        : grownItem
                          ? t('feed.grownOnFarm')
                          : t('feed.never')}
                      {' · '}
                      {st.dailyUsage > 0 ? t('feed.dailyUse', { qty: num(st.dailyUsage, 1), unit }) : t('feed.noUsage')}
                    </div>
                    {grownItem && (
                      // Grown beside bought, each at its own price, so the farmer can see
                      // whether growing beats buying (item 17).
                      <div className="rest">
                        {t('feed.grown')}: {num(st.grownQty)} {unit}
                        {g && g.qty > 0 ? ` (${money(g.cost / g.qty, { decimals: 2 })} / ${unit})` : ''}
                        {' · '}
                        {t('feed.bought')}: {num(st.purchasedQty)} {unit}
                        {st.purchasedQty > 0
                          ? ` (${money(totals!.purchasedCost.get(st.item.id)! / st.purchasedQty, { decimals: 2 })} / ${unit})`
                          : ''}
                      </div>
                    )}
                  </div>
                ) : (
                  // Workers see quantities only: no purchases, no cost per unit.
                  <div className="muted small">
                    {grownItem ? `${t('feed.grown')}: ${num(st.grownQty)} ${unit} · ` : ''}
                    {t('sync.used')}: {num(st.usedQty)} {unit} · {num(st.dailyUsage, 1)} {unit} / {t('common.day')}
                  </div>
                )}
              </div>
              <OwnerOnly>
                <button className="btn primary" style={{ minHeight: 40 }} onClick={() => setBuyFor(st.item)}>
                  {t('feed.buy')}
                </button>
              </OwnerOnly>
            </div>
            {days !== null && (
              <div className={'cover' + tone}>
                <div className="bar">
                  <span style={{ width: `${Math.min(100, (days / FULL_DAYS) * 100)}%` }} />
                </div>
                <span className="days">
                  {num(days, 0)} {t('feed.daysLeft')}
                </span>
              </div>
            )}
            <OwnerOnly>
              <div className="row">
                {purchases.length > 0 && (
                  <button
                    className="btn ghost small"
                    style={{ minHeight: 32, padding: '4px 0' }}
                    onClick={() => setOpen(open === st.item.id ? null : st.item.id)}
                  >
                    {t('feed.purchases')} ({purchases.length}) {open === st.item.id ? '▴' : '▾'}
                  </button>
                )}
                <button
                  className="btn ghost small"
                  style={{ minHeight: 32, padding: '4px 0' }}
                  onClick={() => nav(`/feed/item/${st.item.id}`)}
                >
                  {t('common.edit')}
                </button>
              </div>
              {open === st.item.id && (
                <ul className="timeline">
                  {purchases.map((p) => (
                    <li key={p.id}>
                      <span className="d">{dateShort(p.date)}</span>
                      <span>
                        {num(p.qty)} {unit}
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

      <Sheet open={!!buyFor} onClose={() => setBuyFor(null)} title={`${t('feed.addPurchase')} · ${buyFor?.name ?? ''}`}>
        <Field label={t('common.date')}>
          <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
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
          <button className="btn primary" data-enter disabled={busy || !(parseFloat(qty) > 0)} onClick={savePurchase}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>
    </div>
  )
}
