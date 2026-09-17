import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { COBB500_CURVE, curveName, curvesFor, isBuiltInCurve, normalizePoints } from '../calc/growthCurve'
import { db, newId } from '../db/db'
import { deleteGrowthCurve, saveGrowthCurve } from '../db/farm'
import type { GrowthCurve } from '../db/types'
import { num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { useRole } from '../sync/role'
import { Field, Input, Sheet } from './ui'

type Row = { day: string; weightKg: string; fcr: string; mortalityPct: string }

function toRows(c: GrowthCurve): Row[] {
  return c.points.map((p) => ({
    day: String(p.day),
    weightKg: String(p.weightKg),
    fcr: String(p.fcr),
    mortalityPct: String(p.mortalityPct),
  }))
}

/** Settings card: list of growth curves on this farm, with edit, reset, delete and new. */
export function GrowthCurvesCard({ s }: { s: Snapshot }) {
  const { t } = useTranslation()
  const [editing, setEditing] = useState<GrowthCurve | null>(null)
  const custom = s.farm.growthCurves ?? []
  const curves = curvesFor(s.farm)
  const kind = (c: GrowthCurve) =>
    !isBuiltInCurve(c.id)
      ? t('onTrack.custom')
      : custom.some((x) => x.id === c.id)
        ? t('onTrack.edited')
        : t('onTrack.builtIn')
  const last = (c: GrowthCurve) => {
    const p = normalizePoints(c.points)
    return p[p.length - 1]
  }
  return (
    <div className="card pad0">
      <div style={{ padding: '14px 14px 0' }}>
        <h2>{t('onTrack.curves')}</h2>
        <p className="muted small" style={{ margin: '0 0 6px' }}>
          {t('onTrack.curvesHint')}
        </p>
      </div>
      <ul className="list">
        {curves.map((c) => (
          <li key={c.id}>
            <div className="grow">
              {/* Built-in names of ours read Tamil here; a renamed or own curve shows what was typed. */}
              <div className="title">{curveName(c)}</div>
              {/* Three facts; Tamil needs two lines for them at 360 px (item 12, .meta.wrap2). */}
              <div className="meta wrap2">
                {kind(c)} · {normalizePoints(c.points).length} {t('onTrack.rows')}
                {last(c) ? ` · ${t('onTrack.day')} ${last(c).day}: ${num(last(c).weightKg, 2)} kg` : ''}
              </div>
            </div>
            <button className="btn" style={{ minHeight: 36 }} onClick={() => setEditing(c)}>
              {t('common.edit')}
            </button>
          </li>
        ))}
        <li>
          <button
            className="btn block"
            onClick={() => setEditing({ id: newId(), name: '', points: COBB500_CURVE.points.map((p) => ({ ...p })) })}
          >
            {t('onTrack.newCurve')}
          </button>
        </li>
      </ul>
      {editing && (
        <CurveSheet
          s={s}
          curve={editing}
          isNew={!curves.some((c) => c.id === editing.id)}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function CurveSheet({
  s,
  curve,
  isNew,
  onClose,
}: {
  s: Snapshot
  curve: GrowthCurve
  isNew: boolean
  onClose: () => void
}) {
  const { t } = useTranslation()
  const toast = useToast()
  const role = useRole()
  // The box shows the name the card showed; leaving it alone keeps the stored name, so editing a
  // built-in curve's points in Tamil does not quietly rewrite its name on the farm row.
  const shownName = curveName(curve)
  const [name, setName] = useState(shownName)
  const [rows, setRows] = useState<Row[]>(toRows(curve))
  const [err, setErr] = useState<string>()
  const builtIn = isBuiltInCurve(curve.id)
  const overridden = (s.farm.growthCurves ?? []).some((c) => c.id === curve.id)
  const setCell = (i: number, k: keyof Row, v: string) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)))

  const save = async () => {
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
    onClose()
  }
  const remove = async () => {
    if (!confirm(t('common.confirm'))) return
    await deleteGrowthCurve(db, role, s.farm, curve.id)
    toast(t('settings.saved'))
    onClose()
  }

  return (
    <Sheet open onClose={onClose} title={isNew ? t('onTrack.newCurve') : shownName}>
      <Field label={t('onTrack.curveName')}>
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={COBB500_CURVE.name} />
      </Field>
      <div className="curve-grid">
        <span className="h">{t('onTrack.dayCol')}</span>
        <span className="h">{t('onTrack.weightCol')}</span>
        <span className="h">{t('onTrack.fcrCol')}</span>
        <span className="h">{t('onTrack.mortCol')}</span>
        <span />
      </div>
      {rows.map((r, i) => (
        <div className="curve-grid" key={i}>
          <input
            type="number"
            inputMode="numeric"
            step="1"
            min="1"
            value={r.day}
            onChange={(e) => setCell(i, 'day', e.target.value)}
            aria-label={t('onTrack.dayCol')}
          />
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={r.weightKg}
            onChange={(e) => setCell(i, 'weightKg', e.target.value)}
            aria-label={t('onTrack.weightCol')}
          />
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={r.fcr}
            onChange={(e) => setCell(i, 'fcr', e.target.value)}
            aria-label={t('onTrack.fcrCol')}
          />
          <input
            type="number"
            inputMode="decimal"
            step="any"
            min="0"
            value={r.mortalityPct}
            onChange={(e) => setCell(i, 'mortalityPct', e.target.value)}
            aria-label={t('onTrack.mortCol')}
          />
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
        <button className="btn block danger" style={{ marginBottom: 12 }} onClick={remove}>
          {t('onTrack.reset')}
        </button>
      )}
      {!builtIn && !isNew && (
        <button className="btn block danger" style={{ marginBottom: 12 }} onClick={remove}>
          {t('onTrack.deleteCurve')}
        </button>
      )}
      <div className="btn-row">
        <button className="btn" onClick={onClose}>
          {t('common.cancel')}
        </button>
        <button className="btn primary" onClick={save}>
          {t('common.save')}
        </button>
      </div>
    </Sheet>
  )
}
