import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { cropTypeName } from '../calc/crop'
import { liveProductLogs, rawOnHand } from '../calc/productDraw'
import { productBook, productName } from '../calc/products'
import { isRation } from '../calc/ration'
import { computeFarm } from '../calc/summary'
import { MissingItem } from '../components/MissingItem'
import { OwnerOnly } from '../components/OwnerOnly'
import { ResultCard } from '../components/ProductCards'
import { SheetActions } from '../components/sheets'
import { DateField, Field, Input, NumberInput, PageHead, Select } from '../components/ui'
import { db, newId } from '../db/db'
import { canDeleteLog, canEditLog } from '../db/logs'
import { cleanInputs, deleteProductLog, madeFrom, saveProductLog } from '../db/products'
import {
  HARVEST_UNITS,
  type Product,
  type ProductByProduct,
  type ProductInput,
  type ProductInputKind,
  type ProductLog,
  type ProductRawType,
} from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useFullSnapshot } from '../hooks/useSnapshot'
import { useToast } from '../hooks/useToast'
import { fromPaise, num, toPaise } from '../lib/format'
import { unitLabel } from '../lib/units'
import { useIsOwner, useRole } from '../sync/role'
import { useSyncState } from '../sync/useSync'

/** The raw materials the farm produces and logs, so the only ones it can use its own of (item 22). */
const OWN_RAW: readonly ProductRawType[] = ['milk', 'eggs', 'manure', 'harvest']

/** One thing that went in, as typed. */
interface Row {
  id: string
  kind: ProductInputKind
  qty: string
  unit: string
  from: string
  feedItemId?: string
  productId?: string
  label: string
  amount: string
}

interface ByRow {
  label: string
  qty: string
  unit: string
}

const blank = (kind: ProductInputKind): Row => ({
  id: newId(),
  kind,
  qty: '',
  unit: '',
  from: '',
  label: '',
  amount: '',
})

const rowOf = (i: ProductInput): Row => ({
  ...blank(i.kind),
  id: i.id,
  qty: i.qty === undefined ? '' : String(i.qty),
  unit: i.unit ?? '',
  from: i.from ?? '',
  feedItemId: i.feedItemId,
  productId: i.productId,
  label: i.label ?? '',
})

/** Make a batch, or edit one with `:logId` (item 22). A worker records it too, without any money. */
export default function MakeBatch(p: PageProps) {
  const { id, logId } = useParams()
  const role = useRole()
  const state = useSyncState()
  const product = p.s.products.find((x) => x.id === id)
  const existing = logId
    ? p.s.productLogs.find((l) => l.id === logId && l.productId === id && l.type === 'made')
    : undefined
  // Deleted here or on another phone: saving must not bring it back.
  if (!product || (logId && !existing)) return <MissingItem />
  if (existing) {
    if (state === undefined) return null // the sync row is still loading: decide once it is known
    if (!canEditLog(existing, role, state?.userId)) return <Navigate to="/products" replace />
  }
  return <Form key={logId ?? id} {...p} product={product} existing={existing} />
}

