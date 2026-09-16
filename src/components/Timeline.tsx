import { useTranslation } from 'react-i18next'
import type { Snapshot } from '../calc/snapshot'
import { dateShort, money, num } from '../lib/format'
import { Empty } from './ui'
import { feedCoster } from '../calc/feed'
import { useIsOwner } from '../sync/role'

interface Ev { date: string; text: string; amt?: string; key: string }

export function Timeline({ s, type, id }: { s: Snapshot; type: 'animal' | 'batch'; id: string }) {
  const { t } = useTranslation()
  const isOwner = useIsOwner()
  const costOf = feedCoster(s)
  const ev: Ev[] = []
  const feedName = (fid: string) => s.feedItems.find((f) => f.id === fid)?.name ?? '?'
  const penName = (pid?: string) => s.pens.find((p) => p.id === pid)?.name ?? t('common.none')
  for (const l of s.feedLogs) if (l.targetType === type && l.targetId === id)
    ev.push({ key: l.id, date: l.date, text: `${t(`session.${l.session}`)} · ${feedName(l.feedItemId)} ${num(l.qty)}`, amt: money(-costOf(l)) })
  for (const w of s.weightLogs) if (w.targetType === type && w.targetId === id)
    ev.push({ key: w.id, date: w.date, text: `${t('log.weight')} ${num(w.weightKg)} kg${w.method === 'estimate' ? ` (${t('log.estimate')})` : ''}` })
  for (const o of s.outputLogs) if (o.targetType === type && o.targetId === id)
    ev.push({ key: o.id, date: o.date, text: `${t(`log.${o.type}`)} ${num(o.qty)} ${t(`units.${o.unit}`)} · ${t(`log.${o.disposition === 'fed_back' ? 'fedBack' : o.disposition}`)}`, amt: o.disposition === 'sold' ? money(o.qty * (o.pricePerUnit ?? 0)) : undefined })
  for (const h of s.healthLogs) if (h.targetType === type && h.targetId === id)
    ev.push({ key: h.id, date: h.date, text: `${t(`health.${h.type}`)} · ${h.name}${h.nextDueDate ? ` · ${t('health.nextDue')} ${dateShort(h.nextDueDate)}` : ''}`, amt: h.cost ? money(-h.cost) : undefined })
  for (const m of s.penMoves) if (m.targetType === type && m.targetId === id)
    ev.push({ key: m.id, date: m.date, text: `${t('detail.movePen')}: ${penName(m.fromPenId)} → ${penName(m.penId)}` })
  for (const e of s.expenses) if (e.targetType === type && e.targetId === id)
    ev.push({ key: e.id, date: e.periodStart, text: t(`expenses.${e.category}`), amt: money(-e.amount) })
  if (type === 'animal') {
    const a = s.animals.find((x) => x.id === id)
    if (a && a.status !== 'active' && a.exitDate) {
      const w = a.exitWeightKg ? ` · ${num(a.exitWeightKg)} kg${a.exitWeightBasis === 'carcass' ? ` (${t('exit.carcass')})` : ''}` : ''
      ev.push({ key: 'exit', date: a.exitDate, text: `${t(`exit.${a.exitType ?? 'live'}`)}${w}`, amt: a.exitPrice ? money(a.exitPrice) : undefined })
    }
    ev.push({ key: 'entry', date: a?.entryDate ?? '', text: t(`animals.${a?.entryType ?? 'purchased'}`), amt: a?.purchasePrice ? money(-a.purchasePrice) : undefined })
    for (const b of s.breedings) {
      if (b.motherId !== id) continue
      const sire = b.sireId ? s.animals.find((x) => x.id === b.sireId)?.tagNo : b.sireNote
      if (b.matingDate) ev.push({ key: b.id + 'm', date: b.matingDate, text: `${t('breeding.mated')}${sire ? ` · ${sire}` : ''} · ${t('breeding.expectedShort')} ${dateShort(b.expectedDate ?? '')}${b.status === 'failed' ? ` · ${t('breeding.failed')}` : ''}` })
      if (b.birthDate) ev.push({ key: b.id + 'b', date: b.birthDate, text: `${t('breeding.delivered')} · ${b.bornAlive ?? 0} ${t('breeding.bornAlive').toLowerCase()}${b.stillborn ? `, ${b.stillborn} ${t('breeding.stillborn').toLowerCase()}` : ''}` })
    }
  }
  if (type === 'batch') {
    const b = s.batches.find((x) => x.id === id)
    if (b) ev.push({ key: 'entry', date: b.entryDate, text: `${t('animals.purchased')} · ${b.initialCount} ${t('common.count')}`, amt: b.purchasePrice ? money(-b.purchasePrice) : undefined })
  }
  if (type === 'batch') for (const b of s.batchEvents) if (b.batchId === id)
    ev.push({ key: b.id, date: b.date, text: `${t(`batchEvent.${b.type}`)} ${b.count}${b.totalWeightKg ? ` · ${num(b.totalWeightKg)} kg` : ''}`, amt: b.price ? money(b.price) : undefined })
  if (!isOwner) for (const e of ev) e.amt = undefined // workers never see amounts
  ev.sort((a, b) => b.date.localeCompare(a.date))
  if (!ev.length) return <Empty text={t('detail.noData')} />
  return (
    <ul className="timeline">
      {ev.map((e) => <li key={e.key}><span className="d">{dateShort(e.date)}</span><span>{e.text}</span><span className="right">{e.amt}</span></li>)}
    </ul>
  )
}
