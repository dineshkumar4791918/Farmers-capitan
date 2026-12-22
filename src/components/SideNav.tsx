// The navigation of a wide screen (backlog item 21): the tab bar's screens and More's, in one
// column down the left. Drawn instead of the tab bar, never beside it (App.tsx).
import { useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router-dom'
import type { WindowedSnapshot } from '../calc/snapshot'
import type { Keeps } from '../db/types'
import i18n from '../i18n'
import { FARM_PATHS, farmTabPath, subscribeFarmTab } from '../lib/farmTab'
import { moreItems } from '../pages/More'
import { useIsOwner } from '../sync/role'
import { tabsFor } from './ui'

/**
 * Home, the farm, Feed or Inputs (or Products), then everything More lists. Log is not here: it is the button
 * above the list. `match` marks an entry that is current on more screens than its own address.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the list lives with the nav that draws it
export function sideNavFor(
  keeps: Keeps | undefined,
  more: ReturnType<typeof moreItems>,
  makesProducts?: boolean,
): { to: string; label: string; icon: ReactNode; match?: RegExp }[] {
  const tabs = tabsFor(keeps, makesProducts)
    .filter((tab) => tab.key !== 'log' && tab.key !== 'more')
    .map((tab) => ({
      to: tab.to,
      label: i18n.t(`tabs.${tab.key}`),
      icon: tab.icon,
      match: tab.key === 'animals' || tab.key === 'crops' || tab.key === 'farm' ? FARM_PATHS[tab.key] : undefined,
    }))
  return [...tabs, ...more.filter((item) => !tabs.some((tab) => tab.to === item.to))]
}

export function SideNav({ s }: { s: WindowedSnapshot }) {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const isOwner = useIsOwner()
  // Redraws when the remembered half changes, so the Farm entry's link is never stale.
  useSyncExternalStore(subscribeFarmTab, farmTabPath)
  const moreTab = tabsFor(s.farm.keeps).find((tab) => tab.key === 'more')!
  return (
    <aside className="sidenav">
      <div>
        <div className="sidenav-farm u-1line">{s.farm.name}</div>
        <div className="sidenav-role u-1line">{isOwner ? t('more.profileOwner') : t('more.profileWorker')}</div>
      </div>
      <NavLink to="/log" className="btn primary big">
        {t('tabs.log')}
      </NavLink>
      <nav aria-label={t('nav.main')}>
        {sideNavFor(s.farm.keeps, moreItems(s, isOwner), s.farm.makesProducts).map((item) => {
          const inside = (
            <>
              <i aria-hidden="true">{item.icon}</i>
              <span className="u-1line">{item.label}</span>
            </>
          )
          return item.match ? (
            <Link
              key={item.to}
              to={item.to}
              title={item.label}
              aria-current={item.match.test(pathname) ? 'page' : undefined}
            >
              {inside}
            </Link>
          ) : (
            <NavLink key={item.to} to={item.to} title={item.label} end={item.to === '/'}>
              {inside}
            </NavLink>
          )
        })}
        {/* What More holds besides its screens (feedback, the guide, the version) has no entry of
            its own, so More itself stays reachable. `end`: its screens above mark themselves. */}
        <hr />
        <NavLink to={moreTab.to} title={t('tabs.more')} end>
          <i aria-hidden="true">{moreTab.icon}</i>
          <span className="u-1line">{t('tabs.more')}</span>
        </NavLink>
      </nav>
    </aside>
  )
}
