import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { cropTypeName } from '../calc/crop'
import { productName } from '../calc/products'
import { db } from '../db/db'
import { deleteProduct, madeFrom, saveProduct } from '../db/products'
import { HARVEST_UNITS, PRODUCT_RAW_TYPES, type Product, type ProductRawType } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { MissingItem } from '../components/MissingItem'
import { OwnerOnly } from '../components/OwnerOnly'
import { fromPaise, toPaise } from '../lib/format'
import { unitLabel } from '../lib/units'

const OTHER = '__other'

/** Add or edit a product (item 22). The owner's page: it holds the two prices. */
export default function ProductForm(p: PageProps) {
  const { id } = useParams()
  const existing = id ? p.s.products.find((x) => x.id === id) : undefined
  // Deleted here or on another phone: saving must not bring it back as a new one.
  if (id && !existing) return <MissingItem />
  return <Form key={id} {...p} existing={existing} />
}

function Form({ s, existing }: PageProps & { existing?: Product }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const language = s.farm.language
  const [name, setName] = useState(existing?.name ?? '')
  const [nameTa, setNameTa] = useState(existing?.nameTa ?? '')
  const known = existing ? (HARVEST_UNITS as readonly string[]).includes(existing.unit) : true
  const [unitPick, setUnitPick] = useState(existing ? (known ? existing.unit : OTHER) : 'kg')
  const [unitFree, setUnitFree] = useState(existing && !known ? existing.unit : '')
  const [rawType, setRawType] = useState<ProductRawType>(existing?.rawType ?? 'milk')
  const [cropPick, setCropPick] = useState(existing?.rawCropTypeId)
  const [productPick, setProductPick] = useState(existing?.rawProductId)
  const [keepsDays, setKeepsDays] = useState(existing?.keepsDays ? String(existing.keepsDays) : '')
  const [salePrice, setSalePrice] = useState(fromPaise(existing?.salePrice))
  const [rawPrice, setRawPrice] = useState(fromPaise(existing?.rawPrice))
  const [err, setErr] = useState<string>()
  const [deleteErr, setDeleteErr] = useState<string>()
  const [busy, run] = useBusy()

  const unit = unitPick === OTHER ? unitFree : unitPick
  // A fodder crop is fed to the animals, not made into anything.
  const crops = s.cropTypes
    .filter((c) => c.shape !== 'fodder')
    .map((c) => ({ value: c.id, label: cropTypeName(c, language) }))
    .sort((a, b) => a.label.localeCompare(b.label))
  // Never itself, nor anything made from it: that would go round in a circle.
  const products = s.products
    .filter((x) => !existing || !madeFrom(s.products, x.id, existing.id))
    .map((x) => ({ value: x.id, label: productName(x, language) }))
    .sort((a, b) => a.label.localeCompare(b.label))
  const chosen = (options: { value: string }[], pick: string | undefined) =>
    options.some((o) => o.value === pick) ? pick : options[0]?.value
  const rawCropTypeId = rawType === 'harvest' ? chosen(crops, cropPick) : undefined
  const rawProductId = rawType === 'product' ? chosen(products, productPick) : undefined
  const incomplete = (rawType === 'harvest' && !rawCropTypeId) || (rawType === 'product' && !rawProductId)
  const days = Math.floor(Number(keepsDays))
  const close = () => nav('/products')

  const save = () =>
    run(async () => {
      const r = await saveProduct(
        db,
        {
          farmId: s.farm.id,
          name,
          nameTa,
          unit,
          rawType,
          rawCropTypeId,
          rawProductId,
          keepsDays: days > 0 ? days : undefined,
          salePrice: toPaise(salePrice) || undefined,
          rawPrice: toPaise(rawPrice) || undefined,
        },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(t(r.reason === 'required' ? 'products.needName' : `products.${r.reason}`))
        return
      }
      toast(t('settings.saved'))
      close()
    })
  const remove = () =>
    run(async () => {
      if (!existing || !confirm(t('common.confirm'))) return
      const r = await deleteProduct(db, existing.id)
      if (!r.ok && r.reason === 'in_use') {
        setDeleteErr(t('products.inUse'))
        return
      }
      toast(t('settings.saved'))
      close()
    })

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('products.edit') : t('products.add')} back />
      <div className="field-row">
        <Field label={t('products.name')} error={err}>
          <Input
            value={name}
            onChange={(e) => {
              setErr(undefined)
              setName(e.target.value)
            }}
            autoFocus={!existing}
          />
        </Field>
        <Field label={t('products.nameTa')}>
          <Input value={nameTa} onChange={(e) => setNameTa(e.target.value)} />
        </Field>
      </div>
      <div className="field-row">
        <Field label={t('products.unit')}>
          <Select
            value={unitPick}
            onChange={(e) => setUnitPick(e.target.value)}
            options={[
              ...HARVEST_UNITS.map((u) => ({ value: u as string, label: unitLabel(t, u) })),
              { value: OTHER, label: t('products.otherUnit') },
            ]}
          />
        </Field>
        <Field label={t('products.madeFrom')}>
          <Select
            value={rawType}
            onChange={(e) => setRawType(e.target.value as ProductRawType)}
            options={PRODUCT_RAW_TYPES.map((x) => ({ value: x, label: t(`products.from_${x}`) }))}
          />
        </Field>
      </div>
      {unitPick === OTHER && (
        <Field label={t('products.unitName')}>
          <Input value={unitFree} onChange={(e) => setUnitFree(e.target.value)} />
        </Field>
      )}
      {rawType === 'harvest' && (
        <Field label={t('products.whichCrop')} hint={crops.length === 0 ? t('products.noCrop') : undefined}>
          <Select value={rawCropTypeId ?? ''} onChange={(e) => setCropPick(e.target.value)} options={crops} />
        </Field>
      )}
      {rawType === 'product' && (
        <Field label={t('products.whichProduct')} hint={products.length === 0 ? t('products.noProduct') : undefined}>
          <Select value={rawProductId ?? ''} onChange={(e) => setProductPick(e.target.value)} options={products} />
        </Field>
      )}
      <Field label={t('products.keepsDays')} hint={t('products.keepsHint')}>
        <NumberInput value={keepsDays} onChange={(e) => setKeepsDays(e.target.value)} />
      </Field>
      <OwnerOnly>
        <div className="field-row">
          <Field label={t('products.salePrice', { unit: unitLabel(t, unit.trim() || 'kg') })}>
            <NumberInput value={salePrice} onChange={(e) => setSalePrice(e.target.value)} />
          </Field>
          <Field label={t('products.rawPrice')} hint={t('products.rawPriceHint')}>
            <NumberInput value={rawPrice} onChange={(e) => setRawPrice(e.target.value)} />
          </Field>
        </div>
      </OwnerOnly>

      {existing && (
        <>
          <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
            {t('products.delete')}
          </button>
          {deleteErr && (
            <div className="field" role="alert">
              <div className="err">{deleteErr}</div>
            </div>
          )}
        </>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button
            className="btn primary"
            data-enter
            disabled={busy || incomplete || !name.trim() || !unit.trim()}
            onClick={save}
          >
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
