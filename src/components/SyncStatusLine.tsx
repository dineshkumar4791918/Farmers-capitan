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

/**
 * Offline with entries waiting (docs/REDESIGN.md, 6d): one amber line above every screen while
 * the phone is linked, cannot reach the cloud and holds entries the cloud has not seen. Nothing
 * on a phone that is not linked, or that has nothing waiting.
 */
export function OfflineBar() {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useSyncState()
  if (!state?.userId || status.state !== 'offline' || !status.pendingCount) return null
  return (
    <div className="offline-bar" role="status">
      {t('sync.offlineBanner', { count: status.pendingCount })}
    </div>
  )
}

/** The time of a sync as the pill shows it: 07:45. */
const clock = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/**
 * The sync pill in Home's header (docs/REDESIGN.md): a tick and the time of the last sync, or
 * how many entries are waiting, or the one word that says why nothing moves. Nothing when no
 * cloud farm is linked. Taps through to the cloud screen.
 */
export function SyncPill() {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useSyncState()
  if (!state?.userId) return null
  const stuck = status.state === 'error' || status.state === 'privilege'
  const last = status.at ?? state.lastPulledAt
  const tone = stuck ? 'bad' : status.pendingCount || status.state === 'offline' ? 'warn' : 'ok'
  const text = stuck
    ? t(`sync.${status.state}`)
    : status.state === 'syncing'
      ? t('sync.syncing')
      : status.pendingCount
        ? t('home.syncWaiting', { count: status.pendingCount })
        : status.state === 'offline'
          ? t('sync.offline')
          : last
            ? `\u2713 ${clock(last)}`
            : t('sync.idle')
  return (
    <Link to="/more/cloud" className={'pill ' + tone} aria-label={t('sync.title')}>
      {text}
    </Link>
  )
}
