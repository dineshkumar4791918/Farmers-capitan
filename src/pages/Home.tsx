import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { RowBody, Seg, Tile } from '../components/ui'
import { backupOverdue } from '../db/backup'
import { OwnerOnly } from '../components/OwnerOnly'
import { SyncPill, SyncStatusLine } from '../components/SyncStatusLine'
import { dateShort } from '../lib/format'
import { expectedBirths } from '../calc/breeding'
import { SellRatePrompt } from '../components/SellSignal'
import { DemoBanner } from '../components/Demo'
import { InstallCard } from '../components/InstallCard'
import { INSTALL_HINT_KEY, installHint, readInstallEnv, useInstallPrompt } from '../lib/install'
import { useMemo, useState } from 'react'
import { CollapsingBanner } from '../components/CollapsingBanner'
import { DeathsCard, HealthDueCard } from '../components/DueToday'
import { CropDueCard } from '../components/CropPlan'
import { WeakPalmsCard } from '../components/WeakPalms'
import { FeedLowCard } from '../components/FeedLowCard'
import { WorthALook } from '../components/WorthALook'
import { MoneyToggle, useMoneyHidden } from '../components/MoneyToggle'
import { activeCounts } from '../calc/summary'
import { plotsOf } from '../calc/plots'
import { feedStocksFrom } from '../calc/feed'
import { useFeedTotals } from '../hooks/useSnapshot'
import { HomeMoneyTile } from '../components/HomeMoneyTile'
import { ProductStockCard, RawKeptCard } from '../components/ProductCards'
import { productBook } from '../calc/products'
import { keepsAnimals, keepsCrops, type Session, type Species } from '../db/types'
import { feedRound, sessionNow } from '../calc/round'
import { IconTile, SpeciesIcon, speciesIcon } from '../components/SpeciesIcon'
import { OwnerNote } from '../components/NoteCard'
import { useLogAuthor } from '../components/LogEditor'
import { useSyncStatus } from '../sync/useSync'
import { quickFeed } from '../db/quickFeed'
import { db } from '../db/db'
import { useToast } from '../hooks/useToast'
import { SyncMark, useLinked } from '../components/SyncMark'
import { DemoStart } from '../components/Demo'
import { useRef } from 'react'

/**
 * The morning screen (item 13), in the shape of the redesign (docs/REDESIGN.md). It answers, in
 * this order, the four things a goat and broiler farmer does between waking and finishing the
 * first round:
 *
 * 1. Feed — the dark header: a greeting, the ring of pens fed this round, the two big actions;
 *    then the round itself, who is still to feed and who has been.
 * 2. Anything wrong — deaths since yesterday.
 * 3. Enough feed to get through — every item as a bar of days left, shortest first.
 * 4. What is due today — the two most urgent health items, and the crop calendar.
 * 5. Anything to decide — one "Worth a look" card of what crossed a line.
 *
 * Then the numbers, then the banners, which collapse to one line once hidden (item 12). On a
 * 360x640 phone the header, the round and the feed stock begin above the fold with the demo
 * farm loaded; the design (docs/REDESIGN.md) puts the stock before what is due, because a
 * store that runs out today is a trip to town this morning.
 */
