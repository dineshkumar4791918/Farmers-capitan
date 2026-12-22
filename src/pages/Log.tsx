import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useSearchParams } from 'react-router-dom'
import type { PageProps } from '../App'
import { Empty, PageHead, RowBody, Seg } from '../components/ui'
import { OutputSheet } from '../components/sheets'
import { HarvestSheet } from '../components/HarvestSheet'
import { healthLogPath } from '../components/HealthFields'
import { defaultSession, FeedForm, type FeedTarget } from '../components/FeedForm'
import { entryText, LogEditor, useLogAuthor } from '../components/LogEditor'
import { PendingLine } from '../components/SyncStatusLine'
import { dayKind, entriesOn, isPending, pickDay, type LogEntry } from '../db/logs'
import { addDays } from '../calc/dates'
import { dateShort } from '../lib/format'
import { headsNow, targetsInPenNow } from '../calc/headcount'
import { allTargets, type Target } from '../calc/snapshot'
import { isPlot } from '../calc/plots'
import { cropTypeName } from '../calc/crop'
import { isCropBatch, isTree, keepsAnimals, keepsCrops } from '../db/types'
import { useToast } from '../hooks/useToast'
import { useSyncStatus } from '../sync/useSync'
import { cropIcon, speciesIcon } from '../components/SpeciesIcon'
import { IconTile } from '../components/SpeciesIcon'
import type { Species } from '../db/types'
import { productName } from '../calc/products'
import { OwnerNote } from '../components/NoteCard'

type Pick = FeedTarget
type Mode = 'feed' | 'output' | 'health' | 'today'

