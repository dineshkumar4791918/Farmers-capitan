import { lazy, Suspense, useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useSnapshot, useSummary } from './hooks/useSnapshot'
import { setMoneyFormat } from './lib/format'
import { setLanguage, savedLanguage } from './i18n'
import { TabBar } from './components/ui'
import Setup from './pages/Setup'
import Home from './pages/Home'
import Animals from './pages/Animals'
import AnimalForm from './pages/AnimalForm'
import BatchForm from './pages/BatchForm'
import AnimalDetail from './pages/AnimalDetail'
import BatchDetail from './pages/BatchDetail'
import Log from './pages/Log'
import Feed from './pages/Feed'
import More from './pages/More'
import Pens from './pages/Pens'
import Expenses from './pages/Expenses'
import Settings from './pages/Settings'
import Backup from './pages/Backup'
import Reports from './pages/Reports'
import Privacy from './pages/Privacy'
import { WalkthroughHost } from './components/Walkthrough'
import { UpdateBanner } from './components/UpdateBanner'
const Cloud = lazy(() => import('./pages/Cloud'))
import { useCloudSession } from './hooks/useCloud'
import { useSyncScheduler } from './sync/useSync'
import { OwnerOnly } from './components/OwnerOnly'
import { ErrorBoundary } from './components/ErrorBoundary'
import { redactNamesFrom, setRedactNames } from './lib/errorLog'
import { useAppUpdate } from './lib/appUpdate'
import { useToast } from './hooks/useToast'
import type { Snapshot } from './calc/snapshot'
import type { FarmSummary } from './calc/summary'

export interface PageProps { s: Snapshot; f: FarmSummary }

export default function App() {
  const s = useSnapshot()
  const f = useSummary(s)
  const loc = useLocation()
  const cloud = useCloudSession()
  useSyncScheduler(cloud)
  const { offlineReady } = useAppUpdate()
  const toast = useToast()
  const { t } = useTranslation()

  useEffect(() => { if (offlineReady) toast(t('ready.offlineReady')) }, [offlineReady, toast, t])

  useEffect(() => {
    if (s) {
      setMoneyFormat(s.farm.currency, s.farm.language)
      if (s.farm.language !== savedLanguage()) setLanguage(s.farm.language)
    }
  }, [s])

  // Names that must not reach a problem report. Computed here, not in an effect: the boundary
  // records a crash in the commit phase, before effects run.
  const redactNames = useMemo(() => (s ? redactNamesFrom(s) : { names: [] }), [s])
  useEffect(() => { setRedactNames(redactNames) }, [redactNames])

  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])

  if (s === undefined) return null
  // A phone without a farm can still sign in to join a farm shared with it (worker onboarding).
  if (s === null) {
    return (
      <>
        <UpdateBanner />
        {loc.pathname === '/more/cloud' ? <Suspense fallback={null}><Cloud s={null} cloud={cloud} /></Suspense> : <Setup />}
      </>
    )
  }
  const p: PageProps = { s, f: f! }
  const hideTabs = /^\/(animals|batches)\/(new|[^/]+\/edit)$/.test(loc.pathname)
  return (
    <>
      <UpdateBanner />
      <ErrorBoundary key={loc.pathname} screen={loc.pathname} names={redactNames}>
        <Routes>
          <Route path="/" element={<Home {...p} />} />
          <Route path="/animals" element={<Animals {...p} />} />
          <Route path="/animals/new" element={<AnimalForm {...p} />} />
          <Route path="/animals/:id/edit" element={<AnimalForm {...p} />} />
          <Route path="/animals/:id" element={<AnimalDetail {...p} />} />
          <Route path="/batches/new" element={<BatchForm {...p} />} />
          <Route path="/batches/:id/edit" element={<BatchForm {...p} />} />
          <Route path="/batches/:id" element={<BatchDetail {...p} />} />
          <Route path="/log" element={<Log {...p} />} />
          <Route path="/feed" element={<Feed {...p} />} />
          <Route path="/more" element={<More {...p} />} />
          <Route path="/more/pens" element={<Pens {...p} />} />
          <Route path="/more/expenses" element={<OwnerOnly fallback={<Navigate to="/" replace />}><Expenses {...p} /></OwnerOnly>} />
          <Route path="/more/settings" element={<Settings {...p} />} />
          <Route path="/more/backup" element={<Backup {...p} />} />
          <Route path="/more/reports" element={<OwnerOnly fallback={<Navigate to="/" replace />}><Reports {...p} /></OwnerOnly>} />
        <Route path="/more/cloud" element={<Suspense fallback={null}><Cloud s={s} cloud={cloud} /></Suspense>} />
        <Route path="/more/privacy" element={<Privacy {...p} cloud={cloud} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </ErrorBoundary>
      {!hideTabs && <TabBar />}
      <WalkthroughHost />
    </>
  )
}