export default function Home({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const animals = keepsAnimals(s.farm)
  const crops = keepsCrops(s.farm)
  const counts = useMemo(() => activeCounts(s), [s])
  // "Anything on the farm at all": on a crop farm that is a season planted, not a goat bought.
  const hasAny = animals ? s.animals.length + s.batches.length > 0 : counts.activeCrops > 0
  // The round of the session the clock says; the segment switches it.
  const [session, setSession] = useState<Session>(sessionNow)
  const round = useMemo(
    () =>
      feedRound(s, session, { pen: t('common.pen'), count: t('common.count'), species: (sp) => t(`species.${sp}`) }),
    [s, session, t],
  )
  const { label: who } = useLogAuthor()
  const sync = useSyncStatus()
  const toast = useToast()
  const linked = useLinked()
  // Swipe right on a row still to feed: the same entry as last time, this session, in one
  // gesture (docs/REDESIGN.md). A pen never fed opens the form instead. The threshold is well
  // past what a scroll drifts sideways, and a swipe that ends short does nothing.
  const touchX = useRef<number | null>(null)
  const swipeFed = async (r: (typeof round.rows)[number]) => {
    const kind = await quickFeed(db, s, { type: r.type, id: r.id }, session)
    if (kind === 'log') toast(t('home.fedLogged', { name: r.name }))
    else if (kind === 'nothing') openLog(r)
  }
  // Days of feed left is everything bought minus everything fed, which the window cannot hold.
  // Streamed off the feed indexes instead, so answer 3 is right without loading the logs behind it.
  const totals = useFeedTotals(s)
  const stocks = useMemo(() => (totals ? feedStocksFrom(s.feedItems, totals) : []), [s.feedItems, totals])
  const births = useMemo(() => expectedBirths(s), [s])
  // What the farm made and still has (item 22). Quantities only, the same for owner and worker.
  const made = useMemo(() => (s.farm.makesProducts ? productBook(s, { money: false }) : undefined), [s])
  const installPrompt = useInstallPrompt()
  const installable = useMemo(() => installHint(readInstallEnv()) === 'ios', []) || !!installPrompt
  const backupDue = hasAny && backupOverdue()
  // Money on Home hides and unhides, remembered per phone, default hidden. A worker never sees
  // money at all (<OwnerOnly>, and the server sends no prices), so the control is not rendered
  // for one: this is a display preference, not the rule.
  const [hidden, toggleMoney] = useMoneyHidden()
  const hour = new Date().getHours()
  const greeting = t(hour < 12 ? 'home.greetingMorning' : hour < 17 ? 'home.greetingAfternoon' : 'home.greetingEvening')
  const pct = round.total ? (round.fed / round.total) * 100 : 0
  const todo = round.rows.filter((r) => !r.done)
  const done = round.rows.filter((r) => r.done)
  const openLog = (r: (typeof round.rows)[number]) => nav(`/log?target=${r.type}:${r.id}`)
  const timeOf = (iso?: string) =>
    iso ? new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <div className="page stack home-page">
      {/* 1. Feed. The header is the round: what is fed, and the two biggest targets on the screen. */}
      <header className="hero bleed home-hero">
        <div className="greeting">
          <div className="grow">
            <span className="eyebrow">{greeting}</span>
            <h1>{s.farm.name}</h1>
          </div>
          <div className="head-actions">
            <SyncPill />
            <OwnerOnly>
              <MoneyToggle hidden={hidden} onToggle={toggleMoney} />
            </OwnerOnly>
          </div>
        </div>
        {hasAny && animals && round.total > 0 && (
          <div className="row hero-line" style={{ gap: 'var(--sp-4)' }}>
            <div className="ring" style={{ '--pct': pct } as React.CSSProperties} aria-hidden="true">
              <span>
                {round.fed}
                <small>/ {round.total}</small>
              </span>
            </div>
            <div className="grow">
              <div className="eyebrow">
                {t(`session.${session}`)} · {t('home.roundTitle')}
              </div>
              <div className="big-num">
                {round.fed} / {round.total}
              </div>
              <div className="muted small">{t('home.pensFed')}</div>
            </div>
          </div>
        )}
        {hasAny && (
          <div className="btn-row" style={{ marginTop: 'var(--sp-3)' }}>
            <button className="btn primary big" onClick={() => nav('/log')}>
              {animals ? t('home.logFeed') : t('home.logInput')}
            </button>
            <button className="btn big" onClick={() => nav(animals ? '/log?mode=output' : '/crops')}>
              {animals ? t('home.logOutput') : t('home.logHarvest')}
            </button>
          </div>
        )}
        {!hasAny && (
          <p className="muted" style={{ margin: 'var(--sp-3) 0 0' }}>
            {animals ? t('home.emptyTitle') : t('home.noCrops')}
          </p>
        )}
      </header>

      {sync.state === 'privilege' && (
        // Access removed (docs/REDESIGN.md, 6e): the cloud screen has the way to clear this phone.
        <div className="card empty-card">
          <h2>{t('sync.revokedTitle')}</h2>
          <p>{t('sync.revokedBody')}</p>
          <div className="btn-row">
            <Link to="/more/cloud" className="btn primary">
              {t('sync.revokedClear')}
            </Link>
          </div>
        </div>
      )}
      <OwnerNote farm={s.farm} />

      {/* The round: still to feed, then fed. A crop farm has no round (item 15). */}
      {hasAny && animals && round.total > 0 && (
        <div className="card pad0 round-card">
          <div style={{ padding: 'var(--sp-3) var(--sp-4) 0' }}>
            <Seg
              value={session}
              onChange={setSession}
              options={[
                { value: 'morning', label: t('session.morning') },
                { value: 'evening', label: t('session.evening') },
              ]}
            />
          </div>
          <div className="section-label">
            {t('home.todo')} ({todo.length})
            {todo.length > 0 && <span className="swipe-hint"> · {t('home.swipeHint')}</span>}
          </div>
          {todo.length === 0 ? (
            <p className="muted small" style={{ margin: '4px var(--sp-4) var(--sp-3)' }}>
              {t('home.allFed')}
            </p>
          ) : (
            <ul className="list">
              {todo.map((r) => (
                <li
                  key={`${r.type}:${r.id}`}
                  className="clickable"
                  onTouchStart={(e) => {
                    touchX.current = e.touches[0].clientX
                  }}
                  onTouchEnd={(e) => {
                    const x0 = touchX.current
                    touchX.current = null
                    if (x0 !== null && e.changedTouches[0].clientX - x0 > 70) void swipeFed(r)
                  }}
                >
                  <RowBody onClick={() => openLog(r)}>
                    {r.species ? (
                      <SpeciesIcon species={r.species} />
                    ) : (
                      <IconTile src={speciesIcon('goat' as Species)} />
                    )}
                    <div className="grow">
                      <div className="title">{r.name}</div>
                      <div className="meta">{r.sub}</div>
                    </div>
                    <span className="muted">›</span>
                  </RowBody>
                </li>
              ))}
            </ul>
          )}
          {done.length > 0 && (
            <>
              <div className="section-label">
                {t('home.done')} ({done.length})
              </div>
              <ul className="list">
                {done.map((r) => {
                  const by = r.log ? who(r.log) : undefined
                  return (
                    <li key={`${r.type}:${r.id}`}>
                      {r.species ? (
                        <SpeciesIcon species={r.species} done />
                      ) : (
                        <IconTile src={speciesIcon('goat')} done />
                      )}
                      <div className="grow">
                        <div className="title">{r.name}</div>
                        <div className="meta">
                          {[by, timeOf(r.log?.updatedAt)].filter(Boolean).join(' · ') || r.sub}
                        </div>
                      </div>
                      {linked ? <SyncMark row={r.log} always /> : <span className="pill ok">{t('home.markFed')}</span>}
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      )}

      {/* The first day (6a): three ways to start, and the demo. */}
      {!hasAny && (
        <div className="start-cards">
          {animals && (
            <>
              <Link to="/more/pens" className="card">
                <IconTile src="/icons/other.svg" />
                <div className="grow">
                  <div className="title">{t('home.startPen')}</div>
                  <div className="meta">{t('home.startPenSub')}</div>
                </div>
                <span className="muted">›</span>
              </Link>
              <Link to="/animals/new" className="card">
                <IconTile src="/icons/goat.svg" />
                <div className="grow">
                  <div className="title">{t('home.startAnimals')}</div>
                  <div className="meta">{t('home.startAnimalsSub')}</div>
                </div>
                <span className="muted">›</span>
              </Link>
              <Link to="/feed" className="card">
                <IconTile src="/icons/maize.svg" />
                <div className="grow">
                  <div className="title">{t('home.startFeed')}</div>
                  <div className="meta">{t('home.startFeedSub')}</div>
                </div>
                <span className="muted">›</span>
              </Link>
            </>
          )}
          {crops && (
            <Link to="/crops/new" className="card">
              <IconTile src="/icons/paddy.svg" />
              <div className="grow">
                <div className="title">{t('crops.addLot')}</div>
                <div className="meta">{t('home.noCrops')}</div>
              </div>
              <span className="muted">›</span>
            </Link>
          )}
          {/* Or look around a farm that already has a month in it (docs/REDESIGN.md, 6a). */}
          {!s.farm.demo && (
            <div>
              <DemoStart />
              <p className="muted small" style={{ margin: 'var(--sp-2) 0 0', textAlign: 'center' }}>
                {t('onboard.demoHint')}
              </p>
            </div>
          )}
        </div>
      )}

      {/* 2. Anything wrong. A death is the one thing that cannot wait, so it comes before the stock. */}
      <DeathsCard s={s} />

      {/* 3. Enough feed to get through: every item as a bar of days left, shortest first. */}
      <FeedLowCard stocks={stocks} />

      {/* 4. What is due today. */}
      <HealthDueCard s={s} />
      {crops && <CropDueCard s={s} />}
      {crops && <WeakPalmsCard />}
      {made && (
        <>
          <RawKeptCard s={s} />
          <ProductStockCard book={made} language={s.farm.language} />
        </>
      )}

      {births.length > 0 && (
        <div className="card pad0">
          <div className="section-label">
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

      {/* Then the numbers. The money tile keeps its shape when the figures are hidden, so
          toggling does not move anything below it. */}
      {hasAny && (
        <div className="tiles home-tiles">
          {animals && (
            <>
              <Tile label={t('home.headcount')} value={counts.activeAnimals} sub={t('home.animals')} />
              <Tile
                label={t('animals.batches')}
                value={counts.activeBatches}
                sub={`${counts.activeBirds} ${t('home.birds')}`}
              />
            </>
          )}
          {crops && (
            <Tile label={t('crops.title')} value={counts.activeCrops} sub={`${plotsOf(s).length} ${t('home.plots')}`} />
          )}
          <OwnerOnly>
            <HomeMoneyTile hidden={hidden} products={s.farm.makesProducts ? s : undefined} />
          </OwnerOnly>
        </div>
      )}

      {/* 5. Anything to decide. */}
      {animals && <WorthALook hidden={hidden} />}

      {/* Banners last. Each keeps its action after it is hidden, as one line. */}
      <SyncStatusLine />
      <OwnerOnly>{hasAny && animals && <SellRatePrompt s={s} />}</OwnerOnly>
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
    </div>
  )
}
