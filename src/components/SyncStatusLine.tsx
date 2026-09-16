import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/db'
import { useSyncStatus } from '../sync/useSync'

/** Home: one small line with the sync state and the last sync time. Renders nothing when no cloud farm is linked. */
export function SyncStatusLine() {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useLiveQuery(() => db.syncState.toArray(), [])?.[0]
  if (!state?.userId) return null
  const tone = status.state === 'syncing' ? 'dim' : status.state === 'ok' || status.state === 'idle' ? 'ok' : status.state === 'offline' ? 'warn' : 'bad'
  const label = status.state === 'idle' ? (state.lastPulledAt ? t('sync.ok') : t('sync.idle')) : t(`sync.${status.state}`)
  const last = status.at ?? state.lastPulledAt
  return (
    <Link to="/more/cloud" className="row between small muted" style={{ padding: '0 2px' }}>
      <span><span className={'pill ' + tone}>{label}</span>{' '}{t(`sync.${state.role}`)}</span>
      <span>{t('sync.lastSync')}: {last ? new Date(last).toLocaleString() : t('sync.never')}</span>
    </Link>
  )
}
