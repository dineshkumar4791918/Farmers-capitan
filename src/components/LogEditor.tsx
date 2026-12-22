// Tapping a logged entry (Today list, timelines) opens it here: the same sheet that created
// it, pre-filled, with Save and Delete; or a read-only view when this phone's user may not
// change it (a worker looking at someone else's entry). See src/db/logs.ts for the rules.

import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import type { TFunction } from 'i18next'
import type { Snapshot, Target } from '../calc/snapshot'
import { db } from '../db/db'
import { canDeleteLog, canEditLog, deleteLog, type LogEntry } from '../db/logs'
import { isCropBatch, isTree, type Role } from '../db/types'
import { useToast } from '../hooks/useToast'
import { dateShort, num } from '../lib/format'
import { unitLabel } from '../lib/units'
import { getEngine } from '../sync'
import { authorOf, ensureMembers, useMembers, type Author } from '../sync/members'
import { useRole } from '../sync/role'
import { useSyncState } from '../sync/useSync'
import { BatchEventSheet } from './BatchEventSheet'
import { FeedForm } from './FeedForm'
import { HealthSheet, MovePenSheet, OutputSheet, WeightSheet } from './sheets'
import { HarvestSheet } from './HarvestSheet'
import { Sheet } from './ui'

/** Plain words for an entry: the target's name, what was logged, and the session when there is one. */
export function entryText(s: Snapshot, e: LogEntry, t: TFunction): { target: string; what: string; session?: string } {
  const targetName = (type: string, id: string) =>
    type === 'animal'
      ? s.animals.find((a) => a.id === id)?.tagNo
      : type === 'batch'
        ? s.batches.find((b) => b.id === id)?.name
        : s.pens.find((p) => p.id === id)?.name
  const penName = (pid?: string) => s.pens.find((p) => p.id === pid)?.name ?? t('common.none')
  switch (e.kind) {
    case 'feed': {
      const item = s.feedItems.find((f) => f.id === e.row.feedItemId)
      return {
        target: targetName(e.row.targetType, e.row.targetId) ?? '?',
        what: `${item?.name ?? '?'} ${num(e.row.qty)} ${item ? t(`units.${item.unit}`) : ''}${e.row.wasted ? ` · ${t('log.wastedShort')}` : ''}`.trim(),
        session: t(`session.${e.row.session}`),
      }
    }
    case 'weight':
      return {
        target: targetName(e.row.targetType, e.row.targetId) ?? '?',
        what: `${t('log.weight')} ${num(e.row.weightKg)} kg${e.row.method === 'estimate' ? ` (${t('log.estimate')})` : ''}`,
      }
    case 'output': {
      const { type, disposition } = e.row
      // Milk and eggs stored on a farm that makes products were kept to make them from (item 22).
      const forProducts = !!s.farm.makesProducts && disposition === 'stored' && (type === 'milk' || type === 'eggs')
      const became = forProducts
        ? t('products.forProducts')
        : t(`log.${disposition === 'fed_back' ? 'fedBack' : disposition}`)
      return {
        target: targetName(e.row.targetType, e.row.targetId) ?? '?',
        what: `${t(`log.${type}`)} ${num(e.row.qty)} ${unitLabel(t, e.row.unit)} · ${became}`,
        session: e.row.session ? t(`session.${e.row.session}`) : undefined,
      }
    }
    case 'health':
      return {
        target: targetName(e.row.targetType, e.row.targetId) ?? '?',
        what: `${t(`health.${e.row.type}`)} · ${e.row.name}${e.row.nextDueDate ? ` · ${t('health.nextDue')} ${dateShort(e.row.nextDueDate)}` : ''}`,
      }
    case 'batchEvent':
      return {
        target: targetName('batch', e.row.batchId) ?? '?',
        what: `${t(`batchEvent.${e.row.type}`)} ${e.row.count}${e.row.totalWeightKg ? ` · ${num(e.row.totalWeightKg)} kg` : ''}`,
      }
    case 'penMove':
      return {
        target: targetName(e.row.targetType, e.row.targetId) ?? '?',
        what: `${t('detail.movePen')}: ${penName(e.row.fromPenId)} → ${penName(e.row.penId)}`,
      }
  }
}

export function authorText(a: Author | undefined, t: TFunction): string | undefined {
  if (!a) return undefined
  return a.kind === 'name' ? a.name : t(`logs.${a.kind}`)
}

/**
 * Who logged a row, as shown beside timeline rows: `label(row)` is "you", "owner", the
 * member's email name, or undefined when the farm is not linked. Also fetches the member
 * list once for the owner when online.
 */
