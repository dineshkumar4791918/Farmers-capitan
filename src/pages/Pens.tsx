import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Empty, Field, Input, NumberInput, PageHead, RowBody, Select, Sheet } from '../components/ui'
import { db } from '../db/db'
import { deletePen, savePen } from '../db/pens'
import { AREA_UNITS, isCropLot, keepsAnimals, keepsCrops, type AreaUnit, type Pen, type PenKind } from '../db/types'
import { headsNow, targetsInPenNow } from '../calc/headcount'
import { isPlot } from '../calc/plots'
import { allTargets } from '../calc/snapshot'
import { unitLabel } from '../lib/units'
import { num } from '../lib/format'
import { useBusy } from '../hooks/useBusy'
import { useIsOwner } from '../sync/role'

/**
 * Pens and plots (item 15). One screen, because they are one table and one idea: a place with
 * costs, shared by whoever is standing on it. A farm that keeps only animals never sees the word
 * plot, and a farm that keeps only crops never sees the word pen; a farm that keeps both sees
 * the kind on each row and picks it when adding.
 */
export default function Pens({ s }: PageProps) {
  const { t } = useTranslation()
  const owner = useIsOwner() // workers see the list only (item 7)
  const both = keepsAnimals(s.farm) && keepsCrops(s.farm)
  const plotsOnly = keepsCrops(s.farm) && !keepsAnimals(s.farm)
  const [edit, setEdit] = useState<Partial<Pen> | null>(null)
  const targets = allTargets(s)
  // What is standing in the pen now, the same rule the Log screen uses: an animal exited today
  // has left it, though today's costs still count it. On a plot it is the crops growing on it.
  const members = (penId: string) => targetsInPenNow(s, penId, targets)
  const heads = (penId: string) => members(penId).reduce((a, x) => a + headsNow(s, x), 0)
  const crops = (penId: string) => members(penId).filter((x) => x.type === 'batch' && isCropLot(x.row)).length
  const [busy, run] = useBusy()
  const [err, setErr] = useState<string>()
  const kindOf = (p: Partial<Pen>): PenKind => p.kind ?? (plotsOnly ? 'plot' : 'pen')
  const save = () =>
    run(async () => {
      if (!edit?.name?.trim()) return
      const r = await savePen(
        db,
        {
          farmId: s.farm.id,
          name: edit.name,
          kind: kindOf(edit) === 'plot' ? 'plot' : undefined,
          area: edit.area,
          areaUnit: edit.areaUnit ?? 'acre',
        },
        { replaceId: edit.id },
      )
      if (!r.ok) {
        if (r.reason === 'duplicate') setErr(t('animals.tagExists'))
        return
      }
      setEdit(null)
    })
  const remove = () =>
    run(async () => {
      if (!edit?.id || heads(edit.id) > 0 || !confirm(t('common.confirm'))) return
      const r = await deletePen(db, edit.id)
      if (r.ok) setEdit(null)
    })

  const title = plotsOnly ? t('pens.plotsTitle') : both ? t('pens.bothTitle') : t('pens.title')
  const addLabel = plotsOnly ? t('pens.addPlot') : t('pens.add')
  const editing = edit ? kindOf(edit) : 'pen'
  return (
    <div className="page stack">
      <PageHead
        title={title}
        back
        right={
          owner ? (
            <button className="btn" onClick={() => setEdit({ kind: plotsOnly ? 'plot' : undefined })}>
              {addLabel}
            </button>
          ) : undefined
        }
      />
      {!owner && (
        <p className="muted small" style={{ margin: 0 }}>
          {t('fixes.pensReadOnly')}
        </p>
      )}
      {s.pens.length === 0 ? (
        <Empty text={plotsOnly ? t('pens.plotsEmpty') : t('pens.empty')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {s.pens.map((p) => (
              <li key={p.id} className={owner ? 'clickable' : undefined}>
                <RowBody onClick={owner ? () => setEdit(p) : undefined}>
                  <div className="grow">
                    <div className="title">{p.name}</div>
                    <div className="meta">
                      {both && `${isPlot(p) ? t('pens.plot') : t('pens.pen')} · `}
                      {isPlot(p) ? (
                        <>
                          {p.area ? `${num(p.area)} ${unitLabel(t, p.areaUnit ?? 'acre')} · ` : ''}
                          {crops(p.id)} {t('pens.crops')}
                        </>
                      ) : (
                        <>
                          {heads(p.id)} {t('pens.occupants')}
                        </>
                      )}
                    </div>
                  </div>
                  {owner && <span className="meta">›</span>}
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Sheet open={owner && !!edit} onClose={() => setEdit(null)} title={edit?.id ? t('common.edit') : addLabel}>
        <Field label={editing === 'plot' ? t('pens.plotName') : t('pens.name')} error={err}>
          <Input
            value={edit?.name ?? ''}
            onChange={(e) => {
              setErr(undefined)
              setEdit({ ...edit, name: e.target.value })
            }}
            autoFocus
          />
        </Field>
        {both && (
          <Field label={t('pens.kind')}>
            <Select
              value={editing}
              onChange={(e) => setEdit({ ...edit, kind: e.target.value as PenKind })}
              options={[
                { value: 'pen', label: t('pens.pen') },
                { value: 'plot', label: t('pens.plot') },
              ]}
            />
          </Field>
        )}
        {editing === 'plot' && (
          <div className="field-row">
            <Field label={t('crops.area')}>
              <NumberInput
                value={edit?.area !== undefined ? String(edit.area) : ''}
                onChange={(e) => setEdit({ ...edit, area: parseFloat(e.target.value) })}
              />
            </Field>
            <Field label={t('crops.areaUnit')}>
              <Select
                value={edit?.areaUnit ?? 'acre'}
                onChange={(e) => setEdit({ ...edit, areaUnit: e.target.value as AreaUnit })}
                options={AREA_UNITS.map((u) => ({ value: u, label: unitLabel(t, u) }))}
              />
            </Field>
          </div>
        )}
        <div className="btn-row">
          {edit?.id && heads(edit.id) === 0 && (
            <button className="btn danger" disabled={busy} onClick={remove}>
              {t('common.delete')}
            </button>
          )}
          <button className="btn" onClick={() => setEdit(null)}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" disabled={busy || !edit?.name?.trim()} onClick={save}>
            {t('common.save')}
          </button>
        </div>
      </Sheet>
    </div>
  )
}
