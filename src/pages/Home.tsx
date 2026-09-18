import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { RowBody, Tile } from '../components/ui'
import { backupOverdue } from '../db/backup'
import { OwnerOnly } from '../components/OwnerOnly'
import { SyncStatusLine } from '../components/SyncStatusLine'
import { dateShort } from '../lib/format'
import { expectedBirths } from '../calc/breeding'
import { SellRatePrompt } from '../components/SellSignal'
import { DemoBanner } from '../components/Demo'
import { InstallCard } from '../components/InstallCard'
import { INSTALL_HINT_KEY, installHint, readInstallEnv, useInstallPrompt } from '../lib/install'
import { useMemo } from 'react'
import { CollapsingBanner } from '../components/CollapsingBanner'
import { DeathsCard, HealthDueCard } from '../components/DueToday'
import { CropDueCard } from '../components/CropPlan'
import { WeakPalmsCard } from '../components/WeakPalms'
import { FeedLowCard } from '../components/FeedLowCard'
import { WorthALook } from '../components/WorthALook'
import { MoneyToggle, useMoneyHidden } from '../components/MoneyToggle'
import { activeCounts, feedLoggedToday } from '../calc/summary'
import { plotsOf } from '../calc/plots'
import { feedStocksFrom } from '../calc/feed'
import { useFeedTotals } from '../hooks/useSnapshot'
import { HomeMoneyTile } from '../components/HomeMoneyTile'
import { keepsAnimals, keepsCrops } from '../db/types'

/**
 * The morning screen (item 13). It answers, in this order, the four things a goat and broiler
 * farmer does between waking and finishing the first round:
 *
 * 1. Feed — today's two sessions and the two log buttons, first and biggest.
 * 2. Anything wrong or due today — deaths since yesterday, then the two most urgent health items.
 * 3. Enough feed to get through — any item with under five days of cover.
 * 4. Anything to decide — one "Worth a look" card of what crossed a line.
 *
 * Then the numbers, then the banners, which collapse to one line once hidden (item 12). On a
 * 360x640 phone the first three answers begin above the fold with the demo farm loaded.
 */
export default function Home({ s }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const animals = keepsAnimals(s.farm)
  const crops = keepsCrops(s.farm)
  const counts0 = useMemo(() => activeCounts(s), [s])
  // "Anything on the farm at all": on a crop farm that is a season planted, not a goat bought.
  const hasAny = animals ? s.animals.length + s.batches.length > 0 : counts0.activeCrops > 0
  // The counts and today's sessions come off the window: both read the herd and today alone.
  const counts = counts0
  const loggedToday = useMemo(() => feedLoggedToday(s), [s])
  // Days of feed left is everything bought minus everything fed, which the window cannot hold.
  // Streamed off the feed indexes instead, so answer 3 is right without loading the logs behind it.
  const totals = useFeedTotals(s)
  const stocks = useMemo(() => (totals ? feedStocksFrom(s.feedItems, totals) : []), [s.feedItems, totals])
  const sessions = ['morning', 'evening'] as const
  const births = useMemo(() => expectedBirths(s), [s])
  const installPrompt = useInstallPrompt()
  const installable = useMemo(() => installHint(readInstallEnv()) === 'ios', []) || !!installPrompt
  const backupDue = hasAny && backupOverdue()
  // Money on Home hides and unhides, remembered per phone, default hidden. A worker never sees
  // money at all (<OwnerOnly>, and the server sends no prices), so the control is not rendered
  // for one: this is a display preference, not the rule.
  const [hidden, toggleMoney] = useMoneyHidden()

  return (
    <div className="page stack">
      <div className="page-head">
        <h1>{s.farm.name}</h1>
        <OwnerOnly>
          <div className="head-actions">
            <MoneyToggle hidden={hidden} onToggle={toggleMoney} />
          </div>
        </OwnerOnly>
      </div>

      {/* 1. Feed. The sessions and the two quick logs come first and keep the biggest targets. */}
      {hasAny && (
        <div className="card today-card">
          <div className="muted small" style={{ marginBottom: 6 }}>
            {t('home.todayTitle')}
          </div>
          {/* Morning and evening are a feed round. A crop is not fed twice a day, so a farm
              without animals gets the two buttons and none of the pills (item 15). */}
          {animals && (
            <div className="today-sessions">
              {sessions.map((sess) => (
                <span key={sess} className={'pill ' + (loggedToday[sess] ? 'ok' : 'warn')}>
                  <span className="who">{t(`session.${sess}`)}</span>
                  {loggedToday[sess] ? t('home.logged') : t('home.notLogged')}
                </span>
              ))}
            </div>
          )}
          <div className="btn-row">
            <button className="btn primary big" onClick={() => nav('/log')}>
              {animals ? t('home.logFeed') : t('home.logInput')}
            </button>
            <button className="btn big" onClick={() => nav(animals ? '/log?mode=output' : '/crops')}>
              {animals ? t('home.logOutput') : t('home.logHarvest')}
            </button>
          </div>
        </div>
      )}

      {!hasAny && (
        <div className="card">
          <p className="muted" style={{ margin: '0 0 12px' }}>
            {animals ? t('home.noAnimals') : t('home.noCrops')}
          </p>
          <div className="btn-row">
            {animals && (
              <>
                <Link to="/animals/new" className="btn primary">
                  {t('animals.addAnimal')}
                </Link>
                <Link to="/batches/new" className="btn">
                  {t('animals.addBatch')}
                </Link>
              </>
            )}
            {crops && (
              <Link to="/crops/new" className={'btn' + (animals ? '' : ' primary')}>
                {t('crops.addLot')}
              </Link>
            )}
          </div>
        </div>
      )}

      {/* 2. Anything wrong or due today. */}
      <DeathsCard s={s} />
      <HealthDueCard s={s} />
      {crops && <CropDueCard s={s} />}
      {crops && <WeakPalmsCard />}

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

      {/* 3. Enough feed to get through. */}
      <FeedLowCard stocks={stocks} />

      {/* 4. Anything to decide. */}
      {animals && <WorthALook hidden={hidden} />}

      {/* Then the numbers. The money tile keeps its shape when the figures are hidden, so
          toggling does not move anything below it. */}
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
          <HomeMoneyTile hidden={hidden} />
        </OwnerOnly>
      </div>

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
