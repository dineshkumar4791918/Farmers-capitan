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
import { useMemo, useState } from 'react'

export default function Home({ s, f }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const hasAny = s.animals.length + s.batches.length > 0
  const sessions = ['morning', 'evening'] as const
  const link = (x: TargetSummary) => (x.type === 'animal' ? `/animals/${x.id}` : `/batches/${x.id}`)
  const due = useMemo(() => allHealthDue(s), [s])
  const births = useMemo(() => expectedBirths(s), [s])
  const [doing, setDoing] = useState<DueItem | null>(null)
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

      <DemoBanner s={s} />
      <SyncStatusLine />
      <InstallCard />
      {hasAny && backupOverdue() && (
        <div className="banner warn">
          <span className="grow">{t('home.backupDue')}</span>
          <Link to="/more/backup" className="btn">
            {t('home.backupNow')}
          </Link>
        </div>
      )}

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
        <div className="tile">
          <div className="label">{t('home.todayFeed')}</div>
          <div className="stack" style={{ marginTop: 6 }}>
            {sessions.map((sess) => (
              <div key={sess} className="row between" style={{ marginTop: 4 }}>
                <span className="small">{t(`session.${sess}`)}</span>
                <span className={'pill ' + (f.feedLoggedToday[sess] ? 'ok' : 'warn')}>
                  {f.feedLoggedToday[sess] ? t('home.logged') : t('home.notLogged')}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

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

      {hasAny && (
        <div className="btn-row">
          <button className="btn primary big" onClick={() => nav('/log')}>
            {t('home.logFeed')}
          </button>
          <button className="btn big" onClick={() => nav('/log?mode=output')}>
            {t('home.logOutput')}
          </button>
        </div>
      )}

      <OnTrackHome s={s} f={f} />
      <OwnerOnly>{hasAny && <SellSignalHome s={s} />}</OwnerOnly>

      {due.length > 0 && (
        <div className="card pad0">
          <div className="muted small" style={{ padding: '10px 14px 0' }}>
            {t('health.due')} ({due.length})
          </div>
          <ul className="list">
            {due.map((d) => (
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

      {doing && (
        <HealthSheet
          s={s}
          target={{ type: doing.log.targetType, id: doing.log.targetId }}
          open
          onClose={() => setDoing(null)}
          prefill={{ type: doing.log.type, name: doing.log.name, repeatDays: doing.repeatDays }}
        />
      )}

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
    </div>
  )
}