export default function Log({ s }: PageProps) {
  const { t } = useTranslation()
  const animals = keepsAnimals(s.farm)
  const crops = keepsCrops(s.farm)
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const m = params.get('mode')
  const mode: Mode = m === 'output' || m === 'health' || m === 'today' ? m : 'feed'
  const nav = useNavigate()
  // The crop calendar and a lot's page send the farmer here already knowing what they are
  // logging against: /log?target=batch:<id> opens the form on it (item 15).
  const wanted = params.get('target')
  const [target, setTarget] = useState<Pick | null>(null)
  // Who can be fed today: an animal exited (or a batch closed) today has already gone, even
  // though the costing head count still counts it for the exit day (src/calc/headcount.ts).
  const targets = useMemo(() => allTargets(s).filter((x) => headsNow(s, x) > 0), [s])

  const picks: Pick[] = useMemo(() => {
    const out: Pick[] = []
    if (mode !== 'output')
      for (const p of s.pens) {
        const members = targetsInPenNow(s, p.id, targets)
        const heads = members.reduce((a, m) => a + headsNow(s, m), 0)
        if (heads === 0) continue
        // A plot is described by the crops standing on it, not by a head count of plants: an
        // area-counted lot counts as one plant, which would read "1 nos" and mean nothing.
        const lots = members.filter((m) => m.type === 'batch' && isCropBatch(m.row)).length
        // The pen's picture is what mostly lives in it; a plot's is its first crop.
        const first = members[0]
        const icon = isPlot(p)
          ? cropIcon(
              first && first.type === 'batch'
                ? s.cropTypes.find((c) => c.id === first.row.cropTypeId)
                : first && first.type === 'animal'
                  ? s.cropTypes.find((c) => c.id === first.row.cropTypeId)
                  : undefined,
            )
          : speciesIcon((first?.row.species as Species | undefined) ?? 'goat')
        out.push({
          type: 'pen',
          id: p.id,
          name: p.name,
          sub: isPlot(p)
            ? `${t('pens.plot')} · ${lots} ${t('pens.crops')}`
            : `${t('common.pen')} · ${heads} ${t('common.count')}`,
          crop: isPlot(p),
          icon,
        })
      }
    for (const x of targets) {
      if (x.type === 'batch' && isCropBatch(x.row))
        // A crop is fed inputs, not feed, and its sub-line says what it is rather than how many
        // plants stand in it (items 15, 16).
        out.push({
          type: 'batch',
          id: x.row.id,
          name: x.row.name,
          sub: cropTypeName(
            s.cropTypes.find((c) => c.id === x.row.cropTypeId),
            s.farm.language,
          ),
          crop: true,
          icon: cropIcon(s.cropTypes.find((c) => c.id === x.row.cropTypeId)),
        })
      else if (x.type === 'batch')
        out.push({
          type: 'batch',
          id: x.row.id,
          name: x.row.name,
          sub: `${t(`species.${x.row.species}`)} · ${headsNow(s, x)} ${t('common.count')}`,
          icon: speciesIcon(x.row.species),
        })
      else if (x.type === 'animal' && isTree(x.row))
        // A tagged palm is described by its crop, not by the word "tree" (item 16).
        out.push({
          type: 'animal',
          id: x.row.id,
          name: x.row.tagNo,
          sub: cropTypeName(
            s.cropTypes.find((c) => c.id === x.row.cropTypeId),
            s.farm.language,
          ),
          crop: true,
          icon: cropIcon(s.cropTypes.find((c) => c.id === x.row.cropTypeId)),
        })
      else
        out.push({
          type: 'animal',
          id: x.row.id,
          name: x.row.tagNo,
          sub: t(`species.${x.row.species}`),
          icon: speciesIcon(x.row.species),
        })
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
      if (p) {
        seen.add(k)
        list.push(p)
      }
      if (list.length >= 4) break
    }
    return list
  }, [s, picks, mode])

  // Health is six fields, so the tab does not open a sheet on the target: it goes to the
  // full-screen health page (item 12), which comes back here when it is saved or cancelled.
  const pick = (p: Pick) => (mode === 'health' ? nav(healthLogPath({ type: p.type, id: p.id })) : setTarget(p))
  /** Leaving the form also drops the ?target= that opened it, so Back lands on the list. */
  const clearTarget = (p: Pick | null) => {
    setTarget(p)
    if (!p && wanted) setParams({}, { replace: true })
  }

  // Resolved from the picks so the name and sub-line are the ones the list would have shown.
  const chosen = target ?? (wanted ? (picks.find((p) => `${p.type}:${p.id}` === wanted) ?? null) : null)
  // Anything whose output is a harvest: a season, a grove or a tagged palm (items 15, 16).
  const cropTarget: Target | null =
    chosen?.type === 'batch'
      ? ((row) => (row ? { type: 'batch' as const, row } : null))(
          s.batches.find((b) => b.id === chosen.id && isCropBatch(b)),
        )
      : chosen?.type === 'animal'
        ? ((row) => (row ? { type: 'animal' as const, row } : null))(
            s.animals.find((a) => a.id === chosen.id && isTree(a)),
          )
        : null
  // What can be made from the day's output is logged here too (item 22).
  const products = s.farm.makesProducts
    ? [...s.products].sort((a, b) => productName(a, s.farm.language).localeCompare(productName(b, s.farm.language)))
    : []
  const sess = defaultSession()
  const [day, setDay] = useState(s.today) // the day the Today tab shows (item 7)
  const dayCount = useMemo(() => entriesOn(s, day).length, [s, day])
  const dayLabel = day === s.today ? t('logs.today') : dateShort(day)
  const idx = chosen ? picks.findIndex((p) => p.type === chosen.type && p.id === chosen.id) : -1
  const next = idx >= 0 && idx < picks.length - 1 ? picks[idx + 1] : undefined

  return (
    <div className="page stack">
      <PageHead title={t('log.title')} />
      <OwnerNote farm={s.farm} />
      <Seg
        className="compact"
        value={mode}
        onChange={(m) => {
          setTarget(null)
          setParams(m === 'feed' ? {} : { mode: m })
        }}
        options={[
          { value: 'feed', label: animals ? t('detail.feed') : t('crops.inputs') },
          { value: 'output', label: animals ? t('log.output') : t('crops.harvest') },
          { value: 'health', label: t('health.title') },
          { value: 'today', label: dayCount ? `${dayLabel} (${dayCount})` : dayLabel },
        ]}
      />
      <PendingLine />

      {mode === 'today' && <TodayList s={s} day={day} onDay={setDay} />}

      {mode !== 'today' && !chosen && (
        <>
          <h2>{mode === 'feed' ? (animals ? t('log.pickTarget') : t('log.pickPlot')) : t('log.whichOne')}</h2>
          {picks.length === 0 && <Empty text={animals ? t('log.noTargets') : t('log.noCrops')} />}
          {/* On a farm that keeps both, the animals are fed and the crops get inputs: two lists
              under two questions, so a grove is never offered as something to feed. */}
          {mode === 'feed' && animals && crops && picks.some((p) => !p.crop) && picks.some((p) => p.crop) && (
            <TargetList
              items={picks.filter((p) => !p.crop)}
              onPick={pick}
              done={(p) => loggedToday.has(`${p.type}:${p.id}:${sess}`)}
            />
          )}
          {mode === 'feed' && animals && crops && picks.some((p) => !p.crop) && picks.some((p) => p.crop) && (
            <h2>{t('log.pickPlot')}</h2>
          )}
          {/* "Recent" used to be a card of rows repeating the pens the full list shows right
              below it. As chips it costs one line, and the animals start a card sooner. */}
          {recent.length > 0 && (
            <div className="recent-chips">
              <span className="label">{t('log.recent')}</span>
              <div className="chips">
                {recent.map((p) => {
                  const ok = !p.crop && loggedToday.has(`${p.type}:${p.id}:${sess}`)
                  return (
                    <button
                      key={`${p.type}:${p.id}`}
                      type="button"
                      className={'chip' + (ok ? ' done' : '')}
                      onClick={() => pick(p)}
                    >
                      {p.name}
                      {ok ? ' \u2713' : ''}
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {picks.length > 0 && (
            <TargetList
              items={
                mode === 'feed' && animals && crops && picks.some((p) => !p.crop) ? picks.filter((p) => p.crop) : picks
              }
              onPick={pick}
              // A session tick belongs to a feeding; an application has no session.
              done={(p) => mode === 'feed' && !p.crop && loggedToday.has(`${p.type}:${p.id}:${sess}`)}
            />
          )}
          {mode === 'output' && products.length > 0 && (
            <>
              <h2>{t('tabs.products')}</h2>
              <div className="card pad0">
                <ul className="list">
                  {products.map((p) => (
                    <li key={p.id} className="clickable">
                      <RowBody onClick={() => nav(`/products/${p.id}/make`)}>
                        <div className="grow">
                          <div className="title">{productName(p, s.farm.language)}</div>
                        </div>
                        <span className="muted">›</span>
                      </RowBody>
                    </li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </>
      )}

      {chosen && mode === 'feed' && (
        <FeedForm
          s={s}
          target={chosen}
          next={next}
          onDone={(goNext) => {
            toast(t(chosen.crop ? 'log.inputDone' : 'log.feedDone'))
            clearTarget(goNext ? (next ?? null) : null)
          }}
          onCancel={() => clearTarget(null)}
        />
      )}
      {/* What comes off a crop is a harvest in that crop's unit, not milk in litres (item 15). */}
      {chosen && mode === 'output' && crops && cropTarget && (
        <HarvestSheet s={s} target={cropTarget} open onClose={() => clearTarget(null)} />
      )}
      {chosen && mode === 'output' && !cropTarget && chosen.type !== 'pen' && (
        <OutputSheet s={s} target={{ type: chosen.type, id: chosen.id }} open onClose={() => clearTarget(null)} />
      )}
    </div>
  )
}

/**
 * Step one of the log (docs/REDESIGN.md): every pen and animal, the ones already fed this
 * session ticked and greyed, and the first one still to feed marked as next.
 */
function TargetList({ items, onPick, done }: { items: Pick[]; onPick: (p: Pick) => void; done: (p: Pick) => boolean }) {
  const { t } = useTranslation()
  const next = items.find((p) => !done(p))
  return (
    <div className="card pad0">
      <ul className="list">
        {items.map((p) => {
          const fed = done(p)
          return (
            <li key={`${p.type}:${p.id}`} className={'clickable' + (p === next ? ' next' : '')}>
              <RowBody onClick={() => onPick(p)}>
                {p.icon && <IconTile src={p.icon} done={fed} />}
                <div className="grow">
                  <div className="title">{p.name}</div>
                  <div className="meta">{p.sub}</div>
                </div>
                {fed ? (
                  <span className="pill ok">✓ {t('home.markFed')}</span>
                ) : p === next ? (
                  <span className="pill info">{t('common.next')}</span>
                ) : (
                  <span className="muted">›</span>
                )}
              </RowBody>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

const timeOf = (iso?: string) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''

/** Today / Yesterday chips and a date picker (no later than today) for the Today tab. */
function DayRow({ day, today, onDay }: { day: string; today: string; onDay: (d: string) => void }) {
  const { t } = useTranslation()
  const kind = dayKind(day, today)
  return (
    <div className="day-row">
      <button
        type="button"
        className={'chip' + (kind === 'today' ? ' on' : '')}
        aria-pressed={kind === 'today'}
        onClick={() => onDay(today)}
      >
        {t('logs.today')}
      </button>
      <button
        type="button"
        className={'chip' + (kind === 'yesterday' ? ' on' : '')}
        aria-pressed={kind === 'yesterday'}
        onClick={() => onDay(addDays(today, -1))}
      >
        {t('fixes.yesterday')}
      </button>
      <input
        type="date"
        className={kind === 'other' ? 'on' : ''}
        aria-label={t('fixes.pickDate')}
        value={day}
        max={today}
        onChange={(e) => onDay(pickDay(e.target.value, today))}
      />
    </div>
  )
}

/**
 * Everything logged on the chosen day (today by default), newest write first, with who logged
 * it and, on a linked farm, whether it has reached the cloud. Tap to correct or delete.
 */
function TodayList({ s, day, onDay }: { s: PageProps['s']; day: string; onDay: (d: string) => void }) {
  const { t } = useTranslation()
  const { label, state } = useLogAuthor()
  const status = useSyncStatus()
  const [editing, setEditing] = useState<LogEntry | null>(null)
  const entries = useMemo(() => entriesOn(s, day), [s, day])
  const linked = !!state?.userId
  const failed = status.state === 'error' || status.state === 'privilege'
  const mark = (e: LogEntry): { tone: 'ok' | 'warn' | 'bad'; text: string } | undefined => {
    if (!linked) return undefined
    if (!isPending(e.row, state)) return { tone: 'ok', text: t('logs.synced') }
    return failed ? { tone: 'bad', text: t('logs.failed') } : { tone: 'warn', text: t('logs.pending') }
  }
  const row = <DayRow day={day} today={s.today} onDay={onDay} />
  if (entries.length === 0)
    return (
      <>
        {row}
        <Empty text={day === s.today ? t('logs.todayEmpty') : t('fixes.dayEmpty', { date: dateShort(day) })} />
      </>
    )
  return (
    <>
      {row}
      <p className="muted small" style={{ margin: 0 }}>
        {t('logs.todayHint')}
      </p>
      <div className="card pad0">
        <ul className="list today">
          {entries.map((e) => {
            const x = entryText(s, e, t)
            const who = label(e.row)
            const pill = mark(e)
            const meta = [
              t(`logs.${e.kind}`),
              x.session,
              who ? t('logs.by', { who }) : undefined,
              timeOf(e.row.updatedAt),
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <li key={`${e.kind}:${e.row.id}`} className="clickable">
                <RowBody onClick={() => setEditing(e)}>
                  <div className="grow">
                    <div className="title">
                      {x.target} <span className="what">· {x.what}</span>
                    </div>
                    <div className="meta">{meta}</div>
                  </div>
                  {pill && <span className={'pill ' + pill.tone}>{pill.text}</span>}
                  <span className="meta">›</span>
                </RowBody>
              </li>
            )
          })}
        </ul>
      </div>
      {editing && <LogEditor s={s} entry={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