function Form({ s, product, existing }: PageProps & { product: Product; existing?: ProductLog }) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const isOwner = useIsOwner()
  const role = useRole()
  const userId = useSyncState()?.userId
  const language = s.farm.language
  const [busy, run] = useBusy()
  const [err, setErr] = useState<string>()

  const feeds = s.feedItems.filter((f) => !isRation(f))
  // Never itself, nor anything made from it: that would go round in a circle.
  const others = s.products
    .filter((x) => !madeFrom(s.products, x.id, product.id))
    .sort((a, b) => productName(a, language).localeCompare(productName(b, language)))
  const own = OWN_RAW.includes(product.rawType)
  const rawUnit =
    s.products.find((x) => product.rawType === 'product' && x.id === product.rawProductId)?.unit ??
    rawOnHand(s, product).unit
  const crop = s.cropTypes.find((c) => product.rawType === 'harvest' && c.id === product.rawCropTypeId)
  const rawName = crop ? cropTypeName(crop, language) : t(`products.from_${product.rawType}`)

  const [date, setDate] = useState(existing?.date ?? s.today)
  const [qty, setQty] = useState(existing ? String(existing.qty) : '')
  const [rows, setRows] = useState<Row[]>(() => {
    if (existing) {
      return (existing.inputs ?? []).map((i) => ({ ...rowOf(i), amount: fromPaise(existing.inputCosts?.[i.id]) }))
    }
    // Same as last time: what went into the batch before, without what was paid.
    const last = liveProductLogs(s)
      .filter((l) => l.type === 'made' && l.productId === product.id)
      .at(-1)
    return (last?.inputs ?? [])
      .filter(
        (i) =>
          (i.kind !== 'own' || own) &&
          (i.kind !== 'stock' || feeds.some((f) => f.id === i.feedItemId)) &&
          (i.kind !== 'product' || others.some((x) => x.id === i.productId)),
      )
      .map((i) => ({ ...rowOf(i), id: newId() }))
  })
  const [byRows, setByRows] = useState<ByRow[]>(
    () => existing?.byProducts?.map((b) => ({ ...b, qty: String(b.qty) })) ?? [],
  )

  const unitOf = (r: Row) =>
    r.kind === 'stock'
      ? (s.feedItems.find((f) => f.id === r.feedItemId)?.unit ?? r.unit)
      : r.kind === 'product'
        ? (s.products.find((x) => x.id === r.productId)?.unit ?? r.unit)
        : r.unit || rawUnit
  const inputs: ProductInput[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    qty: Number(r.qty) || undefined,
    unit: unitOf(r),
    from: r.from,
    feedItemId: r.feedItemId,
    productId: r.productId,
    label: r.label,
  }))
  const kept = cleanInputs(inputs)
  const inputCosts = Object.fromEntries(rows.filter((r) => toPaise(r.amount) > 0).map((r) => [r.id, toPaise(r.amount)]))
  const byProducts: ProductByProduct[] = byRows.map((b) => ({ label: b.label, qty: Number(b.qty), unit: b.unit }))
  const made = Number(qty)
  // An amount without what it is stored against would be dropped without a word.
  const unfinished = (r: Row): string | undefined => {
    if (toPaise(r.amount) <= 0) return undefined
    if (r.kind === 'cost') return r.label.trim() ? undefined : t('products.needLabel')
    return Number(r.qty) > 0 ? undefined : t('products.needQty')
  }
  const unnamed = (b: ByRow) => Number(b.qty) > 0 && !b.label.trim()
  const canSave = !!date && made > 0 && kept.length > 0 && !rows.some(unfinished) && !byRows.some(unnamed)

  // The raw material logged by the batch's day, this batch's own draw left out. The window holds
  // nothing to say about a day before it.
  const inWindow = date >= s.windowFrom
  const onHand =
    own && inWindow
      ? rawOnHand({ ...s, productLogs: s.productLogs.filter((l) => l.id !== existing?.id) }, product, date)
      : undefined

  const full = useFullSnapshot(isOwner)
  const history = useMemo(() => (full ? { s: full, f: computeFarm(full) } : undefined), [full])
  // The batch as typed, worked through the ledger in place of the row it would save over. The
  // made-up id sorts after every real one, so it comes last of its day, as a new save would.
  const draftId = existing?.id ?? 'zzzz-draft'
  const draft: ProductLog = {
    id: draftId,
    farmId: s.farm.id,
    productId: product.id,
    type: 'made',
    date,
    qty: made,
    inputs: kept,
    inputCosts,
  }
  const batch =
    isOwner && history && date && made > 0
      ? productBook(
          { ...history.s, productLogs: [...history.s.productLogs.filter((l) => l.id !== draftId), draft] },
          { full: history },
        )
          .byId.get(product.id)
          ?.batches.find((b) => b.log.id === draftId)
      : undefined

  const set = (id: string, over: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.id === id ? { ...r, ...over } : r)))
  const setBy = (at: number, over: Partial<ByRow>) =>
    setByRows((all) => all.map((b, i) => (i === at ? { ...b, ...over } : b)))
  const close = () => nav(-1)

  const deletable = !!existing && canDeleteLog(existing, role, userId)
  const remove = () =>
    run(async () => {
      if (!existing || !confirm(t('logs.deleteConfirm'))) return
      await deleteProductLog(db, existing.id)
      toast(t('logs.deleted'))
      close()
    })

  const save = () =>
    run(async () => {
      const r = await saveProductLog(
        db,
        {
          farmId: s.farm.id,
          productId: product.id,
          type: 'made',
          date,
          qty: made,
          inputs,
          inputCosts,
          byProducts,
          notes: existing?.notes,
        },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(t('common.gone'))
        return
      }
      const used = kept.reduce((sum, i) => sum + (i.kind === 'own' ? (i.qty ?? 0) : 0), 0)
      toast(t(onHand && used > onHand.left ? 'products.usedMoreThanLogged' : 'settings.saved'))
      close()
    })

  const kinds: { kind: ProductInputKind; label: string; offered: boolean }[] = [
    { kind: 'own', label: rawName, offered: own },
    { kind: 'bought', label: t('products.kind_bought'), offered: true },
    { kind: 'stock', label: t('products.kind_stock'), offered: feeds.length > 0 },
    { kind: 'cost', label: t('products.kind_cost'), offered: true },
    { kind: 'product', label: t('products.kind_product'), offered: others.length > 0 },
  ]
  const addRow = (kind: ProductInputKind) => {
    const r = blank(kind)
    if (kind === 'own' || kind === 'bought') r.unit = rawUnit
    if (kind === 'stock') r.feedItemId = feeds[0]?.id
    if (kind === 'product') r.productId = (others.find((x) => x.id === product.rawProductId) ?? others[0])?.id
    setRows((all) => [...all, r])
  }
  // A saved batch can name an item that is gone since: it stays chosen rather than turning into another.
  const withChosen = (options: { value: string; label: string }[], pick: string | undefined) =>
    !pick || options.some((o) => o.value === pick) ? options : [...options, { value: pick, label: t('common.gone') }]

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('products.editBatch') : t('products.make')} back />
      <p className="muted">{productName(product, language)}</p>
      <Field label={t('common.date')}>
        <DateField value={date} onChange={(e) => setDate(e.target.value)} />
      </Field>

      <h2 className="form-section">{t('products.wentIn')}</h2>
      {onHand && (
        <p className="hint">
          {t('products.rawHint', {
            logged: `${num(onHand.logged, 2)} ${unitLabel(t, onHand.unit)}`,
            elsewhere: `${num(onHand.elsewhere, 2)} ${unitLabel(t, onHand.unit)}`,
            left: `${num(onHand.left, 2)} ${unitLabel(t, onHand.unit)}`,
          })}
        </p>
      )}
      {rows.map((r) => {
        const name = kinds.find((k) => k.kind === r.kind)!.label
        const problem = unfinished(r)
        const quantity = r.kind !== 'cost' && (
          <Field label={t('products.qtyIn', { unit: unitLabel(t, unitOf(r)) })} error={problem}>
            <NumberInput value={r.qty} onChange={(e) => set(r.id, { qty: e.target.value })} />
          </Field>
        )
        const amount = (
          <OwnerOnly>
            <Field label={t('products.amountPaid')}>
              <NumberInput value={r.amount} onChange={(e) => set(r.id, { amount: e.target.value })} />
            </Field>
          </OwnerOnly>
        )
        return (
          <div key={r.id} className="batch-row" role="group" aria-label={name}>
            <div className="row between">
              <strong className="grow">{name}</strong>
              <button
                type="button"
                className="btn ghost"
                aria-label={t('products.removeRow', { name })}
                onClick={() => setRows((all) => all.filter((x) => x.id !== r.id))}
              >
                {t('common.remove')}
              </button>
            </div>
            {r.kind === 'stock' && (
              <Field label={t('products.stockItem')}>
                <Select
                  value={r.feedItemId ?? ''}
                  onChange={(e) => set(r.id, { feedItemId: e.target.value })}
                  options={withChosen(
                    feeds.map((f) => ({ value: f.id, label: f.name })),
                    r.feedItemId,
                  )}
                />
              </Field>
            )}
            {r.kind === 'product' && (
              <Field label={t('products.whichProduct')}>
                <Select
                  value={r.productId ?? ''}
                  onChange={(e) => set(r.id, { productId: e.target.value })}
                  options={withChosen(
                    others.map((x) => ({ value: x.id, label: productName(x, language) })),
                    r.productId,
                  )}
                />
              </Field>
            )}
            {r.kind === 'cost' ? (
              <div className="field-row">
                <Field label={t('products.costFor')} error={problem}>
                  <Input value={r.label} onChange={(e) => set(r.id, { label: e.target.value })} />
                </Field>
                {amount}
              </div>
            ) : r.kind === 'bought' ? (
              <>
                <div className="field-row">
                  {quantity}
                  {amount}
                </div>
                <Field label={t('products.boughtFrom')}>
                  <Input value={r.from} onChange={(e) => set(r.id, { from: e.target.value })} />
                </Field>
              </>
            ) : (
              quantity
            )}
          </div>
        )
      })}
      <div className="row wrap add-row">
        {kinds
          .filter((k) => k.offered)
          .map((k) => (
            <button
              key={k.kind}
              type="button"
              className="btn"
              aria-label={t('products.addRow', { name: k.label })}
              onClick={() => addRow(k.kind)}
            >
              + {k.label}
            </button>
          ))}
      </div>
      {kept.length === 0 && <p className="hint">{t('products.needInput')}</p>}

      <h2 className="form-section">{t('products.cameOut')}</h2>
      <Field label={t('products.qtyMade', { unit: unitLabel(t, product.unit) })} error={err}>
        <NumberInput value={qty} onChange={(e) => setQty(e.target.value)} />
      </Field>
      {byRows.map((b, i) => (
        <div key={i} className="batch-row" role="group" aria-label={t('products.byProduct')}>
          <div className="row between">
            <strong className="grow">{t('products.byProduct')}</strong>
            <button
              type="button"
              className="btn ghost"
              aria-label={t('products.removeRow', { name: t('products.byProduct') })}
              onClick={() => setByRows((all) => all.filter((_, at) => at !== i))}
            >
              {t('common.remove')}
            </button>
          </div>
          <Field label={t('common.name')} error={unnamed(b) ? t('products.needByName') : undefined}>
            <Input value={b.label} onChange={(e) => setBy(i, { label: e.target.value })} />
          </Field>
          <div className="field-row">
            <Field label={t('products.qty')}>
              <NumberInput value={b.qty} onChange={(e) => setBy(i, { qty: e.target.value })} />
            </Field>
            <Field label={t('products.unit')}>
              <Select
                value={b.unit}
                onChange={(e) => setBy(i, { unit: e.target.value })}
                options={[...new Set<string>([...HARVEST_UNITS, b.unit])].map((u) => ({
                  value: u,
                  label: unitLabel(t, u),
                }))}
              />
            </Field>
          </div>
        </div>
      ))}
      <div className="row wrap add-row">
        <button
          type="button"
          className="btn"
          onClick={() => setByRows((all) => [...all, { label: '', qty: '', unit: 'kg' }])}
        >
          {t('products.addByProduct')}
        </button>
      </div>

      {batch ? (
        <ResultCard batch={batch} product={product} />
      ) : (
        isOwner &&
        !history &&
        made > 0 && (
          <p className="muted" role="status">
            {t('products.workingOut')}
          </p>
        )
      )}

      <div className="form-bar">
        <SheetActions
          busy={busy}
          disabled={!canSave}
          onCancel={close}
          onSave={save}
          onDelete={deletable ? remove : undefined}
          note={existing && !deletable ? t('logs.ownerDeletes') : undefined}
        />
      </div>
    </div>
  )
}
