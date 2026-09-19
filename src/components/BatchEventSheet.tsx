import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { salePriceFor, saleWeightFor } from '../calc/costPerKilo'
import { db } from '../db/db'
import { saveBatchEvent } from '../db/logs'
import type { BatchCountEvent } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { fromPaise, num, toPaise } from '../lib/format'
import { OwnerOnly } from './OwnerOnly'
import { loadSaleRate } from './SaleCalculator'
import { SheetActions } from './sheets'
import { DateField, Field, Input, NumberInput, Sheet } from './ui'

/**
 * Died / sold / added birds of a batch, or plants lost from and set into a season (item 15,
 * follow-up of 2026-09-19). With `existing` it edits that event. An addition may carry what
 * it cost, which lands in the lot's purchase price; a worker's phone never sends the price.
 */
export function BatchEventSheet({
  s,
  batchId,
  type,
  max,
  lastWeightKg,
  onClose,
  existing,
  onDelete,
  note,
}: {
  s: Snapshot
  batchId: string
  type: 'died' | 'sold' | 'added'
  max: number
  lastWeightKg?: number
  onClose: () => void
  existing?: BatchCountEvent
  onDelete?: () => void
  note?: string
}) {
  const { t } = useTranslation()
  const toast = useToast()
  // A season's events are plants, and the sheet says so.
  const crop = s.batches.find((b) => b.id === batchId)?.kind === 'crop'
  const title =
    crop && type === 'died'
      ? t('crops.plantsLost')
      : crop && type === 'added'
        ? t('crops.plantsAdded')
        : t(`batchEvent.${type}`)
  const [date, setDate] = useState(existing?.date ?? s.today)
  const [count, setCount] = useState(existing ? String(existing.count) : '')
  const [kg, setKg] = useState(existing?.totalWeightKg ? String(existing.totalWeightKg) : '')
  const [price, setPrice] = useState(fromPaise(existing?.price))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [busy, run] = useBusy()
  const n = parseInt(count, 10)
  // When editing, the birds of this event are still counted in `max`.
  const limit = max + (existing && existing.type !== 'added' ? existing.count : 0)
  const valid = n > 0 && (type === 'added' || n <= limit)
  // Sale pre-fill: weight = birds × last average weight, price = weight × the calculator's rate (see calc/costPerKilo.ts).
  const rate = type === 'sold' ? loadSaleRate(s.farm.id) : undefined
  const priceFor = (totalKg: string) => {
    const p = salePriceFor(parseFloat(totalKg), rate)
    return p === undefined ? '' : fromPaise(p)
  }
  const changeCount = (v: string) => {
    setCount(v)
    if (type !== 'sold' || existing) return
    const w = saleWeightFor(parseInt(v, 10), lastWeightKg)
    const kgText = w === undefined ? '' : String(w)
    setKg(kgText)
    setPrice(priceFor(kgText))
  }
  const changeKg = (v: string) => {
    setKg(v)
    if (!existing) setPrice(priceFor(v))
  }
  const save = () =>
    run(async () => {
      if (!valid) return
      await saveBatchEvent(
        db,
        {
          farmId: s.farm.id,
          batchId,
          date,
          type,
          count: n,
          totalWeightKg: type === 'sold' && parseFloat(kg) > 0 ? parseFloat(kg) : undefined,
          price: (type === 'sold' || type === 'added') && price ? toPaise(price) : undefined,
          notes: notes.trim() || undefined,
        },
        { replaceId: existing?.id },
      )
      toast(t(existing ? 'logs.updated' : 'log.saved'))
      onClose()
    })
  return (
    <Sheet open onClose={onClose} title={existing ? `${t('logs.editTitle')} · ${title}` : title}>
      <div className="field-row">
        <Field label={t('common.date')}>
          <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field
          label={`${t('batchEvent.count')}${type !== 'added' ? ` (${t('batchEvent.maxCount', { n: limit })})` : ''}`}
        >
          <NumberInput step="1" value={count} onChange={(e) => changeCount(e.target.value)} autoFocus />
        </Field>
      </div>
      {type === 'sold' && (
        <>
          <div className="field-row">
            <Field label={`${t('batchEvent.weight')} (${t('units.kg')})`}>
              <NumberInput value={kg} onChange={(e) => changeKg(e.target.value)} />
            </Field>
            <OwnerOnly fallback={<div />}>
              <Field label={`${t('batchEvent.price')} (${s.farm.currency})`}>
                <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
              </Field>
            </OwnerOnly>
          </div>
          <OwnerOnly>
            {!existing && lastWeightKg !== undefined && (
              <p className="hint" style={{ marginTop: -6, marginBottom: 10 }}>
                {t(rate ? 'breakeven.prefillHint' : 'breakeven.prefillNoRate', { kg: num(lastWeightKg, 2) })}
              </p>
            )}
          </OwnerOnly>
        </>
      )}
      {type === 'added' && (
        <OwnerOnly>
          <Field label={`${crop ? t('crops.replantCost') : t('batchEvent.addedCost')} (${s.farm.currency})`}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
        </OwnerOnly>
      )}
      <Field label={t('common.notes')}>
        <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <SheetActions busy={busy} disabled={!valid} onCancel={onClose} onSave={save} onDelete={onDelete} note={note} />
    </Sheet>
  )
}
