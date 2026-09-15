import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import type { PageProps } from '../App'
import { Money, Tile } from '../components/ui'
import { backupOverdue } from '../db/backup'
import type { TargetSummary } from '../calc/summary'
import { money } from '../lib/format'

export default function Home({ s, f }: PageProps) {
  const { t } = useTranslation()
  const nav = useNavigate()
  const hasAny = s.animals.length + s.batches.length > 0
  const sessions = ['morning', 'evening'] as const
  const link = (x: TargetSummary) => (x.type === 'animal' ? `/animals/${x.id}` : `/batches/${x.id}`)

  return (
    <div className="page stack">
      <div className="page-head"><h1>{s.farm.name}</h1></div>

      {hasAny && backupOverdue() && (
        <div className="banner warn">
          <span className="grow">{t('home.backupDue')}</span>
          <Link to="/more/backup" className="btn">{t('home.backupNow')}</Link>
        </div>
      )}

      <div className="tiles">
        <Tile label={t('home.headcount')} value={f.activeAnimals} sub={t('home.animals')} />
        <Tile label={t('animals.batches')} value={f.activeBatches} sub={`${f.activeBirds} ${t('home.birds')}`} />
        <Tile label={t('home.profit')} value={<Money v={f.totalProfit} />}
          sub={<>{t('home.revenue')} {money(f.totalRevenue)} · {t('home.cost')} {money(f.totalCost)}</>} />
        <div className="tile">
          <div className="label">{t('home.todayFeed')}</div>
          <div className="stack" style={{ marginTop: 6 }}>
            {sessions.map((sess) => (
              <div key={sess} className="row between" style={{ marginTop: 4 }}>
                <span className="small">{t(`session.${sess}`)}</span>
                <span className={'pill ' + (f.feedLoggedToday[sess] ? 'ok' : 'warn')}>{f.feedLoggedToday[sess] ? t('home.logged') : t('home.notLogged')}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {!hasAny && (
        <div className="card">
          <p className="muted" style={{ margin: '0 0 12px' }}>{t('home.noAnimals')}</p>
          <div className="btn-row">
            <Link to="/animals/new" className="btn primary">{t('animals.addAnimal')}</Link>
            <Link to="/batches/new" className="btn">{t('animals.addBatch')}</Link>
          </div>
        </div>
      )}

      {hasAny && (
        <div className="btn-row">
          <button className="btn primary big" onClick={() => nav('/log')}>{t('home.logFeed')}</button>
          <button className="btn big" onClick={() => nav('/log?mode=output')}>{t('home.logOutput')}</button>
        </div>
      )}

      {(f.best || f.worst) && (
        <div className="card pad0">
          <ul className="list">
            {f.best && (
              <li className="clickable" onClick={() => nav(link(f.best!))}>
                <div className="grow"><div className="meta">{t('home.best')}</div><div className="title">{f.best.name}</div></div>
                <div className="amt"><Money v={f.best.profitAfter} sign /></div>
              </li>
            )}
            {f.worst && (
              <li className="clickable" onClick={() => nav(link(f.worst!))}>
                <div className="grow"><div className="meta">{t('home.worst')}</div><div className="title">{f.worst.name}</div></div>
                <div className="amt"><Money v={f.worst.profitAfter} sign /></div>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}
