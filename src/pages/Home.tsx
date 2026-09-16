import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Money, RowBody, Tile } from '../components/ui'
import { backupOverdue } from '../db/backup'
import { OwnerOnly } from '../components/OwnerOnly'
import { SyncStatusLine } from '../components/SyncStatusLine'
import type { TargetSummary } from '../calc/summary'
import { dateShort, money } from '../lib/format'
import type { DueItem } from '../calc/health'
import { allHealthDue } from '../calc/healthSchedule'
import { expectedBirths } from '../calc/breeding'
import { HealthSheet } from '../components/sheets'
import { OnTrackHome } from '../components/OnTrack'
import { SellSignalHome } from '../components/SellSignal'
import { DemoBanner } from '../components/Demo'
import { InstallCard } from '../components/InstallCard'
import { INSTALL_HINT_KEY, installHint, readInstallEnv, useInstallPrompt } from '../lib/install'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

/** Where a collapsed banner is remembered. Per-phone, so it never goes near the sync tables. */
const bannerKey = (id: string) => `fc:banner:${id}`

function bannerCollapsed(id: string): boolean {
  // Storage throws in a private window and can be blocked outright; a banner is not worth a crash.
  try {
    return localStorage.getItem(bannerKey(id)) === '1'
  } catch {
    return false
  }
}

function setBannerCollapsed(id: string, on: boolean): void {
  try {
    if (on) localStorage.setItem(bannerKey(id), '1')
    else localStorage.removeItem(bannerKey(id))
  } catch {
    /* nothing to remember on a phone that refuses storage */
  }
}

/**
 * A Home banner that collapses instead of disappearing. The banners keep their own hide
 * buttons; this watches the slot and, once the banner has taken itself off the screen,
 * leaves one line naming it with a way back. `when` says the banner is relevant at all
 * (no demo farm, no line about a demo farm), and `onShow` undoes whatever the banner
 * itself remembered so that tapping the line really does bring it back.
 */
function CollapsingBanner({
  id,
  label,
  when,
  onShow,
  children,
}: {
  id: string
  label: string
  when: boolean
  onShow?: () => void
  /** A banner with its own hide button gets `hide` to call instead of unmounting itself. */
  children: ReactNode | ((hide: () => void) => ReactNode)
}) {
  const { t } = useTranslation()
  const slot = useRef<HTMLDivElement>(null)
  const [collapsed, setCollapsed] = useState(() => bannerCollapsed(id))
  // Remount key: showing the banner again has to reset the hidden flag it holds in its own state.
  const [gen, setGen] = useState(0)
  const hide = () => {
    setBannerCollapsed(id, true)
    setCollapsed(true)
  }
  useEffect(() => {
    const el = slot.current
    if (!el) return
    const check = () => {
      if (el.childElementCount === 0) {
        setBannerCollapsed(id, true)
        setCollapsed(true)
      }
    }
    check()
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true })
    return () => mo.disconnect()
  }, [id, collapsed, gen])

  if (!when) return null
  if (collapsed)
    return (
      <button
        type="button"
        className="banner mini row between"
        onClick={() => {
          setBannerCollapsed(id, false)
          onShow?.()
          setGen((g) => g + 1)
          setCollapsed(false)
        }}
      >
        <span className="grow">{label}</span>
        <span className="more">{t('home.show')}</span>
      </button>
    )
  return (
    <div ref={slot} key={gen}>
      {typeof children === 'function' ? children(hide) : children}
    </div>
  )
}

