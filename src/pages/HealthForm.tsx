import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { useHealthLogForm, type HealthPrefill } from '../components/HealthFields'
import { PageHead } from '../components/ui'
import type { TargetType } from '../db/types'

const TARGET_TYPES: TargetType[] = ['animal', 'batch', 'pen']

/** The prefill an entry point may hand over in the router state. */
export interface HealthFormState {
  prefill?: HealthPrefill
}

/**
 * Logging a treatment: six fields (type, date, medicine, cost, repeat, notes), so item 12 makes
 * it a full-screen page rather than a bottom sheet — `/health/:targetType/:targetId`, with the
 * sticky Save bar inside `.shell-main` like the other form pages.
 *
 * Every entry point navigates here and carries its prefill in the router state, so the type, the
 * medicine name and the repeat a schedule row suggests survive the navigation: Home's "Done" on a
 * due item, the Health plan card's "Log", the animal and batch pages' "Log health" (no prefill —
 * a free entry) and the Log screen's Health tab (also free). Saving returns to wherever the
 * farmer came from, where the due item has gone because the write landed in the same db path.
 */
export default function HealthForm({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const loc = useLocation()
  const { targetType, targetId } = useParams()
  const state = (loc.state ?? null) as HealthFormState | null
  const known =
    TARGET_TYPES.includes(targetType as TargetType) &&
    !!targetId &&
    (targetType === 'animal'
      ? s.animals.some((a) => a.id === targetId)
      : targetType === 'batch'
        ? s.batches.some((b) => b.id === targetId)
        : s.pens.some((p) => p.id === targetId))
  const close = () => nav(-1)
  const form = useHealthLogForm({
    s,
    target: { type: (targetType ?? 'animal') as TargetType, id: targetId ?? '' },
    prefill: state?.prefill,
    onSaved: close,
  })
  // A stale link (the animal was deleted, or the id was typed) goes home rather than writing a
  // log against nothing. Checked after the hook so the hook order never changes.
  if (!known) return <Navigate to="/" replace />

  return (
    <div className="page form-page narrow">
      <PageHead title={t('health.log')} back />
      {form.fields}
      <div className="form-bar">
        <div className="btn-row">
          <button className="btn" onClick={close}>
            {t('common.cancel')}
          </button>
          <button className="btn primary" data-enter disabled={form.busy || !form.canSave} onClick={form.save}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  )
}
