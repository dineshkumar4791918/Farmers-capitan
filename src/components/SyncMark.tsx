import { useTranslation } from 'react-i18next'
import { isPending } from '../db/logs'
import { useSyncState, useSyncStatus } from '../sync/useSync'

/**
 * Whether a row has reached the cloud (docs/REDESIGN.md, 6d: every unsynced row carries the
 * Waiting pill). Nothing on a phone that is not linked. A row still on this phone says Waiting,
 * or Not synced when the last run failed; a row the cloud has says Synced only when `always`
 * asks for it (Home's done rows), so a long list is not a column of ticks.
 */
export function SyncMark({ row, always }: { row: { updatedAt?: string } | undefined; always?: boolean }) {
  const { t } = useTranslation()
  const status = useSyncStatus()
  const state = useSyncState()
  if (!state?.userId || !row) return null
  if (!isPending(row, state)) return always ? <span className="pill ok">{t('logs.synced')}</span> : null
  const failed = status.state === 'error' || status.state === 'privilege'
  return <span className={'pill ' + (failed ? 'bad' : 'warn')}>{t(failed ? 'logs.failed' : 'logs.pending')}</span>
}

/** Whether the phone follows a cloud farm at all, for a screen that draws differently when it does. */
export function useLinked(): boolean {
  return !!useSyncState()?.userId
}
