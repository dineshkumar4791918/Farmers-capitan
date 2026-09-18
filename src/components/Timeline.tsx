import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { dateShort, money, num } from '../lib/format'
import { Empty, RowBody } from './ui'
import { feedCoster } from '../calc/feed'
import { isCropLot, type FeedPurchase } from '../db/types'
import { unitLabel } from '../lib/units'
import { useIsOwner } from '../sync/role'
import type { LogEntry } from '../db/logs'
import { entryText, LogEditor, useLogAuthor } from './LogEditor'

interface Ev {
  date: string
  text: string
  amt?: string
  key: string
  entry?: LogEntry
  who?: string
}

/**
 * Every event of an animal or batch, newest first. Logged entries open the correction sheet
 * when tapped. `grown` is the farm's own fodder priced as purchases (FarmSummary.grownPurchases,
 * item 17), so a feed of the farm's grass shows what it cost to grow.
 */
export function Timeline({
  s,
  type,
  id,
  grown = [],
}: {
  s: Snapshot
  type: 'animal' | 'batch'
  id: string
  grown?: FeedPurchase[]
}) {
  const { t } = useTranslation()
  const isOwner = useIsOwner()
  const { label } = useLogAuthor()
  const [editing, setEditing] = useState<LogEntry | null>(null)
  const costOf = feedCoster(s, grown.length > 0 ? [...s.feedPurchases, ...grown] : s.feedPurchases)
  const ev: Ev[] = []
  const add = (entry: LogEntry, amt?: string) => {
    const x = entryText(s, entry, t)
    ev.push({
      key: entry.row.id,
      date: entry.row.date,
      text: x.session ? `${x.session} · ${x.what}` : x.what,
      amt,
      entry,
      who: label(entry.row),
    })
  }
  for (const l of s.feedLogs)
    if (l.targetType === type && l.targetId === id) add({ kind: 'feed', row: l }, money(-costOf(l)))
  for (const w of s.weightLogs) if (w.targetType === type && w.targetId === id) add({ kind: 'weight', row: w })
  for (const o of s.outputLogs)
    if (o.targetType === type && o.targetId === id)
      add({ kind: 'output', row: o }, o.disposition === 'sold' ? money(o.qty * (o.pricePerUnit ?? 0)) : undefined)
  for (const h of s.healthLogs)
    if (h.targetType === type && h.targetId === id) add({ kind: 'health', row: h }, h.cost ? money(-h.cost) : undefined)
  for (const m of s.penMoves) if (m.targetType === type && m.targetId === id) add({ kind: 'penMove', row: m })
  for (const e of s.expenses)
    if (e.targetType === type && e.targetId === id)
      ev.push({ key: e.id, date: e.periodStart, text: t(`expenses.${e.category}`), amt: money(-e.amount) })
  if (type === 'animal') {
    const a = s.animals.find((x) => x.id === id)
    if (a && a.status !== 'active' && a.exitDate) {
      const w = a.exitWeightKg
        ? ` · ${num(a.exitWeightKg)} kg${a.exitWeightBasis === 'carcass' ? ` (${t('exit.carcass')})` : ''}`
        : ''
      ev.push({
        key: 'exit',
        date: a.exitDate,
        text: `${t(`exit.${a.exitType ?? 'live'}`)}${w}`,
        amt: a.exitPrice ? money(a.exitPrice) : undefined,
      })
    }
    ev.push({
      key: 'entry',
      date: a?.entryDate ?? '',
      text: t(`animals.${a?.entryType ?? 'purchased'}`),
      amt: a?.purchasePrice ? money(-a.purchasePrice) : undefined,
    })
    for (const b of s.breedings) {
      if (b.motherId !== id) continue
      const sire = b.sireId ? s.animals.find((x) => x.id === b.sireId)?.tagNo : b.sireNote
      if (b.matingDate)
        ev.push({
          key: b.id + 'm',
          date: b.matingDate,
          text: `${t('breeding.mated')}${sire ? ` · ${sire}` : ''} · ${t('breeding.expectedShort')} ${dateShort(b.expectedDate ?? '')}${b.status === 'failed' ? ` · ${t('breeding.failed')}` : ''}`,
        })
      if (b.birthDate)
        ev.push({
          key: b.id + 'b',
          date: b.birthDate,
          text: `${t('breeding.delivered')} · ${b.bornAlive ?? 0} ${t('breeding.bornAlive').toLowerCase()}${b.stillborn ? `, ${b.stillborn} ${t('breeding.stillborn').toLowerCase()}` : ''}`,
        })
    }
  }
  if (type === 'batch') {
    const b = s.batches.find((x) => x.id === id)
    // A crop lot's first row is the day it went in, measured in land, not a lot of birds bought.
    if (b && isCropLot(b))
      ev.push({
        key: 'entry',
        date: b.entryDate,
        text: `${t('crops.planted')}${b.areaPlanted ? ` · ${num(b.areaPlanted)} ${unitLabel(t, b.areaUnit ?? 'acre')}` : ''}`,
        amt: b.purchasePrice ? money(-b.purchasePrice) : undefined,
      })
    else if (b)
      ev.push({
        key: 'entry',
        date: b.entryDate,
        text: `${t('animals.purchased')} · ${b.initialCount} ${t('common.count')}`,
        amt: b.purchasePrice ? money(-b.purchasePrice) : undefined,
      })
    for (const e of s.batchEvents)
      if (e.batchId === id) add({ kind: 'batchEvent', row: e }, e.price ? money(e.price) : undefined)
  }
  if (!isOwner) for (const e of ev) e.amt = undefined // workers never see amounts
  ev.sort((a, b) => b.date.localeCompare(a.date))
  if (!ev.length) return <Empty text={t('detail.noData')} />
  return (
    <>
      <ul className="timeline">
        {ev.map((e) => (
          <li key={e.key} className={e.entry ? 'clickable' : ''}>
            <RowBody onClick={e.entry ? () => setEditing(e.entry!) : undefined}>
              <span className="d">{dateShort(e.date)}</span>
              <span>
                {e.text}
                {e.who && <span className="who"> · {t('logs.by', { who: e.who })}</span>}
              </span>
              <span className="right">
                {e.amt}
                {e.entry && <span className="chev">›</span>}
              </span>
            </RowBody>
          </li>
        ))}
      </ul>
      {editing && <LogEditor s={s} entry={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
