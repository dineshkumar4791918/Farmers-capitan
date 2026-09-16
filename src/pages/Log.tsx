import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { Empty, Field, Input, NumberInput, PageHead, Seg, Select } from '../components/ui'
import { HealthSheet, OutputSheet } from '../components/sheets'
import { db, newId } from '../db/db'
import type { Session, TargetType } from '../db/types'
import { costPerUnitOf } from '../calc/feed'
import { countOn, targetsInPenOn } from '../calc/headcount'
import { allTargets } from '../calc/snapshot'
import { money, num } from '../lib/format'
import { useToast } from '../hooks/useToast'
import { OwnerOnly } from '../components/OwnerOnly'

interface Pick { type: TargetType; id: string; name: string; sub: string }

function defaultSession(): Session {
  const h = new Date().getHours()
  return h < 11 ? 'morning' : h < 15 ? 'noon' : 'evening'
}

export default function Log({ s }: PageProps) {
  const { t } = useTranslation()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const mode = params.get('mode') === 'output' ? 'output' : params.get('mode') === 'health' ? 'health' : 'feed'
  const [target, setTarget] = useState<Pick | null>(null)
  const targets = useMemo(() => allTargets(s).filter((x) => countOn(s, x, s.today) > 0), [s])

  const picks: Pick[] = useMemo(() => {
    const out: Pick[] = []
    if (mode !== 'output') for (const p of s.pens) {
      const members = targetsInPenOn(s, p.id, s.today, targets)
      const heads = members.reduce((a, m) => a + countOn(s, m, s.today), 0)
      if (heads > 0) out.push({ type: 'pen', id: p.id, name: p.name, sub: `${t('common.pen')} · ${heads} ${t('common.count')}` })
    }
    for (const x of targets) {
      if (x.type === 'batch') out.push({ type: 'batch', id: x.row.id, name: x.row.name, sub: `${t(`species.${x.row.species}`)} · ${countOn(s, x, s.today)} ${t('common.count')}` })
      else out.push({ type: 'animal', id: x.row.id, name: x.row.tagNo, sub: t(`species.${x.row.species}`) })
    }
    return out
  }, [s, targets, mode, t])

  const loggedToday = useMemo(() => {
    const set = new Set<string>()
    for (const l of s.feedLogs) if (l.date === s.today) set.add(`${l.targetType}:${l.targetId}:${l.session}`)
    return set
  }, [s])

  const recent = useMemo(() => {
    const seen = new Set<string>()
    const list: Pick[] = []
    const logs = mode === 'feed' ? s.feedLogs : mode === 'output' ? s.outputLogs : s.healthLogs
    for (const l of [...logs].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 40)) {
      const k = `${l.targetType}:${l.targetId}`
      if (seen.has(k)) continue
      const p = picks.find((x) => x.type === l.targetType && x.id === l.targetId)
      if (p) { seen.add(k); list.push(p) }
      if (list.length >= 4) break
    }
    return list
  }, [s, picks, mode])

  const sess = defaultSession()

  return (
    <div className="page stack">
      <PageHead title={t('log.title')} />
      <Seg value={mode} onChange={(m) => { setTarget(null); setParams(m === 'feed' ? {} : { mode: m }) }} options={[{ value: 'feed', label: t('detail.feed') }, { value: 'output', label: t('log.output') }, { value: 'health', label: t('health.title') }]} />

      {!target && (
        <>
          <h2>{mode === 'feed' ? t('log.pickTarget') : t('log.whichOne')}</h2>
          {picks.length === 0 && <Empty text={t('log.noTargets')} />}
          {recent.length > 0 && <TargetList title={t('log.recent')} items={recent} onPick={setTarget} done={(p) => loggedToday.has(`${p.type}:${p.id}:${sess}`)} />}
          {picks.length > 0 && <TargetList title={t('common.all')} items={picks} onPick={setTarget} done={(p) => mode === 'feed' && loggedToday.has(`${p.type}:${p.id}:${sess}`)} />}
        </>
      )}

      {target && mode === 'feed' && (
        <FeedForm s={s} target={target} picks={picks} onDone={(next) => { toast(t('log.feedDone')); setTarget(next ?? null) }} onCancel={() => setTarget(null)} />
      )}
      {target && mode === 'output' && target.type !== 'pen' && (
        <OutputSheet s={s} target={{ type: target.type, id: target.id }} open onClose={() => setTarget(null)} />
      )}
      {target && mode === 'health' && (
        <HealthSheet s={s} target={{ type: target.type, id: target.id }} open onClose={() => setTarget(null)} />
      )}
    </div>
  )
}

