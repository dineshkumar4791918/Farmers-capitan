import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import { useTranslation } from 'react-i18next'
import { matchPath, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { useSnapshot } from './hooks/useSnapshot'
import { setMoneyFormat } from './lib/format'
import { setLanguage, savedLanguage } from './i18n'
import { TabBar } from './components/ui'
import { SideNav } from './components/SideNav'
import { SplitRoute } from './components/SplitRoute'
import { FARM_PATHS } from './lib/farmTab'
import { useEnterSaves } from './lib/enterSaves'
import { useIsWide } from './lib/wide'
import Welcome from './pages/Welcome'
import Home from './pages/Home'
import Animals from './pages/Animals'
import AnimalForm from './pages/AnimalForm'
import BatchForm from './pages/BatchForm'
import AnimalDetail from './pages/AnimalDetail'
import BatchDetail from './pages/BatchDetail'
import Log from './pages/Log'
import Feed from './pages/Feed'
import More from './pages/More'
import { WalkthroughHost } from './components/Walkthrough'
import { LanguageChoice, languageChoicePending, rememberLanguageChoice } from './components/LanguageChoice'
import { UpdateBanner } from './components/UpdateBanner'
import { useCloudSession } from './hooks/useCloud'
import { useSyncScheduler } from './sync/useSync'
import { OwnerOnly } from './components/OwnerOnly'
import { ErrorBoundary } from './components/ErrorBoundary'
import { redactNamesFrom, setRedactNames } from './lib/errorLog'
import { useAppUpdate } from './lib/appUpdate'
import { useToast } from './hooks/useToast'
import { OfflineBar } from './components/SyncStatusLine'
import type { WindowedSnapshot } from './calc/snapshot'

// The More screens load on first visit: their code (reports, charts, backup, settings) stays out
// of the chunk a cold open downloads. Each is rendered inside the ErrorBoundary below, so a
// crash while one renders, or a failed chunk download, still shows the "Your data is safe" card.
const Cloud = lazy(() => import('./pages/Cloud'))
const Pens = lazy(() => import('./pages/Pens'))
const Expenses = lazy(() => import('./pages/Expenses'))
const Settings = lazy(() => import('./pages/Settings'))
const Backup = lazy(() => import('./pages/Backup'))
const Reports = lazy(() => import('./pages/Reports'))
const Privacy = lazy(() => import('./pages/Privacy'))
// The big forms (item 12) are pages, not sheets, and load the same way: their code is only
// downloaded when a farmer actually opens one.
const RationForm = lazy(() => import('./pages/RationForm'))
const Crops = lazy(() => import('./pages/Crops'))
const CropLotForm = lazy(() => import('./pages/CropLotForm'))
const CropLotDetail = lazy(() => import('./pages/CropLotDetail'))
const CropTypeForm = lazy(() => import('./pages/CropTypeForm'))
const GroveForm = lazy(() => import('./pages/GroveForm'))
const GroveDetail = lazy(() => import('./pages/GroveDetail'))
const PalmForm = lazy(() => import('./pages/PalmForm'))
const FeedItemForm = lazy(() => import('./pages/FeedItemForm'))
const ExpenseForm = lazy(() => import('./pages/ExpenseForm'))
const ScheduleForm = lazy(() => import('./pages/ScheduleForm'))
const HealthForm = lazy(() => import('./pages/HealthForm'))
const CurveForm = lazy(() => import('./pages/CurveForm'))
const Products = lazy(() => import('./pages/Products'))
const ProductForm = lazy(() => import('./pages/ProductForm'))
const MakeBatch = lazy(() => import('./pages/MakeBatch'))
const ProductDetail = lazy(() => import('./pages/ProductDetail'))

/**
 * What every screen gets: the herd whole and the recent weeks of logs (src/db/loaders.ts).
 *
 * There is no farm summary here any more. Computing one is every log the farm ever had, and
 * doing it once for every route meant every cold open and every save paid for three years of
 * history to draw a screen that mostly did not show it. The four screens that do show a
 * lifetime figure ask for it themselves with useFullSummary(), and say they are working while
 * it loads.
 */
export interface PageProps {
  s: WindowedSnapshot
}

/**
 * `/crops/:id` is one address for two screens (item 16): a season of a crop and a grove of trees
 * are both crops to the farmer and both live under /crops, but their arithmetic differs, so which
 * page renders is decided by the row rather than by the URL.
 */
function CropOrGrove(p: PageProps) {
  const { id = '' } = useParams()
  const grove = p.s.batches.find((b) => b.id === id && b.kind === 'grove')
  return grove ? <GroveDetail {...p} mode="grove" /> : <CropLotDetail {...p} />
}

export default function App() {
  const s = useSnapshot()
  const loc = useLocation()
  const cloud = useCloudSession()
  useSyncScheduler(cloud)
  const { offlineReady } = useAppUpdate()
  const toast = useToast()
  const { t } = useTranslation()
  const wide = useIsWide()
  useEnterSaves('.form-page, [data-enter-scope]', wide)
  // First run only: whether this phone has ever chosen a language. Read from localStorage during
  // the first render, not in an effect, so a returning phone never flashes the chooser.
  const [askLanguage, setAskLanguage] = useState(languageChoicePending)

  useEffect(() => {
    if (offlineReady) toast(t('ready.offlineReady'))
  }, [offlineReady, toast, t])

  useEffect(() => {
    if (s) {
      setMoneyFormat(s.farm.currency, s.farm.language)
      if (s.farm.language !== savedLanguage()) setLanguage(s.farm.language)
    }
  }, [s])

  // Names that must not reach a problem report. Computed here, not in an effect: the boundary
  // records a crash in the commit phase, before effects run.
  const redactNames = useMemo(() => (s ? redactNamesFrom(s) : { names: [] }), [s])
  useEffect(() => {
    setRedactNames(redactNames)
  }, [redactNames])

  // The document never scrolls (app shell); the main area does, so scroll resets there.
  const mainRef = useRef<HTMLElement>(null)
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0)
  }, [loc.pathname])

  if (s === undefined) return null
  // A phone without a farm can still sign in to join a farm shared with it (worker onboarding).
  if (s === null) {
    // Brand-new phone, no farm and no language ever chosen: ask before anything else is drawn,
    // so the welcome, the setup step and the walkthrough that follow are already in the reader's
    // language. A worker arriving on the cloud screen from an invite is not asked; nor is a phone
    // that already holds a farm, because this branch only runs when there is none.
    if (askLanguage && loc.pathname !== '/more/cloud')
      return (
        <LanguageChoice
          onChoose={(lang) => {
            rememberLanguageChoice(lang)
            setAskLanguage(false)
          }}
        />
      )
    return (
      <div className="shell">
        <UpdateBanner />
        <main className="shell-main" ref={mainRef}>
          {/* The invite exception: a worker who followed an invite link lands straight on the
              cloud screen to sign in and join the farm, never on the welcome. Every other path
              with no farm on the phone opens the welcome (item 13), which owns the setup step. */}
          {loc.pathname === '/more/cloud' ? (
            <Suspense fallback={null}>
              <Cloud s={null} cloud={cloud} />
            </Suspense>
          ) : (
            <Welcome />
          )}
        </main>
      </div>
    )
  }
  const p: PageProps = { s }
  // A full-screen form owns the whole screen: no tab bar under its sticky Save bar. A wide screen
  // has no tab bar at all, and its side navigation stays beside a form.
  const onForm =
    /^\/(animals|batches|crops|palms|products)\/(new|[^/]+\/edit)$/.test(loc.pathname) ||
    /^\/crops\/grove\/(new|[^/]+\/edit)$/.test(loc.pathname) ||
    /^\/(feed\/(ration|item)|more\/expenses|more\/settings\/(schedule|crop|curve))\/[^/]+$/.test(loc.pathname) ||
    /^\/health\/[^/]+\/[^/]+$/.test(loc.pathname) ||
    /^\/products\/[^/]+\/make(\/[^/]+)?$/.test(loc.pathname)
  const at = (path: string) => matchPath(path, loc.pathname) !== null
  // The boundary is keyed on the screen, so leaving a crashed one resets it. A list and its items
  // are one screen (SplitRoute), at every width: the key must hold while the item changes, or a wide
  // list would be remounted with it, and while the window is resized, or an open sheet would be lost.
  // The list and the item have a boundary each, so a crash in one is not the other's.
  const split = !onForm && (['animals', 'crops'] as const).find((half) => FARM_PATHS[half].test(loc.pathname))
  const bounded = (screen: ReactElement) => (
    <ErrorBoundary screen={loc.pathname} names={redactNames}>
      {screen}
    </ErrorBoundary>
  )
  // The product screens exist only on a farm that makes products (item 22).
  const ofProducts = (screen: ReactElement) =>
    s.farm.makesProducts ? <Suspense fallback={null}>{screen}</Suspense> : <Navigate to="/" replace />
  const productForm = ofProducts(
    <OwnerOnly fallback={<Navigate to="/products" replace />}>
      <ProductForm {...p} />
    </OwnerOnly>,
  )
  return (
    <div className="shell">
      {wide && <SideNav s={s} />}
      <UpdateBanner />
      <OfflineBar />
      <main className="shell-main" ref={mainRef}>
        <ErrorBoundary key={split || loc.pathname} screen={loc.pathname} names={redactNames}>
          <Routes>
            <Route path="/" element={<Home {...p} />} />
            <Route path="/animals/new" element={<AnimalForm {...p} />} />
            <Route path="/animals/:id/edit" element={<AnimalForm {...p} />} />
            <Route path="/batches/new" element={<BatchForm {...p} />} />
            <Route path="/batches/:id/edit" element={<BatchForm {...p} />} />
            <Route element={<SplitRoute isIndex={at('/animals')} list={bounded(<Animals {...p} />)} />}>
              <Route path="/animals" element={null} />
              <Route element={bounded(<Outlet />)}>
                <Route path="/animals/:id" element={<AnimalDetail {...p} />} />
                <Route path="/batches/:id" element={<BatchDetail {...p} />} />
              </Route>
            </Route>
            {/* Crops (item 15). Lazy like the other screens a farm may never open: a goat farm
                never downloads a line of this. */}
            <Route
              element={
                <SplitRoute
                  isIndex={at('/crops')}
                  list={bounded(
                    <Suspense fallback={null}>
                      <Crops {...p} />
                    </Suspense>,
                  )}
                />
              }
            >
              <Route path="/crops" element={null} />
              <Route element={bounded(<Outlet />)}>
                <Route
                  path="/palms/:id"
                  element={
                    <Suspense fallback={null}>
                      <GroveDetail {...p} mode="palm" />
                    </Suspense>
                  }
                />
                {/* One id space under /crops: a season renders its page, a grove renders the
                    standing one. The router cannot tell them apart, so the element does. */}
                <Route
                  path="/crops/:id"
                  element={
                    <Suspense fallback={null}>
                      <CropOrGrove {...p} />
                    </Suspense>
                  }
                />
              </Route>
            </Route>
            <Route
              path="/crops/new"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <CropLotForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/crops/:id/edit"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <CropLotForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            {/* A grove (item 16) is planted and read under /crops, because to a farmer it is one
                of their crops; only its arithmetic differs. */}
            <Route
              path="/crops/grove/new"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <GroveForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/crops/grove/:id/edit"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <GroveForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/palms/new"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <PalmForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/palms/:id/edit"
              element={
                <OwnerOnly fallback={<Navigate to="/crops" replace />}>
                  <Suspense fallback={null}>
                    <PalmForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route path="/products" element={ofProducts(<Products {...p} />)} />
            <Route path="/products/new" element={productForm} />
            <Route path="/products/:id" element={ofProducts(<ProductDetail {...p} />)} />
            <Route path="/products/:id/edit" element={productForm} />
            <Route path="/products/:id/make" element={ofProducts(<MakeBatch {...p} />)} />
            <Route path="/products/:id/make/:logId" element={ofProducts(<MakeBatch {...p} />)} />
            <Route path="/log" element={<Log {...p} />} />
            {/* Logging a treatment is six fields, so it is a page (item 12). Lazy like the other
                form pages, and inside the same ErrorBoundary. */}
            <Route
              path="/health/:targetType/:targetId"
              element={
                <Suspense fallback={null}>
                  <HealthForm {...p} />
                </Suspense>
              }
            />
            <Route path="/feed" element={<Feed {...p} />} />
            {/* One route each: `new` is an id no row can have, so the form reads it as "create". */}
            <Route
              path="/feed/ration/:id"
              element={
                <OwnerOnly fallback={<Navigate to="/feed" replace />}>
                  <Suspense fallback={null}>
                    <RationForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/feed/item/:id"
              element={
                <OwnerOnly fallback={<Navigate to="/feed" replace />}>
                  <Suspense fallback={null}>
                    <FeedItemForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route path="/more" element={<More {...p} />} />
            <Route
              path="/more/pens"
              element={
                <Suspense fallback={null}>
                  <Pens {...p} />
                </Suspense>
              }
            />
            <Route
              path="/more/expenses"
              element={
                <OwnerOnly fallback={<Navigate to="/" replace />}>
                  <Suspense fallback={null}>
                    <Expenses {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/more/expenses/:id"
              element={
                <OwnerOnly fallback={<Navigate to="/" replace />}>
                  <Suspense fallback={null}>
                    <ExpenseForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/more/settings"
              element={
                <Suspense fallback={null}>
                  <Settings {...p} />
                </Suspense>
              }
            />
            <Route
              path="/more/settings/schedule/:id"
              element={
                <Suspense fallback={null}>
                  <ScheduleForm {...p} />
                </Suspense>
              }
            />
            <Route
              path="/more/settings/curve/:id"
              element={
                <OwnerOnly fallback={<Navigate to="/more/settings" replace />}>
                  <Suspense fallback={null}>
                    <CurveForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/more/settings/crop/:id"
              element={
                <OwnerOnly fallback={<Navigate to="/more/settings" replace />}>
                  <Suspense fallback={null}>
                    <CropTypeForm {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/more/backup"
              element={
                <Suspense fallback={null}>
                  <Backup {...p} />
                </Suspense>
              }
            />
            <Route
              path="/more/reports"
              element={
                <OwnerOnly fallback={<Navigate to="/" replace />}>
                  <Suspense fallback={null}>
                    <Reports {...p} />
                  </Suspense>
                </OwnerOnly>
              }
            />
            <Route
              path="/more/cloud"
              element={
                <Suspense fallback={null}>
                  <Cloud s={s} cloud={cloud} />
                </Suspense>
              }
            />
            <Route
              path="/more/privacy"
              element={
                <Suspense fallback={null}>
                  <Privacy {...p} cloud={cloud} />
                </Suspense>
              }
            />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </ErrorBoundary>
      </main>
      {!wide && !onForm && <TabBar keeps={s.farm.keeps} makesProducts={s.farm.makesProducts} />}
      {/* A farm of crops is not taught to put goats in pens (item 15). */}
      <WalkthroughHost track={s.farm.keeps === 'crops' ? 'c' : 's'} />
    </div>
  )
}
