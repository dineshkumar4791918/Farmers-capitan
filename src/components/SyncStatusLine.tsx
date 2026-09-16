import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { getEngine } from '../sync'
import { useSyncState, useSyncStatus } from '../sync/useSync'

/** "N entries waiting to sync", on a linked farm while local changes have not reached the cloud. Nothing otherwise. */
export function PendingLine() {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useSyncState()
  const linked = !!state?.userId
  useEffect(() => {
    if (linked)
      void getEngine()
        .refreshPendingCount()
        .catch(() => {})
  }, [linked])
  if (!linked || !status.pendingCount) return null
  const stuck = status.state === 'offline' || status.state === 'error' || status.state === 'privilege'
  return (
    <Link to="/more/cloud" className={'banner ' + (stuck ? 'warn' : 'info')} role="status">
      <span className="grow">{t('logs.waiting', { count: status.pendingCount })}</span>
      {(stuck || status.state === 'syncing') && <span className="small">{t(`sync.${status.state}`)}</span>}
    </Link>
  )
}

/** Home: one small line with the sync state and the last sync time. Renders nothing when no cloud farm is linked. */
export function SyncStatusLine() {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useSyncState()
  if (!state?.userId) return null
  const tone =
    status.state === 'syncing'
      ? 'dim'
      : status.state === 'ok' || status.state === 'idle'
        ? 'ok'
        : status.state === 'offline'
          ? 'warn'
          : 'bad'
  const label =
    status.state === 'idle' ? (state.lastPulledAt ? t('sync.ok') : t('sync.idle')) : t(`sync.${status.state}`)
  const last = status.at ?? state.lastPulledAt
  return (
    <div className="stack">
      <Link to="/more/cloud" className="row between small muted" style={{ padding: '0 2px' }}>
        <span>
          <span className={'pill ' + tone}>{label}</span> {t(`sync.${state.role}`)}
        </span>
        <span>
          {t('sync.lastSync')}: {last ? new Date(last).toLocaleString() : t('sync.never')}
        </span>
      </Link>
      <PendingLine />
    </div>
  )
}
