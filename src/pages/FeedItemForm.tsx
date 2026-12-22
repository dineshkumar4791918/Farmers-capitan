import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { db } from '../db/db'
import { saveFeedItem } from '../db/feedItems'
import { saveFeedPurchase } from '../db/purchases'
import { isRation } from '../calc/ration'
import { INPUT_CATEGORIES, keepsCrops, type FeedUnit, type InputCategory } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { money, toPaise } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'

const UNITS: FeedUnit[] = ['kg', 'bundle', 'litre', 'bag', 'nos']

/**
 * Add or correct a feed item, or a crop input (item 15: a sack of urea is bought, stocked and
 * applied exactly as a sack of feed is, so it is the same row with a category on it). A page,
 * not a sheet (item 12). A new item can carry its first
 * purchase — quantity, total paid and the date — so a farmer who has just come back from the
 * shop records the sack and its stock in one go. Both halves go through their own write path
 * (`saveFeedItem`, then `saveFeedPurchase` with the id it returns); if the purchase is left
 * blank only the item is written.
 */
export default function FeedItemForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id } = useParams()
  const existing = id ? s.feedItems.find((f) => f.id === id && !isRation(f)) : undefined
  const [name, setName] = useState(existing?.name ?? '')
  const [unit, setUnit] = useState<FeedUnit>(existing?.unit ?? 'kg')
  const crops = keepsCrops(s.farm)
  const [category, setCategory] = useState<InputCategory>(existing?.category ?? (crops ? 'fertilizer' : 'feed'))
  const [date, setDate] = useState(s.today)
  const [qty, setQty] = useState('')
  const [cost, setCost] = useState('')
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()

  const unitLabel = t(`units.${unit}`)
  const buying = parseFloat(qty) > 0
  const close = () => nav('/feed')

  const save = () =>
    run(async () => {
      const r = await saveFeedItem(
        db,
        // 'feed' is the absent value, so a farm of goats stores nothing new (db/types.ts).
        { farmId: s.farm.id, name, unit, category: crops && category !== 'feed' ? category : undefined },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(r.reason === 'duplicate' ? t('animals.tagExists') : t('common.required'))
        return
      }
      // A correction never re-books stock: the first purchase belongs to a new item only.
      if (!existing && buying) {
        await saveFeedPurchase(db, {
          farmId: s.farm.id,
          feedItemId: r.id,
          date,
          qty: parseFloat(qty),
          totalCost: toPaise(cost || 0),
        })
      }
      toast(t('log.saved'))
      close()
    })

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('feed.editItem') : crops ? t('feed.addInput') : t('feed.addItem')} back />
      <Field label={crops ? t('feed.inputName') : t('feed.itemName')} error={err}>
        <Input
          value={name}
          onChange={(e) => {
            setErr(undefined)
            setName(e.target.value)
          }}
          autoFocus
          placeholder="Concentrate, Green fodder, Broiler starter"
        />
      </Field>
      <div className={crops ? 'field-row' : undefined}>
        <Field label={t('feed.unit')}>
          <Select
            value={unit}
            onChange={(e) => setUnit(e.target.value as FeedUnit)}
            options={UNITS.map((u) => ({ value: u, label: t(`units.${u}`) }))}
          />
        </Field>
        {crops && (
          <Field label={t('feed.category')}>
            <Select
              value={category}
              onChange={(e) => setCategory(e.target.value as InputCategory)}
              options={INPUT_CATEGORIES.map((c) => ({ value: c, label: t(`crops.${c}`) }))}
            />
          </Field>
        )}
      </div>
      {!existing && (
        <OwnerOnly>
          <h2 className="form-section">{t('feed.firstPurchase')}</h2>
          <p className="muted small" style={{ margin: '0 0 12px' }}>
            {t('feed.firstPurchaseHint')}
          </p>
          <div className="field-row">
            <Field label={`${t('feed.qty')} (${unitLabel})`}>
              <NumberInput value={qty} onChange={(e) => setQty(e.target.value)} />
            </Field>
            <Field label={`${t('feed.totalCost')} (${s.farm.currency})`}>
              <NumberInput value={cost} onChange={(e) => setCost(e.target.value)} />
            </Field>
          </div>
          <Field label={t('common.date')}>
            <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
          </Field>
          {buying && parseFloat(cost) > 0 && (
            <div className="muted small" style={{ marginBottom: 12 }}>
              {money(toPaise(cost) / parseFloat(qty))} / {unitLabel}
            </div>
          )}
        </OwnerOnly>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={busy || !name.trim()} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
