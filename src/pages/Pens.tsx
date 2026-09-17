import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageProps } from '../App'
import { Empty, Field, Input, PageHead, RowBody, Sheet } from '../components/ui'
import { db } from '../db/db'
import { deletePen, savePen } from '../db/pens'
import type { Pen } from '../db/types'
import { headsNow, targetsInPenNow } from '../calc/headcount'
import { allTargets } from '../calc/snapshot'
import { useBusy } from '../hooks/useBusy'
import { useIsOwner } from '../sync/role'

export default function Pens({ s }: PageProps) {
  const { t } = useTranslation()
  const owner = useIsOwner() // workers see the list only (item 7)
  const [edit, setEdit] = useState<Partial<Pen> | null>(null)
  const targets = allTargets(s)
  // Heads standing in the pen now, the same rule the Log screen and deletePen's in-use guard
  // use: an animal exited today has left it, though today's costs still count it.
  const heads = (penId: string) => targetsInPenNow(s, penId, targets).reduce((a, x) => a + headsNow(s, x), 0)
  const [busy, run] = useBusy()
  const [err, setErr] = useState<string>()
  const save = () =>
    run(async () => {
      if (!edit?.name?.trim()) return
      const r = await savePen(db, { farmId: s.farm.id, name: edit.name }, { replaceId: edit.id })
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
  return (
    <div className="page stack">
      <PageHead
        title={t('pens.title')}
        back
        right={
          owner ? (
            <button className="btn" onClick={() => setEdit({})}>
              {t('pens.add')}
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
        <Empty text={t('pens.empty')} />
      ) : (
        <div className="card pad0">
          <ul className="list">
            {s.pens.map((p) => (
              <li key={p.id} className={owner ? 'clickable' : undefined}>
                <RowBody onClick={owner ? () => setEdit(p) : undefined}>
                  <div className="grow">
                    <div className="title">{p.name}</div>
                    <div className="meta">
                      {heads(p.id)} {t('pens.occupants')}
                    </div>
                  </div>
                  {owner && <span className="meta">›</span>}
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Sheet open={owner && !!edit} onClose={() => setEdit(null)} title={edit?.id ? t('common.edit') : t('pens.add')}>
        <Field label={t('pens.name')} error={err}>
          <Input
            value={edit?.name ?? ''}
            onChange={(e) => {
              setErr(undefined)
              setEdit({ ...edit, name: e.target.value })
            }}
            autoFocus
          />
        </Field>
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
