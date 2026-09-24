import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { PageProps } from '../App'
import { PageHead } from '../components/ui'
import { MoreExtras } from '../components/MoreExtras'
import { useIsOwner } from '../sync/role'
import { keepsAnimals, keepsCrops } from '../db/types'
import { plotsOf } from '../calc/plots'
import { OwnerNote } from '../components/NoteCard'

/* Lucide-style glyphs for the rows (docs/REDESIGN.md). */
const glyph = {
  chart: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3v16a2 2 0 0 0 2 2h16" />
      <path d="M18 17V9" />
      <path d="M13 17V5" />
      <path d="M8 17v-3" />
    </svg>
  ),
  wheat: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 22 16 8" />
      <path d="M3.47 12.53 5 11l1.53 1.53a3.5 3.5 0 0 1 0 4.94L5 19l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M7.47 8.53 9 7l1.53 1.53a3.5 3.5 0 0 1 0 4.94L9 15l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M11.47 4.53 13 3l1.53 1.53a3.5 3.5 0 0 1 0 4.94L13 11l-1.53-1.53a3.5 3.5 0 0 1 0-4.94Z" />
      <path d="M20 2h2v2a4 4 0 0 1-4 4h-2V6a4 4 0 0 1 4-4Z" />
    </svg>
  ),
  fence: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 3 2 5v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z" />
      <path d="M6 8h4" />
      <path d="M6 18h4" />
      <path d="m12 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z" />
      <path d="M14 8h4" />
      <path d="M14 18h4" />
      <path d="m20 3-2 2v15c0 .6.4 1 1 1h2c.6 0 1-.4 1-1V5Z" />
    </svg>
  ),
  receipt: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
      <path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8" />
      <path d="M12 17.5v-11" />
    </svg>
  ),
  settings: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6l1.4 1.4m10 10l1.4 1.4m0-12.8l-1.4 1.4m-10 10l-1.4 1.4" />
    </svg>
  ),
  download: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 15V3" />
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <path d="m7 10 5 5 5-5" />
    </svg>
  ),
  cloud: (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
    </svg>
  ),
}

export default function More({ s }: PageProps) {
  const { t } = useTranslation()
  const isOwner = useIsOwner()
  const animals = keepsAnimals(s.farm)
  const crops = keepsCrops(s.farm)
  const items = [
    { to: '/more/reports', label: t('reports.title'), sub: '', ownerOnly: true, icon: glyph.chart },
    // Feed gives up its tab on a farm that keeps both (src/components/ui.tsx tabsFor), so it is
    // here instead: stock-keeping, beside the rest of it.
    ...(animals && crops
      ? [{ to: '/feed', label: t('feed.title'), sub: `${s.feedItems.length}`, icon: glyph.wheat }]
      : []),
    {
      to: '/more/pens',
      label: crops ? (animals ? t('more.pensAndPlots') : t('more.plots')) : t('more.pens'),
      sub: crops && !animals ? `${plotsOf(s).length}` : `${s.pens.length}`,
      icon: glyph.fence,
    },
    {
      to: '/more/expenses',
      label: t('more.expenses'),
      sub: `${s.expenses.length}`,
      ownerOnly: true,
      icon: glyph.receipt,
    },
    { to: '/more/settings', label: t('more.settings'), sub: '', icon: glyph.settings },
    { to: '/more/backup', label: t('more.backup'), sub: '', icon: glyph.download },
    { to: '/more/cloud', label: t('sync.title'), sub: '', icon: glyph.cloud },
  ].filter((i) => isOwner || !i.ownerOnly)
  return (
    <div className="page stack">
      <PageHead title={t('more.title')} />
      <OwnerNote farm={s.farm} />
      {/* The profile card (docs/REDESIGN.md): the farm and this phone's part in it. */}
      <div className="card profile-card">
        <span className="badge" aria-hidden="true">
          {s.farm.name.trim().charAt(0).toUpperCase() || '·'}
        </span>
        <div className="grow">
          <div className="title u-1line" style={{ fontWeight: 800, fontSize: 'var(--fs-lg)' }}>
            {s.farm.name}
          </div>
          <div className="meta">{isOwner ? t('more.profileOwner') : t('more.profileWorker')}</div>
        </div>
      </div>
      <div className="card pad0">
        <ul className="list icon-list">
          {items.map((i) => (
            <li key={i.to}>
              <Link to={i.to} className="row grow" style={{ gap: 'var(--sp-3)' }}>
                <span className="row-icon" aria-hidden="true">
                  {i.icon}
                </span>
                <span className="title grow">{i.label}</span>
                <span className="meta">{i.sub} ›</span>
              </Link>
            </li>
          ))}
          <MoreExtras s={s} />
        </ul>
      </div>
      <p className="muted small">{t('more.about')}</p>
      <p className="muted small">v{__APP_VERSION__}</p>
    </div>
  )
}
