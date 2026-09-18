import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { PageProps } from '../App'
import { PageHead } from '../components/ui'
import { MoreExtras } from '../components/MoreExtras'
import { useIsOwner } from '../sync/role'
import { keepsAnimals, keepsCrops } from '../db/types'
import { plotsOf } from '../calc/plots'

export default function More({ s }: PageProps) {
  const { t } = useTranslation()
  const isOwner = useIsOwner()
  const animals = keepsAnimals(s.farm)
  const crops = keepsCrops(s.farm)
  const items = [
    { to: '/more/reports', label: t('reports.title'), sub: '', ownerOnly: true },
    // Feed gives up its tab on a farm that keeps both (src/components/ui.tsx tabsFor), so it is
    // here instead: stock-keeping, beside the rest of it.
    ...(animals && crops ? [{ to: '/feed', label: t('feed.title'), sub: `${s.feedItems.length}` }] : []),
    {
      to: '/more/pens',
      label: crops ? (animals ? t('more.pensAndPlots') : t('more.plots')) : t('more.pens'),
      sub: crops && !animals ? `${plotsOf(s).length}` : `${s.pens.length}`,
    },
    { to: '/more/expenses', label: t('more.expenses'), sub: `${s.expenses.length}`, ownerOnly: true },
    { to: '/more/settings', label: t('more.settings'), sub: s.farm.name },
    { to: '/more/backup', label: t('more.backup'), sub: '' },
    { to: '/more/cloud', label: t('sync.title'), sub: '' },
  ].filter((i) => isOwner || !i.ownerOnly)
  return (
    <div className="page stack">
      <PageHead title={t('more.title')} />
      <div className="card pad0">
        <ul className="list">
          {items.map((i) => (
            <li key={i.to}>
              <Link to={i.to} className="row between grow">
                <span className="title">{i.label}</span>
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