function TargetList({ title, items, onPick, done }: { title: string; items: Pick[]; onPick: (p: Pick) => void; done: (p: Pick) => boolean }) {
  return (
    <div className="card pad0">
      <div className="muted small" style={{ padding: '10px 14px 0' }}>{title}</div>
      <ul className="list">
        {items.map((p) => (
          <li key={`${p.type}:${p.id}`} className="clickable" onClick={() => onPick(p)}>
            <div className="grow"><div className="title">{p.name}</div><div className="meta">{p.sub}</div></div>
            {done(p) && <span className="pill ok">✓</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

function FeedForm({ s, target, picks, onDone, onCancel }: { s: PageProps['s']; target: Pick; picks: Pick[]; onDone: (next?: Pick) => void; onCancel: () => void }) {
  const { t } = useTranslation()
  const last = useMemo(() => [...s.feedLogs].filter((l) => l.targetType === target.type && l.targetId === target.id).sort((a, b) => b.date.localeCompare(a.date))[0], [s, target])
  const [date, setDate] = useState(s.today)
  const [session, setSession] = useState<Session>(defaultSession())
  const [itemId, setItemId] = useState(last?.feedItemId ?? s.feedItems[0]?.id ?? '')
  const [qty, setQty] = useState('')
  const item = s.feedItems.find((f) => f.id === itemId)
  const unitCost = item ? costPerUnitOf(s, item.id) : 0
  const q = parseFloat(qty)
  const cost = q > 0 ? Math.round(q * unitCost) : 0
  const idx = picks.findIndex((p) => p.type === target.type && p.id === target.id)
  const next = idx >= 0 && idx < picks.length - 1 ? picks[idx + 1] : undefined

  const save = async (goNext: boolean) => {
    if (!(q > 0) || !item) return
    await db.feedLogs.add({ id: newId(), farmId: s.farm.id, date, session, feedItemId: item.id, qty: q, costAtLog: cost, targetType: target.type, targetId: target.id })
    onDone(goNext ? next : undefined)
  }

  if (s.feedItems.length === 0) {
    return <div className="card"><p className="muted" style={{ marginTop: 0 }}>{t('log.noFeedItems')}</p><Link to="/feed" className="btn primary block">{t('log.addFeedItem')}</Link></div>
  }

  return (
    <div className="card">
      <div className="row between" style={{ marginBottom: 10 }}>
        <div><div style={{ fontWeight: 700 }}>{target.name}</div><div className="muted small">{target.sub}</div></div>
        {last && <button className="btn" style={{ minHeight: 36 }} onClick={() => { setItemId(last.feedItemId); setQty(String(last.qty)) }}>{t('log.sameAsYesterday')}</button>}
      </div>
      <div className="field-row">
        <Field label={t('log.feedItem')}><Select value={itemId} onChange={(e) => setItemId(e.target.value)} options={s.feedItems.map((f) => ({ value: f.id, label: f.name }))} /></Field>
        <Field label={`${t('log.qty')} (${item ? t(`units.${item.unit}`) : ''})`}><NumberInput value={qty} onChange={(e) => setQty(e.target.value)} autoFocus /></Field>
      </div>
      <div className="field-row">
        <Field label={t('log.session')}><Select value={session} onChange={(e) => setSession(e.target.value as Session)} options={(['morning', 'noon', 'evening'] as Session[]).map((x) => ({ value: x, label: t(`session.${x}`) }))} /></Field>
        <Field label={t('common.date')}><Input type="date" value={date} max={s.today} onChange={(e) => setDate(e.target.value)} /></Field>
      </div>
      <OwnerOnly><div className="muted small" style={{ marginBottom: 12 }}>{t('log.cost')}: {money(cost)} ({money(unitCost)} / {item ? t(`units.${item.unit}`) : ''}{last ? ` · ${t('log.recent')}: ${num(last.qty)}` : ''})</div></OwnerOnly>
      <div className="btn-row">
        <button className="btn" onClick={onCancel}>{t('common.cancel')}</button>
        <button className="btn primary" disabled={!(q > 0)} onClick={() => save(false)}>{t('common.save')}</button>
        {next && <button className="btn primary" disabled={!(q > 0)} onClick={() => save(true)}>{t('log.saveNext')}</button>}
      </div>
    </div>
  )
}