export default function Home({ s, f }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const hasAny = s.animals.length + s.batches.length > 0
  const sessions = ['morning', 'evening'] as const
  const link = (x: TargetSummary) => (x.type === 'animal' ? `/animals/${x.id}` : `/batches/${x.id}`)
  const due = useMemo(() => allHealthDue(s), [s])
  const births = useMemo(() => expectedBirths(s), [s])
  const [doing, setDoing] = useState<DueItem | null>(null)
  // A farm that has not treated anything for a year can have twenty items due; five is the
  // compact list the plan asks for, and the rest are one tap away.
  const [allDue, setAllDue] = useState(false)
  const shownDue = allDue ? due : due.slice(0, 5)
  const installPrompt = useInstallPrompt()
  const installable = useMemo(() => installHint(readInstallEnv()) === 'ios', []) || !!installPrompt
  const backupDue = hasAny && backupOverdue()
  const dueText = (d: DueItem) =>
    d.status === 'overdue'
      ? `${-d.daysLeft} ${t('health.daysLate')}`
      : d.status === 'today'
        ? t('health.today')
        : `${t('health.inDays')} ${d.daysLeft} ${t('common.days')}`

  return (
    <div className="page stack">
      <div className="page-head">
        <h1>{s.farm.name}</h1>
      </div>

      {/* 1. Today's work. The sessions, the two quick logs and what is due come first, so the
          first thing a farmer can act on is above the fold on a 360x640 screen. */}
      {hasAny && (
        <div className="card today-card">
          <div className="muted small" style={{ marginBottom: 6 }}>
            {t('home.todayTitle')}
          </div>
          <div className="today-sessions">
            {sessions.map((sess) => (
              <span key={sess} className={'pill ' + (f.feedLoggedToday[sess] ? 'ok' : 'warn')}>
                <span className="who">{t(`session.${sess}`)}</span>
                {f.feedLoggedToday[sess] ? t('home.logged') : t('home.notLogged')}
              </span>
            ))}
          </div>
          <div className="btn-row">
            <button className="btn primary big" onClick={() => nav('/log')}>
              {t('home.logFeed')}
            </button>
            <button className="btn big" onClick={() => nav('/log?mode=output')}>
              {t('home.logOutput')}
            </button>
          </div>
        </div>
      )}

      {!hasAny && (
        <div className="card">
          <p className="muted" style={{ margin: '0 0 12px' }}>
            {t('home.noAnimals')}
          </p>
          <div className="btn-row">
            <Link to="/animals/new" className="btn primary">
              {t('animals.addAnimal')}
            </Link>
            <Link to="/batches/new" className="btn">
              {t('animals.addBatch')}
            </Link>
          </div>
        </div>
      )}

      {due.length > 0 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('health.due')} ({due.length})
          </div>
          <ul className="list">
            {shownDue.map((d) => (
              <li key={d.log.id}>
                <div className="grow">
                  <div className="title">
                    {d.targetName} · {d.log.name}
                  </div>
                  <div className="meta">
                    {t(`health.${d.log.type}`)} · <span className={d.status === 'soon' ? '' : 'neg'}>{dueText(d)}</span>{' '}
                    · {dateShort(d.dueDate)}
                  </div>
                </div>
                <button className="btn" style={{ minHeight: 36 }} onClick={() => setDoing(d)}>
                  {t('health.markDone')}
                </button>
              </li>
            ))}
          </ul>
          {due.length > shownDue.length && (
            <button type="button" className="btn ghost block" onClick={() => setAllDue(true)}>
              {t('home.showAll', { count: due.length })}
            </button>
          )}
        </div>
      )}

      {births.length > 0 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('breeding.births')} ({births.length})
          </div>
          <ul className="list">
            {births.map((b) => (
              <li key={b.breeding.id} className="clickable">
                <RowBody onClick={() => nav(`/animals/${b.mother.id}`)}>
                  <div className="grow">
                    <div className="title">{b.mother.tagNo}</div>
                    <div className="meta">
                      {t('breeding.expectedShort')} {dateShort(b.breeding.expectedDate ?? '')}
                    </div>
                  </div>
                  <span className={'pill ' + (b.daysLeft < 0 ? 'bad' : b.daysLeft <= 3 ? 'warn' : 'dim')}>
                    {b.daysLeft < 0 ? t('breeding.overdue') : `${b.daysLeft} ${t('breeding.daysLeft')}`}
                  </span>
                </RowBody>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* 2. The numbers, then the decisions they feed. */}
      <div className="tiles">
        <Tile label={t('home.headcount')} value={f.activeAnimals} sub={t('home.animals')} />
        <Tile label={t('animals.batches')} value={f.activeBatches} sub={`${f.activeBirds} ${t('home.birds')}`} />
        <OwnerOnly>
          <Tile
            label={t('home.profit')}
            value={<Money v={f.totalProfit} />}
            sub={
              <>
                {t('home.revenue')} {money(f.totalRevenue)} · {t('home.cost')} {money(f.totalCost)}
              </>
            }
          />
        </OwnerOnly>
      </div>

      <OnTrackHome s={s} f={f} />
      <OwnerOnly>{hasAny && <SellSignalHome s={s} />}</OwnerOnly>

      <OwnerOnly>
        {(f.best || f.worst) && (
          <div className="card pad0">
            <ul className="list">
              {f.best && (
                <li className="clickable">
                  <RowBody onClick={() => nav(link(f.best!))}>
                    <div className="grow">
                      <div className="meta">{t('home.best')}</div>
                      <div className="title">{f.best.name}</div>
                    </div>
                    <div className="amt">
                      <Money v={f.best.profitAfter} sign />
                    </div>
                  </RowBody>
                </li>
              )}
              {f.worst && (
                <li className="clickable">
                  <RowBody onClick={() => nav(link(f.worst!))}>
                    <div className="grow">
                      <div className="meta">{t('home.worst')}</div>
                      <div className="title">{f.worst.name}</div>
                    </div>
                    <div className="amt">
                      <Money v={f.worst.profitAfter} sign />
                    </div>
                  </RowBody>
                </li>
              )}
            </ul>
          </div>
        )}
      </OwnerOnly>

      {/* 3. Banners last. Each keeps its action after it is hidden, as one line. */}
      <SyncStatusLine />
      <CollapsingBanner id="demo" label={t('home.hiddenDemo')} when={!!s.farm.demo}>
        <DemoBanner s={s} />
      </CollapsingBanner>
      <CollapsingBanner id="backup" label={t('home.hiddenBackup')} when={backupDue}>
        {(hide) => (
          <div className="banner warn">
            <span className="grow">{t('home.backupDue')}</span>
            <Link to="/more/backup" className="btn">
              {t('home.backupNow')}
            </Link>
            <button type="button" className="btn ghost" aria-label={t('onboard.hide')} onClick={hide}>
              ✕
            </button>
          </div>
        )}
      </CollapsingBanner>
      <CollapsingBanner
        id="install"
        label={t('home.hiddenInstall')}
        when={installable}
        onShow={() => {
          try {
            localStorage.removeItem(INSTALL_HINT_KEY)
          } catch {
            /* nothing to forget */
          }
        }}
      >
        <InstallCard />
      </CollapsingBanner>

      {doing && (
        <HealthSheet
          s={s}
          target={{ type: doing.log.targetType, id: doing.log.targetId }}
          open
          onClose={() => setDoing(null)}
          prefill={{ type: doing.log.type, name: doing.log.name, repeatDays: doing.repeatDays }}
        />
      )}
    </div>
  )
}
