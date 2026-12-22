import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { batchDryKg, dryPerUnit, isRation, rationCost } from '../calc/ration'
import { db } from '../db/db'
import { saveFeedItem } from '../db/feedItems'
import type { FeedItem, FeedUnit, RationIngredient } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { money, num } from '../lib/format'
import { OwnerOnly } from '../components/OwnerOnly'
import { Field, Input, NumberInput, PageHead, Select } from '../components/ui'

/** Units a ration can be logged in. 'kg' means wet kg as fed; the others carry a measured wet weight. */
export const TROUGH_UNITS: FeedUnit[] = ['kg', 'bucket', 'mug']

interface Row {
  feedItemId: string
  dryKg: string
}

/**
 * Create or edit a ration (backlog item 9), as a full-screen page with a sticky Save bar
 * (item 12: seven fields plus a repeating ingredient row never fitted a sheet with the
 * keyboard up). Name, trough unit with its wet weight, the dry ingredients of one prepared
 * batch (existing kg feed items) and the wet kg that batch yields; the computed lines update
 * as the farmer types (calc/ration.ts).
 */
export default function RationForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const { id } = useParams()
  const existing = id ? s.feedItems.find((f) => f.id === id && isRation(f)) : undefined
  const grains = useMemo(() => s.feedItems.filter((f) => f.unit === 'kg' && !isRation(f)), [s])
  const [name, setName] = useState(existing?.name ?? '')
  const [unit, setUnit] = useState<FeedUnit>(existing?.unit ?? 'bucket')
  const [unitWet, setUnitWet] = useState(existing?.unitWetKg ? String(existing.unitWetKg) : '')
  const [yieldWet, setYieldWet] = useState(existing?.yieldWetKg ? String(existing.yieldWetKg) : '')
  const [rows, setRows] = useState<Row[]>(
    existing?.recipe?.length
      ? existing.recipe.map((r) => ({ feedItemId: r.feedItemId, dryKg: String(r.dryKg) }))
      : [{ feedItemId: grains[0]?.id ?? '', dryKg: '' }],
  )
  const [busy, run] = useBusy()
  const [err, setErr] = useState<string>()

  const recipe: RationIngredient[] = rows
    .map((r) => ({ feedItemId: r.feedItemId, dryKg: parseFloat(r.dryKg) }))
    .filter((r) => r.feedItemId && r.dryKg > 0)
  const yieldWetKg = parseFloat(yieldWet) > 0 ? parseFloat(yieldWet) : undefined
  const unitWetKg = unit === 'kg' ? 1 : parseFloat(unitWet) > 0 ? parseFloat(unitWet) : undefined
  const draft: FeedItem = {
    id: existing?.id ?? '',
    farmId: s.farm.id,
    name: name.trim(),
    unit,
    kind: 'ration',
    recipe,
    yieldWetKg,
    unitWetKg,
  }
  const dryBatch = batchDryKg(draft)
  const perUnit = dryPerUnit(draft)
  const cost = rationCost(s, draft)
  const unitLabel = t(`units.${unit}`)
  const valid = !!draft.name && recipe.length > 0 && !!yieldWetKg && !!unitWetKg
  const nameOf = (gid: string) => grains.find((g) => g.id === gid)?.name ?? '?'
  const close = () => nav('/feed')

  const setRow = (i: number, patch: Partial<Row>) => setRows(rows.map((r, k) => (k === i ? { ...r, ...patch } : r)))
  const save = () =>
    run(async () => {
      if (!valid) return
      const r = await saveFeedItem(
        db,
        { farmId: s.farm.id, name: draft.name, unit, kind: 'ration', recipe, yieldWetKg, unitWetKg },
        { replaceId: existing?.id },
      )
      if (!r.ok) {
        setErr(r.reason === 'duplicate' ? t('animals.tagExists') : t('common.required'))
        return
      }
      toast(t('log.saved'))
      close()
    })

  if (grains.length === 0) {
    return (
      <div className="page form-page narrow">
        <PageHead title={t('ration.add')} back />
        <p className="muted">{t('ration.noKgItems')}</p>
        <div className="form-bar">
          <div className="btn-row">
            <button className="btn" onClick={close}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="page form-page narrow">
      <PageHead title={existing ? t('ration.edit') : t('ration.add')} back />
      <Field label={t('ration.name')} error={err}>
        <Input
          value={name}
          onChange={(e) => {
            setErr(undefined)
            setName(e.target.value)
          }}
          autoFocus
          placeholder="Sprouted grain, Soaked maize"
        />
      </Field>
      <div className="field-row">
        <Field label={t('ration.unit')}>
          <Select
            value={unit}
            onChange={(e) => setUnit(e.target.value as FeedUnit)}
            options={TROUGH_UNITS.map((u) => ({ value: u, label: t(`units.${u}`) }))}
          />
        </Field>
        {unit !== 'kg' && (
          <Field label={t('ration.unitWetKg', { unit: unitLabel })}>
            <NumberInput value={unitWet} onChange={(e) => setUnitWet(e.target.value)} />
          </Field>
        )}
      </div>
      <div className="field">
        <span>{t('ration.ingredients')}</span>
      </div>
      {rows.map((r, i) => (
        <div className="ration-row" key={i}>
          <Field label={t('ration.ingredient')}>
            <Select
              value={r.feedItemId}
              onChange={(e) => setRow(i, { feedItemId: e.target.value })}
              options={grains.map((g) => ({ value: g.id, label: g.name }))}
            />
          </Field>
          <Field label={t('ration.dryKg')}>
            <NumberInput value={r.dryKg} onChange={(e) => setRow(i, { dryKg: e.target.value })} />
          </Field>
          <button
            className="btn"
            type="button"
            aria-label={t('ration.remove')}
            disabled={rows.length === 1}
            onClick={() => setRows(rows.filter((_, k) => k !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        className="btn ghost small"
        type="button"
        style={{ minHeight: 36, padding: '4px 0', marginBottom: 12 }}
        onClick={() => setRows([...rows, { feedItemId: grains[0].id, dryKg: '' }])}
      >
        + {t('ration.addIngredient')}
      </button>
      <Field label={t('ration.yieldWetKg')} hint={t('ration.hint', { unit: unitLabel })}>
        <NumberInput value={yieldWet} onChange={(e) => setYieldWet(e.target.value)} />
      </Field>
      <div className="muted small" style={{ marginBottom: 12 }}>
        <div>
          {t('ration.dryPerBatch')}: {num(dryBatch, 2)} kg · {t('ration.dryPerUnit', { unit: unitLabel })}:{' '}
          {num(perUnit, 2)} kg
        </div>
        <OwnerOnly>
          <div>
            {t('ration.costPerUnit', { unit: unitLabel })}: {money(cost.perUnit)}
          </div>
          {cost.uncosted.length > 0 && (
            <div>{t('ration.uncosted', { names: cost.uncosted.map(nameOf).join(', ') })}</div>
          )}
        </OwnerOnly>
      </div>
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={busy || !valid} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
