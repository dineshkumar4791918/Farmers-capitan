import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { COBB500_CURVE, curveName, curvesFor, isBuiltInCurve } from '../calc/growthCurve'
import { db, newId } from '../db/db'
import { deleteGrowthCurve, saveGrowthCurve } from '../db/farm'
import type { GrowthCurve } from '../db/types'
import { useBusy } from '../hooks/useBusy'
import { useToast } from '../hooks/useToast'
import { useRole } from '../sync/role'
import { Field, Input, PageHead } from '../components/ui'

type Row = { day: string; weightKg: string; fcr: string; mortalityPct: string }

const toRows = (c: GrowthCurve): Row[] =>
  c.points.map((p) => ({
    day: String(p.day),
    weightKg: String(p.weightKg),
    fcr: String(p.fcr),
    mortalityPct: String(p.mortalityPct),
  }))

/**
 * One growth curve, as a full page with the sticky Save bar (docs/REDESIGN.md, 7a): the same
 * shell as the ration and schedule forms. `new` starts from the Cobb 500 points, so a farmer
 * edits a real curve rather than typing forty numbers. Reached from the Settings card.
 */
export default function CurveForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const toast = useToast()
  const role = useRole()
  const { id = 'new' } = useParams()
  const existing = id === 'new' ? undefined : curvesFor(s.farm).find((c) => c.id === id)
  const [curve] = useState<GrowthCurve>(
    () => existing ?? { id: newId(), name: '', points: COBB500_CURVE.points.map((p) => ({ ...p })) },
  )
  const isNew = !existing
  // The box shows the name the card showed; leaving it alone keeps the stored name, so editing a
  // built-in curve's points in Tamil does not quietly rewrite its name on the farm row.
  const shownName = isNew ? '' : curveName(curve)
  const [name, setName] = useState(shownName)
  const [rows, setRows] = useState<Row[]>(() => toRows(curve))
  const [err, setErr] = useState<string>()
  const [busy, run] = useBusy()
  const builtIn = isBuiltInCurve(curve.id)
  const overridden = (s.farm.growthCurves ?? []).some((c) => c.id === curve.id)
  const setCell = (i: number, k: keyof Row, v: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const close = () => nav('/more/settings')

  const save = () =>
    run(async () => {
      const points = rows.map((r) => ({
        day: parseFloat(r.day),
        weightKg: parseFloat(r.weightKg),
        fcr: parseFloat(r.fcr),
        mortalityPct: parseFloat(r.mortalityPct),
      }))
      const typed = name.trim()
      const kept = typed === shownName.trim() ? curve.name : typed
      const row: GrowthCurve = { id: curve.id, name: kept || curve.name || t('onTrack.custom'), points }
      const r = await saveGrowthCurve(db, role, s.farm, row) // drops empty rows; refused when none is left
      if (!r.ok) {
        setErr(t('onTrack.needRow'))
        return
      }
      toast(t('settings.saved'))
      close()
    })
  const remove = () =>
    run(async () => {
      if (!confirm(t('common.confirm'))) return
      await deleteGrowthCurve(db, role, s.farm, curve.id)
      toast(t('settings.saved'))
      close()
    })

  const cell = (i: number, k: keyof Row, label: string, integer = false) => (
    <input
      type="number"
      inputMode={integer ? 'numeric' : 'decimal'}
      step={integer ? '1' : 'any'}
      min={integer ? '1' : '0'}
      value={rows[i][k]}
      onChange={(e) => setCell(i, k, e.target.value)}
      aria-label={label}
    />
  )

  return (
    <div className="page form-page narrow">
      <PageHead title={isNew ? t('onTrack.newCurve') : shownName} back />
      <Field label={t('onTrack.curveName')}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={COBB500_CURVE.name} autoFocus />
      </Field>
      <div className="curve-grid">
        <span className="h">{t('onTrack.dayCol')}</span>
        <span className="h">{t('onTrack.weightCol')}</span>
        <span className="h">{t('onTrack.fcrCol')}</span>
        <span className="h">{t('onTrack.mortCol')}</span>
        <span />
      </div>
      {rows.map((_, i) => (
        <div className="curve-grid" key={i}>
          {cell(i, 'day', t('onTrack.dayCol'), true)}
          {cell(i, 'weightKg', t('onTrack.weightCol'))}
          {cell(i, 'fcr', t('onTrack.fcrCol'))}
          {cell(i, 'mortalityPct', t('onTrack.mortCol'))}
          <button
            type="button"
            className="x"
            aria-label={t('common.delete')}
            onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      {err && (
        <div className="neg small" style={{ marginBottom: 8 }}>
          {err}
        </div>
      )}
      <button
        className="btn block"
        style={{ marginBottom: 12 }}
        onClick={() => setRows((rs) => [...rs, { day: '', weightKg: '', fcr: '', mortalityPct: '' }])}
      >
        {t('onTrack.addRow')}
      </button>
      {builtIn && overridden && (
        <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
          {t('onTrack.reset')}
        </button>
      )}
      {!builtIn && !isNew && (
        <button className="btn block danger" style={{ marginBottom: 12 }} disabled={busy} onClick={remove}>
          {t('onTrack.deleteCurve')}
        </button>
      )}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={busy} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