export function useLogAuthor(): {
  label: (row: { createdBy?: string }) => string | undefined
  role: Role
  userId?: string
  state: ReturnType<typeof useSyncState>
} {
  const { t } = useTranslation()
  const role = useRole()
  const state = useSyncState()
  const members = useMembers()
  const userId = state?.userId
  const farmId = state?.farmId
  useEffect(() => {
    if (farmId && userId) void ensureMembers(getEngine().api, farmId, role)
  }, [farmId, userId, role])
  return { label: (row) => authorText(authorOf(row.createdBy, { userId, role, members }), t), role, userId, state }
}

export function LogEditor({ s, entry, onClose }: { s: Snapshot; entry: LogEntry; onClose: () => void }) {
  const { t } = useTranslation()
  const toast = useToast()
  const { label, role, userId, state } = useLogAuthor()
  const editable = canEditLog(entry.row, role, userId)
  const deletable = canDeleteLog(entry.row, role, userId)
  const who = label(entry.row)
  const remove = async () => {
    if (!confirm(t('logs.deleteConfirm'))) return
    await deleteLog(db, entry, s)
    toast(t('logs.deleted'))
    onClose()
  }
  const onDelete = deletable ? remove : undefined
  const note = editable && !deletable ? t('logs.ownerDeletes') : undefined
  const text = entryText(s, entry, t)
  if (state === undefined) return null // the sync row is still loading: decide once it is known

  if (!editable) {
    return (
      <Sheet open onClose={onClose} title={t('logs.readOnlyTitle')}>
        <div className="card">
          <div style={{ fontWeight: 700 }}>{text.target}</div>
          <div>{[text.session, text.what].filter(Boolean).join(' · ')}</div>
          <div className="muted small">{dateShort(entry.row.date)}</div>
        </div>
        <p className="hint" style={{ margin: '12px 0' }}>
          {t('logs.readOnly', { who: who ?? t('logs.owner') })}
        </p>
        <button className="btn block" onClick={onClose}>
          {t('common.close')}
        </button>
      </Sheet>
    )
  }

  const common = { s, open: true, onClose, onDelete, note }
  switch (entry.kind) {
    case 'feed':
      return (
        <Sheet open onClose={onClose} title={t('logs.editTitle')}>
          <FeedForm
            s={s}
            target={{ type: entry.row.targetType, id: entry.row.targetId, name: text.target }}
            existing={entry.row}
            onDone={() => {
              toast(t('logs.updated'))
              onClose()
            }}
            onCancel={onClose}
            onDelete={onDelete}
            note={note}
          />
        </Sheet>
      )
    case 'weight':
      return (
        <WeightSheet {...common} target={{ type: entry.row.targetType, id: entry.row.targetId }} existing={entry.row} />
      )
    case 'output': {
      // A harvest is corrected in the crop's own unit and dispositions, not in litres of milk.
      const harvestOf: Target | undefined =
        entry.row.type !== 'harvest'
          ? undefined
          : entry.row.targetType === 'animal'
            ? ((row) => (row ? { type: 'animal' as const, row } : undefined))(
                s.animals.find((a) => a.id === entry.row.targetId && isTree(a)),
              )
            : ((row) => (row ? { type: 'batch' as const, row } : undefined))(
                s.batches.find((b) => b.id === entry.row.targetId && isCropBatch(b)),
              )
      if (harvestOf) return <HarvestSheet {...common} target={harvestOf} existing={entry.row} />
      return (
        <OutputSheet {...common} target={{ type: entry.row.targetType, id: entry.row.targetId }} existing={entry.row} />
      )
    }
    case 'health':
      return (
        <HealthSheet {...common} target={{ type: entry.row.targetType, id: entry.row.targetId }} existing={entry.row} />
      )
    case 'penMove':
      return (
        <MovePenSheet
          {...common}
          target={{ type: entry.row.targetType, id: entry.row.targetId }}
          existing={entry.row}
        />
      )
    case 'batchEvent': {
      const batch = s.batches.find((b) => b.id === entry.row.batchId)
      const count = batch
        ? batch.initialCount +
          s.batchEvents
            .filter((x) => x.batchId === batch.id)
            .reduce((a, x) => a + (x.type === 'added' ? x.count : -x.count), 0)
        : 0
      return (
        <BatchEventSheet
          s={s}
          batchId={entry.row.batchId}
          type={entry.row.type}
          max={Math.max(0, count)}
          onClose={onClose}
          existing={entry.row}
          onDelete={onDelete}
          note={note}
        />
      )
    }
  }
}
