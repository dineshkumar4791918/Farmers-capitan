import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { productBook, productName } from '../calc/products'
import type { Snapshot } from '../calc/snapshot'
import { db } from '../db/db'
import { canDeleteLog, canEditLog } from '../db/logs'
import { deleteProductLog, saveProductLog } from '../db/products'
import type { Product, ProductLog, ProductLogType } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { fromPaise, num, toPaise } from '../lib/format'
import { unitLabel } from '../lib/units'
import { useIsOwner, useRole } from '../sync/role'
import { useSyncState } from '../sync/useSync'
import { OwnerOnly } from './OwnerOnly'
import { SheetActions } from './sheets'
import { ChoiceField, DateField, Field, NumberInput, Sheet } from './ui'

type Take = Exclude<ProductLogType, 'made'>
const TAKES: readonly Take[] = ['sold', 'home', 'spoiled']

/**
 * Takes a product out of stock (item 22): sold, used at home or spoiled; or corrects such a
 * record. A worker records quantities and is asked no price. Taking more than is in stock saves:
 * the batch may simply not be entered yet.
 */
export function ProductTakeSheet({
  s,
  product,
  existing,
  onClose,
}: {
  s: Snapshot
  product: Product
  existing?: ProductLog
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const isOwner = useIsOwner()
  const role = useRole()
  const userId = useSyncState()?.userId
  const [type, setType] = useState<Take>(existing && existing.type !== 'made' ? existing.type : 'sold')
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [date, setDate] = useState(existing?.date ?? s.today)
  // A recorded sale keeps its own price, even none; anything else starts at the listed one.
  const [price, setPrice] = useState(fromPaise(existing?.type === 'sold' ? existing.pricePerUnit : product.salePrice))
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()
  const unit = unitLabel(t, product.unit)
  const q = Number(qty)
  // What there is to take, this record's own quantity put back.
  const inStock = (productBook(s, { money: false }).byId.get(product.id)?.qty ?? 0) + (existing ? existing.qty : 0)

  const save = () =>
    run(async () => {
      const r = await saveProductLog(
        db,
        {
          farmId: s.farm.id,
          productId: product.id,
          type,
          date,
          qty: q,
          pricePerUnit: isOwner && type === 'sold' && price ? toPaise(price) : undefined,
          notes: existing?.notes,
        },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(t('common.gone'))
        return
      }
      toast(t(q > inStock ? 'products.tookMore' : existing ? 'logs.updated' : 'log.saved'))
      onClose()
    })
  const remove = async () => {
    if (!existing || !confirm(t('logs.deleteConfirm'))) return
    await deleteProductLog(db, existing.id)
    toast(t('logs.deleted'))
    onClose()
  }
  const deletable = !!existing && canDeleteLog(existing, role, userId)

  return (
    <Sheet open onClose={onClose} title={existing ? t('logs.editTitle') : t('products.takeOut')}>
      <p className="muted">{productName(product, s.farm.language)}</p>
      <ChoiceField
        label={t('products.takeType')}
        value={type}
        onChange={setType}
        options={TAKES.map((v) => ({ value: v, label: t(`products.take_${v}`) }))}
      />
      <div className="field-row">
        <Field label={t('products.qtyIn', { unit })} error={err}>
          <NumberInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </Field>
        <Field label={t('common.date')}>
          <DateField value={date} max={s.today} onChange={(e) => setDate(e.target.value)} />
        </Field>
      </div>
      <p className="hint">{t('products.inStockHint', { qty: `${num(inStock, 2)} ${unit}` })}</p>
      {type === 'sold' && (
        <OwnerOnly>
          <Field label={t('products.priceEach', { unit })}>
            <NumberInput value={price} onChange={(e) => setPrice(e.target.value)} />
          </Field>
        </OwnerOnly>
      )}
      <SheetActions
        busy={busy}
        disabled={!(q > 0) || !date}
        onCancel={onClose}
        onSave={save}
        onDelete={deletable ? remove : undefined}
        note={existing && canEditLog(existing, role, userId) && !deletable ? t('logs.ownerDeletes') : undefined}
      />
    </Sheet>
  )
}
